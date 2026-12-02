/**
 * 지금까지 쓰던 PostgreSQL(Docker) 데이터를 SQLite 파일로 옮긴다. PostgreSQL 쪽은 읽기만 한다.
 *
 * 실행(프로젝트 폴더에서):
 *   npx tsx scripts/pg-to-sqlite.ts --docker                     # docker compose 의 db 컨테이너(학교 PC)
 *   npx tsx scripts/pg-to-sqlite.ts --container <컨테이너 이름>     # docker exec 로
 *   npx tsx scripts/pg-to-sqlite.ts --url postgresql://…          # 직접 접속
 * 옮길 곳: DB_FILE 환경 변수(없으면 ./data/timetable.db). 이미 자료가 있으면 멈춘다(--force 면 비우고 옮김).
 * 끝나면 표마다 행 수를 대조해 보여 주고, 하나라도 다르면 실패(종료 코드 1)로 끝낸다.
 *
 * PostgreSQL 은 마이그레이션 0026(notify_tokens)까지 적용된 상태여야 한다(앱을 최신으로 업데이트한 뒤 옮긴다).
 */
import path from "node:path";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createClient, type InValue } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { is } from "drizzle-orm";
import * as schema from "../src/db/schema";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

/** PostgreSQL 에 질의 하나(결과는 JSON 글자 한 줄) */
async function pgSource(): Promise<{ query: (q: string) => Promise<string>; close: () => Promise<void> }> {
  const url = opt("--url") ?? (args.includes("--docker") || opt("--container") ? undefined : process.env.DATABASE_URL);
  if (url) {
    const { Client } = await import("pg");
    const c = new Client({ connectionString: url });
    await c.connect();
    return {
      query: async (q) => {
        const r = await c.query(q);
        const v = Object.values(r.rows[0] ?? {})[0];
        return v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      },
      close: () => c.end(),
    };
  }
  const user = opt("--user") ?? "timetable";
  const dbName = opt("--db") ?? "timetable";
  const container = opt("--container");
  const base = container ? ["exec", "-i", container] : ["compose", "exec", "-T", "db"];
  return {
    query: async (q) =>
      execFileSync("docker", [...base, "psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", dbName, "-c", q], {
        encoding: "utf8",
        maxBuffer: 1024 * 1024 * 1024,
        stdio: ["ignore", "pipe", "inherit"],
      }).trim(),
    close: async () => undefined,
  };
}

/** PostgreSQL 의 시각 글자(2026-03-02T08:00:00.123456+09:00) → 밀리초 */
const toMs = (v: unknown): number | null => {
  if (v == null) return null;
  const s = String(v).replace(/(\.\d{3})\d+/, "$1");
  const ms = Date.parse(s);
  if (Number.isNaN(ms)) throw new Error(`시각을 읽지 못했습니다: ${v}`);
  return ms;
};

async function main() {
  const file = path.resolve(process.env.DB_FILE || path.join(process.cwd(), "data", "timetable.db"));
  const force = args.includes("--force");
  const tables = (Object.values(schema) as unknown[]).filter((x): x is SQLiteTable => is(x, SQLiteTable));

  const pg = await pgSource();
  try {
    // 0. PostgreSQL 이 최신 구조인지
    const applied = Number(await pg.query("select count(*) from drizzle.__drizzle_migrations"));
    console.log(`PostgreSQL: 적용된 마이그레이션 ${applied}개`);
    // 0000~0026 = 27개. 모자라면 열·표가 빠져 있으므로 먼저 Docker 판을 최신으로 업데이트한 뒤 옮긴다
    if (applied < 27) throw new Error(`PostgreSQL 이 최신 구조가 아닙니다(적용 ${applied}개, 필요 27개 = 0026 까지). Docker 판을 먼저 최신으로 업데이트한 뒤 다시 옮기세요.`);

    // 1. SQLite 파일 준비(구조 만들기)
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const sq = createClient({ url: "file:" + file.split("\\").join("/"), intMode: "number" });
    await sq.execute("PRAGMA journal_mode = WAL");
    await sq.execute("PRAGMA busy_timeout = 10000");
    await migrate(drizzle(sq), { migrationsFolder: process.env.MIGRATIONS_DIR ?? path.join(process.cwd(), "drizzle") });
    let existing = 0;
    for (const t of tables) existing += Number((await sq.execute(`select count(*) n from "${getTableConfig(t).name}"`)).rows[0].n);
    if (existing && !force) throw new Error(`${file} 에 이미 자료가 ${existing}행 있습니다. 비우고 다시 옮기려면 --force 를 붙이세요.`);

    // 2. 읽어서 넣기(외래 키 검사는 끝에 한 번에)
    await sq.execute("PRAGMA foreign_keys = OFF");
    const tx = await sq.transaction("write");
    const counts: { name: string; pg: number; rows: number }[] = [];
    try {
      for (const t of tables) {
        const { name, columns } = getTableConfig(t);
        await tx.execute(`DELETE FROM "${name}"`);
        const pgCount = Number(await pg.query(`select count(*) from "${name}"`));
        const json = await pg.query(`select coalesce(json_agg(t), '[]'::json) from "${name}" t`);
        const rows = JSON.parse(json || "[]") as Record<string, unknown>[];
        const pgCols = new Set(rows.length ? Object.keys(rows[0]) : columns.map((c) => c.name));
        const missing = rows.length ? columns.filter((c) => !pgCols.has(c.name)).map((c) => c.name) : [];
        if (missing.length) console.warn(`  ${name}: PostgreSQL 에 없는 열(기본값으로): ${missing.join(", ")}`);
        const cols = columns.filter((c) => pgCols.has(c.name));
        const insert = `INSERT INTO "${name}" (${cols.map((c) => `"${c.name}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
        for (const r of rows) {
          const values: InValue[] = cols.map((c) => {
            const v = r[c.name];
            if (v == null) return null;
            if (c.columnType === "SQLiteBoolean") return v ? 1 : 0;
            if (c.columnType === "SQLiteTimestamp") return toMs(v);
            if (c.columnType === "SQLiteTextJson") return JSON.stringify(v);
            if (typeof v === "object") return JSON.stringify(v);
            return v as InValue;
          });
          await tx.execute({ sql: insert, args: values });
        }
        counts.push({ name, pg: pgCount, rows: 0 });
      }
      // AUTOINCREMENT 번호를 지금 가장 큰 번호에 맞춘다(넣을 때 저절로 맞지만 지운 행의 번호까지 PostgreSQL 과 같게)
      for (const t of tables) {
        const { name, columns } = getTableConfig(t);
        if (!columns.some((c) => c.name === "id" && c.primary && c.columnType === "SQLiteInteger")) continue;
        const seq = await pg.query(`select coalesce((select last_value from "${name}_id_seq"), 0)`).catch(() => "0");
        const next = Number(seq);
        if (next > 0) {
          await tx.execute({ sql: "DELETE FROM sqlite_sequence WHERE name = ?", args: [name] });
          await tx.execute({ sql: `INSERT INTO sqlite_sequence (name, seq) VALUES (?, max(?, (select coalesce(max(id), 0) from "${name}")))`, args: [name, next] });
        }
      }
      const bad = await tx.execute("PRAGMA foreign_key_check");
      if (bad.rows.length) throw new Error(`서로 맞지 않는 연결(외래 키) ${bad.rows.length}건: ${JSON.stringify(bad.rows.slice(0, 5))}`);
      await tx.commit();
    } catch (e) {
      await tx.rollback();
      throw e;
    }
    await sq.execute("PRAGMA foreign_keys = ON");

    // 3. 행 수 대조
    let ok = true;
    console.log("\n표                     PostgreSQL     SQLite");
    for (const c of counts) {
      c.rows = Number((await sq.execute(`select count(*) n from "${c.name}"`)).rows[0].n);
      const same = c.rows === c.pg;
      ok &&= same;
      console.log(`${c.name.padEnd(22)}${String(c.pg).padStart(10)}${String(c.rows).padStart(11)}  ${same ? "같음" : "다름!"}`);
    }
    const integrity = (await sq.execute("PRAGMA integrity_check")).rows[0];
    console.log(`\n파일 검사: ${Object.values(integrity)[0]}`);
    sq.close();
    if (!ok) throw new Error("행 수가 다른 표가 있습니다. 위 표를 확인하세요.");
    console.log(`\n옮겼습니다: ${file}`);
  } finally {
    await pg.close();
  }
}

main().catch((e) => {
  console.error("\n옮기지 못했습니다:", e instanceof Error ? e.message : e);
  process.exit(1);
});
