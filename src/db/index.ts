/**
 * DB 연결: 파일 하나(SQLite)에 연결 하나.
 *
 * libsql 은 문장 하나를 그 자리에서(동기) 실행하므로, 연결 하나를 모두가 함께 쓰되 아래 순서를 지킨다.
 *  - 묶음 저장(db.transaction)은 한 번에 하나: BEGIN IMMEDIATE … COMMIT 사이에는 다른 요청의 문장이 끼어들지 않는다.
 *  - 묶음 밖의 문장은 묶음 저장이 끝나기를 기다렸다 실행한다(몇 ms).
 *  - 묶음 안에서는 tx 든 db 든 같은 연결·같은 묶음으로 실행된다(PostgreSQL 때처럼 tx 안에서 await 를 써도 된다).
 * 서버 밖(백업·옮기기 스크립트)과는 SQLite 파일 잠금 + busy_timeout 으로 차례를 지킨다.
 */
import fs from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { createClient, type Client, type InStatement, type Transaction } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";
import { missingDbFile } from "../lib/missingDbFile";

/** DB 파일 위치. 학교 PC 에서는 C:\BaggulrangData\baggulrang.db(OneDrive 같은 동기화 폴더 밖) */
export const DB_FILE = path.resolve(process.env.DB_FILE || path.join(process.cwd(), "data", "timetable.db"));

/** libsql 이 읽는 주소(file:C:/…/timetable.db) */
export const dbUrl = (file: string) => "file:" + path.resolve(file).replace(/\\/g, "/");

/** 연결마다 켜 둘 설정. journal_mode=WAL 은 파일에 남고, 나머지는 연결마다 다시 켠다 */
export const PRAGMAS = ["PRAGMA journal_mode = WAL", "PRAGMA foreign_keys = ON", "PRAGMA busy_timeout = 10000", "PRAGMA synchronous = FULL"];

type Scope = { open: boolean };
const scope = new AsyncLocalStorage<Scope>();

/** next build 중에는 모듈만 읽고 DB 는 쓰지 않으므로 파일을 만들지 않는다 */
const BUILDING = process.env.NEXT_PHASE === "phase-production-build";

function openClient(file: string) {
  // 운영 서버는 DB 위치를 꼭 받아야 한다(AE14: 빈 DB 를 만들지 않게)
  const missing = missingDbFile();
  if (missing) throw new Error(missing);
  if (!BUILDING) fs.mkdirSync(path.dirname(file), { recursive: true });
  const client = createClient({ url: BUILDING ? ":memory:" : dbUrl(file), intMode: "number" });
  const run = client.execute.bind(client) as (stmt: InStatement) => ReturnType<Client["execute"]>;
  const runBatch = client.batch.bind(client);
  const runMultiple = client.executeMultiple.bind(client);

  // 차례 줄: 묶음 저장 하나, 또는 묶음 밖 문장 하나씩
  let tail: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = tail.then(fn, fn);
    tail = p.catch(() => undefined);
    return p;
  };
  const inTx = () => scope.getStore()?.open === true;
  const queued = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => (...a: A) => (inTx() ? fn(...a) : exclusive(() => fn(...a)));

  client.execute = queued(run as (...a: unknown[]) => ReturnType<Client["execute"]>) as Client["execute"];
  client.batch = queued(runBatch) as Client["batch"];
  client.executeMultiple = queued(runMultiple);

  // drizzle 의 db.transaction 이 부르는 것: 새 연결을 만들지 않고 같은 연결에서 BEGIN IMMEDIATE
  client.transaction = (async () => {
    try {
      await run("BEGIN IMMEDIATE");
    } catch (e) {
      // 앞선 묶음이 COMMIT·ROLLBACK 에 실패해 연결이 묶음 안에 갇혀 있으면 되돌리고 한 번 더(10차 점검 AE3)
      if (!/within a transaction/i.test(String((e as Error)?.message))) throw e;
      await run("ROLLBACK").catch(() => undefined);
      await run("BEGIN IMMEDIATE");
    }
    let closed = false;
    // 성공했을 때만 끝난 것으로 본다. COMMIT 이 실패하면 되돌려서 연결이 묶음 안에 갇히지 않게 하고, 오류는 그대로 알린다
    const end = async (stmt: "COMMIT" | "ROLLBACK") => {
      if (closed) return;
      try {
        await run(stmt);
      } catch (e) {
        if (stmt === "COMMIT") await run("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        closed = true;
      }
    };
    const tx: Partial<Transaction> = {
      execute: run as Transaction["execute"],
      batch: async (stmts: InStatement[]) => {
        const out = [];
        for (const s of stmts) out.push(await run(s));
        return out;
      },
      executeMultiple: runMultiple,
      commit: () => end("COMMIT"),
      rollback: async () => {
        try {
          await end("ROLLBACK");
        } catch {
          // 오류로 SQLite 가 이미 되돌린 경우
        }
      },
      close: () => void tx.rollback?.(),
      get closed() {
        return closed;
      },
    };
    return tx as Transaction;
  }) as Client["transaction"];

  return Object.assign(client, {
    /** 묶음 저장을 차례 줄에 세우고, 그 안에서 부르는 db 문장은 같은 묶음으로 실행되게 한다 */
    runTransaction: <T>(fn: () => Promise<T>): Promise<T> => {
      if (inTx()) throw new Error("db.transaction 안에서 db.transaction 을 다시 부를 수 없습니다(tx.transaction 을 쓰세요).");
      return exclusive(() => {
        const s: Scope = { open: true };
        return scope.run(s, () => fn().finally(() => (s.open = false)));
      });
    },
  });
}

function create(file: string) {
  const client = openClient(file);
  const db = drizzle(client, { schema });
  const txOrig = db.transaction.bind(db);
  db.transaction = ((fn, config) => client.runTransaction(() => txOrig(fn, config))) as typeof db.transaction;
  const ready = (async () => {
    for (const p of PRAGMAS) await client.execute(p);
  })();
  return { client, db, ready };
}

const g = globalThis as unknown as { sqliteDb?: ReturnType<typeof create> };
const conn = g.sqliteDb ?? create(DB_FILE);
g.sqliteDb = conn;

/** 처음 연결 설정(PRAGMA)이 끝날 때까지. 차례 줄에 먼저 서 있으므로 보통은 기다릴 필요가 없다 */
export const dbReady = conn.ready;
export const client = conn.client;
export const db = conn.db;
export type DB = typeof db;
export { schema };

/** 같은 값이 이미 있음(고유 인덱스 위반) */
export const isUniqueViolation = (e: unknown): boolean => {
  for (let x: unknown = e, i = 0; x && i < 4; x = (x as { cause?: unknown }).cause, i++) {
    const { code, message } = x as { code?: string; message?: string };
    if (code === "SQLITE_CONSTRAINT_UNIQUE" || code === "SQLITE_CONSTRAINT_PRIMARYKEY" || /UNIQUE constraint failed/.test(message ?? "")) return true;
  }
  return false;
};
