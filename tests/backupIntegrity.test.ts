/**
 * 백업의 온전함(10차 점검 AE13): 임시 이름(.partial)에 만들고 검사 뒤 이름을 바꾸며, 되살릴 때는 망가진 백업을 건너뛴다.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { beforeAll, describe, expect, it } from "vitest";
import { checkDb } from "../scripts/checkdb";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-backup-"));
const good = path.join(dir, "good.db");

beforeAll(async () => {
  const c = createClient({ url: "file:" + good });
  await c.execute("create table settings(id integer primary key, last_backup_at integer)");
  await c.execute("insert into settings(id) values (1)");
  await c.execute("create table t(x text)");
  for (let i = 0; i < 50; i++) await c.execute({ sql: "insert into t values (?)", args: ["x".repeat(2000)] });
  c.close();
});

describe("백업 검사(checkdb)", () => {
  it("온전한 DB 는 통과, 반쪽 파일 · SQLite 가 아닌 파일 · 없는 파일 · settings 없는 DB 는 까닭을 돌려준다", async () => {
    expect(await checkDb(good)).toBeNull();

    const half = path.join(dir, "half.db");
    const buf = fs.readFileSync(good);
    fs.writeFileSync(half, buf.subarray(0, Math.floor(buf.length / 2)));
    expect(await checkDb(half)).not.toBeNull();

    const text = path.join(dir, "text.db");
    fs.writeFileSync(text, "hello");
    expect(await checkDb(text)).toBe("SQLite 파일이 아닙니다");

    expect(await checkDb(path.join(dir, "none.db"))).not.toBeNull();

    const other = path.join(dir, "other.db");
    const c = createClient({ url: "file:" + other });
    await c.execute("create table x(a)");
    c.close();
    expect(await checkDb(other)).not.toBeNull();
  });

  it("명령으로 부르면 새것부터 보며 망가진 것은 bad, 온전한 첫 파일은 good 번호를 찍는다", () => {
    const text = path.join(dir, "text.db");
    const out = execFileSync("node_modules/.bin/tsx", ["scripts/checkdb.ts", text, good, good], { encoding: "utf8" });
    expect(out.trim().split(/\r?\n/)).toEqual(["bad 0", "good 1"]);
    let code = 0;
    try {
      execFileSync("node_modules/.bin/tsx", ["scripts/checkdb.ts", text], { encoding: "utf8", stdio: "pipe" });
    } catch (e) {
      code = (e as { status: number }).status;
    }
    expect(code).toBe(1);
  });
});

describe("백업 만들기(backup)", () => {
  it("검사를 통과한 백업만 정식 이름으로 남기고, 오래된 .partial 만 치운다", () => {
    const out = path.join(dir, "backups");
    fs.mkdirSync(out);
    const stale = path.join(out, "baggulrang-20270101-000000.db.partial");
    fs.writeFileSync(stale, "half");
    const hourAgo = new Date(Date.now() - 3_600_000);
    fs.utimesSync(stale, hourAgo, hourAgo);
    // 방금 생긴 .partial 은 같은 때 도는 다른 백업의 것일 수 있어 건드리지 않는다
    fs.writeFileSync(path.join(out, "baggulrang-20270302-075959.db.partial"), "other backup in progress");
    const target = path.join(out, "baggulrang-20270302-080000.db");
    execFileSync("node_modules/.bin/tsx", ["scripts/backup.ts", target], { env: { ...process.env, DB_FILE: good }, encoding: "utf8" });
    expect(fs.readdirSync(out).sort()).toEqual(["baggulrang-20270302-075959.db.partial", "baggulrang-20270302-080000.db"]);
    return checkDb(target).then((r) => expect(r).toBeNull());
  });

  it("DB 가 망가져 백업이 실패하면 백업 이름의 파일도 .partial 도 남지 않는다", () => {
    const out = path.join(dir, "backups2");
    const target = path.join(out, "baggulrang-20270302-090000.db");
    let failed = false;
    try {
      execFileSync("node_modules/.bin/tsx", ["scripts/backup.ts", target], { env: { ...process.env, DB_FILE: path.join(dir, "text.db") }, stdio: "pipe" });
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
    expect(fs.readdirSync(out)).toEqual([]);
  });
});
