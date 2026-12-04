/**
 * 로그인·비밀번호 빈틈(10차 점검 AE9): 길이 제한, 꾸민 주소로 잠금 피하기(아이디별 잠금이 점점 길게),
 * '지금 비밀번호' 맞혀 보기 막기, 비밀번호 규칙.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { passwordRuleError } from "@/lib/passwordRules";

vi.mock("server-only", () => ({}));
const jar = new Map<string, string>();
let ip = "10.0.0.1";
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": ip }),
}));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-login-"));
process.env.DB_FILE = path.join(dir, "t.db");

type Db = typeof import("@/db");
let client: Db["client"];
let auth: typeof import("@/lib/server/auth");

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-03-03T03:00:00Z"));
  const m = await import("@/db");
  await m.dbReady;
  client = m.client;
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await client.execute("PRAGMA foreign_keys = OFF");
  await migrate(m.db as never, { migrationsFolder: "./drizzle" });
  await client.execute("PRAGMA foreign_keys = ON");
  auth = await import("@/lib/server/auth");
});
afterAll(() => vi.useRealTimers());

beforeEach(async () => {
  jar.clear();
  for (const t of ["notifications", "sessions", "users"]) await client.execute(`delete from ${t}`);
  const h = bcrypt.hashSync("right-pass-1", 4);
  await client.execute({ sql: "insert into users(id,login_id,name,password_hash,role) values (1,'admin','관리자',?,'admin'),(2,'kim','김',?,'teacher')", args: [h, h] });
  auth.clearLoginFails("kim");
});

const adminNews = async () => (await client.execute("select title from notifications where user_id = 1")).rows.map((r) => String(r.title));

describe("로그인 잠금", () => {
  it("터무니없이 긴 아이디·비밀번호는 DB·bcrypt 에 넘기지 않고 거절", async () => {
    expect(await auth.login("k".repeat(1_000_000), "x")).toBe("bad");
    expect(await auth.login("kim", "x".repeat(10_000))).toBe("bad");
  });

  it("주소를 바꿔 가며 틀려도 아이디별 30번에 잠기고, 잠길 때마다 길어지며 관리자께 알림", async () => {
    const burst = async () => {
      let last = "";
      for (let i = 0; i < 30; i++) {
        ip = `10.1.${i}.${Math.floor(Date.now() / 1000) % 250}`;
        last = await auth.login("kim", `wrong${i}`);
      }
      return last;
    };
    expect(await burst()).toBe("locked");
    expect(await adminNews()).toEqual(["로그인 잠김"]);
    // 1번째 잠금 10분 → 11분 뒤 풀림, 다시 30번이면 1시간
    vi.setSystemTime(new Date(Date.now() + 11 * 60_000));
    expect(await burst()).toBe("locked");
    vi.setSystemTime(new Date(Date.now() + 30 * 60_000));
    ip = "10.9.9.9";
    expect(await auth.login("kim", "right-pass-1")).toBe("locked"); // 1시간 잠금 중
    vi.setSystemTime(new Date(Date.now() + 31 * 60_000));
    expect(await auth.login("kim", "right-pass-1")).toBe("ok");
    expect(await adminNews()).toHaveLength(2);
  });
});

describe("비밀번호 바꾸기", () => {
  it("'지금 비밀번호'를 5번 틀리면 이 로그인을 끊고 10분 막는다", async () => {
    jar.set("tt_session", "tok");
    const sid = createHash("sha256").update("tok").digest("hex");
    await client.execute({ sql: "insert into sessions(id,user_id,expires_at) values (?,2,?)", args: [sid, Date.now() + 86400_000] });
    for (let i = 0; i < 4; i++) expect(await auth.changeOwnPassword(2, `nope${i}`, "new-pass-9")).toMatch(/맞지 않습니다/);
    expect(await auth.changeOwnPassword(2, "nope5", "new-pass-9")).toMatch(/로그아웃/);
    expect((await client.execute("select count(*) n from sessions")).rows[0].n).toBe(0);
    expect(await auth.changeOwnPassword(2, "right-pass-1", "new-pass-9")).toMatch(/잠시 막았습니다/);
  });

  it("아이디와 같은 비밀번호·앞뒤 공백·72바이트 넘음은 거절", async () => {
    expect(await auth.changeOwnPassword(1, "right-pass-1", "admin")).toMatch(/8자/);
    expect(await auth.changeOwnPassword(1, "right-pass-1", "ADMINadmin")).toBeNull();
    expect(passwordRuleError("kimkimkim", "KimKimKim")).toMatch(/아이디와 같은/);
    expect(passwordRuleError(" abcdefgh", "kim")).toMatch(/띄어쓰기/);
    expect(passwordRuleError("가".repeat(25), "kim")).toMatch(/너무 깁니다/);
    expect(passwordRuleError("가".repeat(24), "kim")).toBeNull();
    expect(passwordRuleError("short", "kim")).toMatch(/8자/);
  });
});
