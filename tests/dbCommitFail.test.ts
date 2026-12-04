/**
 * 저장 마무리(COMMIT)가 실패해도 연결이 묶음 안에 갇히지 않는다(10차 점검 AE3).
 * 미룬 외래 키 검사(defer_foreign_keys)로 COMMIT 을 실제로 실패시킨다.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-commit-"));
process.env.DB_FILE = path.join(dir, "t.db");

type Db = typeof import("@/db");
let m: Db;

beforeAll(async () => {
  m = await import("@/db");
  await m.dbReady;
  await m.client.execute("create table p(id integer primary key)");
  await m.client.execute("create table c(id integer primary key, p integer references p(id))");
});

describe("COMMIT 실패", () => {
  it("실패한 저장만 되돌리고, 다음 저장은 파일에 들어간다", async () => {
    const bad = m.db.transaction(async (tx) => {
      await tx.run(sql`PRAGMA defer_foreign_keys = ON`);
      await tx.run(sql`insert into c(id, p) values (1, 999)`);
    });
    await expect(bad).rejects.toThrow(/FOREIGN KEY/);

    await m.db.transaction(async (tx) => {
      await tx.run(sql`insert into p(id) values (7)`);
    });
    await m.client.execute("insert into p(id) values (8)");

    // 다른 연결(재시작·백업과 같음)에서 보인다 = 실제로 커밋됨
    const other = createClient({ url: m.dbUrl(process.env.DB_FILE!) });
    const ids = (await other.execute("select id from p order by id")).rows.map((r) => Number(r.id));
    const orphans = (await other.execute("select count(*) n from c")).rows[0].n;
    other.close();
    expect(ids).toEqual([7, 8]);
    expect(Number(orphans)).toBe(0);
  });
  it("이미 묶음 안에 갇힌 연결이면 되돌리고 새로 시작한다", async () => {
    await m.client.execute("BEGIN");
    await m.client.execute("insert into p(id) values (50)"); // 갇힌 묶음 안의 것(되돌려짐)
    await m.db.transaction(async (tx) => {
      await tx.run(sql`insert into p(id) values (9)`);
    });
    const other = createClient({ url: m.dbUrl(process.env.DB_FILE!) });
    const ids = (await other.execute("select id from p order by id")).rows.map((r) => Number(r.id));
    other.close();
    expect(ids).toEqual([7, 8, 9]);
  });
});
