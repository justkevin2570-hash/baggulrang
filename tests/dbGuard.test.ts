/** 저장 중 DB 오류를 한국어 실패 결과로(10차 점검 AE5) */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { DB_BUSY_MESSAGE, DB_DISK_MESSAGE, dbErrorMessage, guardDb } = await import("@/lib/server/dbGuard");

const libsql = (code: string, message: string) => Object.assign(new Error(message), { code });
const drizzle = (cause: unknown) => Object.assign(new Error("Failed query: insert into ..."), { cause });

describe("dbGuard", () => {
  it("잠김·읽기 전용·디스크 오류를 알아본다(drizzle 로 감싼 것도)", () => {
    expect(dbErrorMessage(drizzle(libsql("SQLITE_BUSY", "database is locked")))).toBe(DB_BUSY_MESSAGE);
    expect(dbErrorMessage(libsql("SQLITE_READONLY", "attempt to write a readonly database"))).toBe(DB_DISK_MESSAGE);
    expect(dbErrorMessage(drizzle(libsql("SQLITE_IOERR_WRITE", "disk I/O error")))).toBe(DB_DISK_MESSAGE);
    expect(dbErrorMessage(libsql("SQLITE_CONSTRAINT_UNIQUE", "UNIQUE constraint failed"))).toBeNull();
    expect(dbErrorMessage(new Error("NEXT_REDIRECT"))).toBeNull();
  });

  it("DB 오류는 실패 결과로, 그 밖의 오류는 그대로 던진다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const busy = guardDb(async () => {
      throw drizzle(libsql("SQLITE_BUSY", "database is locked"));
    });
    expect(await busy()).toEqual({ ok: false, error: DB_BUSY_MESSAGE, errors: [DB_BUSY_MESSAGE] });
    const other = guardDb(async () => {
      throw new Error("NEXT_REDIRECT");
    });
    await expect(other()).rejects.toThrow("NEXT_REDIRECT");
    const custom = guardDb(async () => {
      throw libsql("SQLITE_FULL", "database or disk is full");
    }, (error) => ({ saved: 0, errors: [error] }));
    expect(await custom()).toEqual({ saved: 0, errors: [DB_DISK_MESSAGE] });
  });
});
