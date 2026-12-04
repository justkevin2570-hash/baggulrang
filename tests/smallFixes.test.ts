/**
 * 10차 점검 AE14 의 작은 고침들: 주소 안내 글 서명, 서버 비밀값, 서버 기록 크기 상한, 오래된 소식 정리, DB 위치 없이 켜기.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-small-"));
process.env.DB_FILE = path.join(dir, "t.db");

type Db = typeof import("@/db");
let client: Db["client"];

beforeAll(async () => {
  const m = await import("@/db");
  await m.dbReady;
  client = m.client;
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await client.execute("PRAGMA foreign_keys = OFF");
  await migrate(m.db as never, { migrationsFolder: "./drizzle" });
  await client.execute("PRAGMA foreign_keys = ON");
});

describe("주소의 안내 글(?done= · ?error=)", () => {
  it("서버가 붙인 서명이 맞는 글만 보여 주고, 남이 만들거나 고친 글은 버린다", async () => {
    const { flashUrl, readFlash } = await import("@/lib/server/flash");
    const url = flashUrl("/admin/import#top", { done: "가져왔습니다", note: undefined });
    expect(url.startsWith("/admin/import?done=")).toBe(true);
    expect(url.endsWith("#top")).toBe(true);
    const sp = Object.fromEntries(new URL(url, "http://x").searchParams);
    expect(readFlash(sp)).toEqual({ done: "가져왔습니다" });
    // 글을 바꾸거나, 서명 없이 만들거나, 다른 칸을 끼워 넣으면 아무것도 보여 주지 않는다
    expect(readFlash({ ...sp, done: "비밀번호가 새었습니다. 010-0000-0000 으로 연락하세요" })).toEqual({});
    expect(readFlash({ error: "비밀번호가 새었습니다" })).toEqual({});
    expect(readFlash({ ...sp, error: "끼워 넣은 글" })).toEqual({});
    // 이미 ? 가 있는 주소에도 이어 붙인다
    const u2 = flashUrl("/admin/absences?saved=3&batch=x", { note: "확인" });
    const sp2 = Object.fromEntries(new URL(u2, "http://x").searchParams);
    expect(sp2.saved).toBe("3");
    expect(readFlash(sp2)).toEqual({ note: "확인" });
  });
});

describe("서버 비밀값", () => {
  it("DB 옆 server-secret.key 에 한 번 만들어 계속 쓰고, 망가졌으면 새로 만든다(DB 안에는 없음)", async () => {
    const { serverSecret } = await import("@/lib/server/serverSecret");
    const a = serverSecret();
    const file = path.join(dir, "server-secret.key");
    expect(fs.readFileSync(file, "utf8")).toMatch(/^[0-9a-f]{64}$/);
    expect(serverSecret().equals(a)).toBe(true);
    const tables = (await client.execute("select group_concat(sql) s from sqlite_master")).rows[0].s as string;
    expect(tables).not.toMatch(/secret/i);
    // 모듈을 다시 읽으면(서버 다시 켬) 같은 값
    vi.resetModules();
    const again = await import("@/lib/server/serverSecret");
    expect(again.serverSecret().equals(a)).toBe(true);
    fs.writeFileSync(file, "망가짐");
    vi.resetModules();
    const fresh = await import("@/lib/server/serverSecret");
    expect(fresh.serverSecret().equals(a)).toBe(false);
    expect(fs.readFileSync(file, "utf8")).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("서버 기록 크기 상한", () => {
  it("정한 크기까지만 쓰고, 넘으면 한 줄 알린 뒤 버린다(콜백은 불러 준다)", async () => {
    const { capStream } = await import("@/lib/server/logCap");
    const out: string[] = [];
    const s: { write: (c: unknown, ...rest: unknown[]) => boolean } = { write: (c: unknown) => (out.push(String(c)), true) };
    const undo = capStream(s, 10);
    s.write("12345");
    s.write("6789");
    s.write("abc"); // 넘음
    let called = false;
    s.write("버림", () => (called = true));
    expect(out.slice(0, 2)).toEqual(["12345", "6789"]);
    expect(out.length).toBe(3);
    expect(out[2]).toContain("이후 기록은 남기지 않습니다");
    expect(called).toBe(true);
    undo();
    s.write("다시");
    expect(out.at(-1)).toBe("다시");
  });
});

describe("오래된 소식 정리", () => {
  it("읽은 소식은 120일, 안 읽은 소식도 180일이 지나면 지운다", async () => {
    await client.execute("insert into users(id,login_id,name,password_hash,role) values (1,'admin','관리자','x','admin')");
    const day = 86400_000;
    const now = Date.UTC(2027, 5, 1);
    const add = (title: string, ageDays: number, read: boolean) =>
      client.execute({ sql: "insert into notifications(user_id,title,body,read_at,created_at) values (1,?,'',?,?)", args: [title, read ? now : null, now - ageDays * day] });
    await add("읽음 100일", 100, true);
    await add("읽음 130일", 130, true);
    await add("안 읽음 170일", 170, false);
    await add("안 읽음 190일", 190, false);
    const { pruneNotifications } = await import("@/lib/server/notify");
    await pruneNotifications(now);
    const left = (await client.execute("select title from notifications order by id")).rows.map((r) => r.title);
    expect(left).toEqual(["읽음 100일", "안 읽음 170일"]);
    const plan = (await client.execute("explain query plan delete from notifications where created_at < 1")).rows.map((r) => String(r.detail)).join(" ");
    expect(plan).toContain("notifications_created");
  });
});

describe("DB 위치 없이 운영 서버 켜기", () => {
  it("production 에서 DB_FILE 이 없으면 DB 를 열지 않고 까닭을 알린다(빈 DB 를 만들지 않음)", () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "bg-nodb-"));
    const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production" };
    delete env.DB_FILE;
    const tsx = path.resolve("node_modules/.bin/tsx");
    const script = `import("${path.resolve("src/db/index.ts").replace(/\\/g, "/")}").then(() => console.log("열림"), (e) => console.log("막힘:" + e.message))`;
    const out = execFileSync(tsx, ["-e", script], { cwd, env, encoding: "utf8" });
    expect(out).toContain("막힘:DB 위치(DB_FILE)");
    expect(fs.existsSync(path.join(cwd, "data"))).toBe(false);
  });
});
