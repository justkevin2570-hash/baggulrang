/**
 * 행사 권한 선생님(관리자 아님)의 행사 제한(10차 점검 AE4).
 * 지난 날짜 막기 · 14일까지 · 승인된 신청은 그대로(관리자 알림) · 같은 행사 소식은 10분에 한 번.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-event-"));
process.env.DB_FILE = path.join(dir, "t.db");

type Db = typeof import("@/db");
let client: Db["client"];
let saveEvent: typeof import("@/lib/server/events").saveEvent;

const admin = { id: 1, loginId: "admin", name: "관리자", role: "admin" as const, teacherId: null, canManageEvents: true, mustChangePassword: false, expiresAt: 0 };
const ev = { id: 2, loginId: "ev", name: "행사", role: "teacher" as const, teacherId: 2, canManageEvents: true, mustChangePassword: false, expiresAt: 0 };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-03-03T03:00:00Z")); // 3/3(수) 낮(KST)
  const m = await import("@/db");
  await m.dbReady;
  client = m.client;
  const { migrate } = await import("drizzle-orm/libsql/migrator");
  await client.execute("PRAGMA foreign_keys = OFF");
  await migrate(m.db as never, { migrationsFolder: "./drizzle" });
  await client.execute("PRAGMA foreign_keys = ON");
  ({ saveEvent } = await import("@/lib/server/events"));
});
afterAll(() => vi.useRealTimers());

/** 1-1반 월1 수업(선생님 1), 선생님 1 의 3/8 승인된 신청 · 선생님 3 의 3/8 대기 신청 */
beforeEach(async () => {
  for (const t of ["notifications", "events", "change_requests", "lesson_classes", "lessons", "classes", "subjects", "users", "teachers"]) await client.execute(`delete from ${t}`);
  await client.execute("insert into teachers(id,name) values (1,'A'),(2,'B'),(3,'C')");
  await client.execute("insert into subjects(id,name) values (1,'국어')");
  await client.execute("insert into classes(id,grade,number) values (1,1,1)");
  await client.execute("insert into lessons(id,weekday,period,subject_id,teacher_id) values (10,1,1,1,1),(11,1,2,1,3)");
  await client.execute("insert into lesson_classes(lesson_id,class_id) values (10,1),(11,1)");
  await client.execute("insert into users(id,login_id,name,password_hash,role,teacher_id,can_manage_events) values (1,'admin','관리자','x','admin',null,0),(2,'ev','행사','x','teacher',2,1),(3,'a','A','x','teacher',1,0),(4,'c','C','x','teacher',3,0)");
  await client.execute(
    `insert into change_requests(requested_by,teacher_id,lesson_id,date,kind,ops,summary,status) values
     (3,1,10,'2027-03-08','swap','[{"lessonId":10,"date":"2027-03-08","teacherId":2}]','승인된 신청','approved'),
     (4,3,11,'2027-03-08','swap','[{"lessonId":11,"date":"2027-03-08","teacherId":2}]','대기 신청','pending')`,
  );
});

const input = (from: string, to: string) => ({ name: "체육대회", dateFrom: from, dateTo: to, periods: [], scope: "all", grades: [], classIds: [], cancelsLessons: true, note: null });
const statuses = async () => (await client.execute("select summary, status from change_requests order by id")).rows.map((r) => `${r.summary}:${r.status}`);
const titles = async (user: number) => (await client.execute({ sql: "select title from notifications where user_id = ? order by id", args: [user] })).rows.map((r) => String(r.title));

describe("행사 권한 선생님의 행사 제한", () => {
  it("지난 날짜가 들어가면 막고, 관리자는 된다", async () => {
    const r = await saveEvent(ev, input("2027-03-02", "2027-03-04"));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("지난 날짜") });
    expect(await saveEvent(admin, input("2027-03-02", "2027-03-04"))).toMatchObject({ ok: true });
  });

  it("14일을 넘으면 막는다", async () => {
    expect(await saveEvent(ev, input("2027-03-04", "2027-03-18"))).toMatchObject({ ok: false, error: expect.stringContaining("14일") });
    expect(await saveEvent(ev, input("2027-03-04", "2027-03-17"))).toMatchObject({ ok: true });
  });

  it("승인된 신청은 그대로 두고 관리자께 알리고, 대기 신청만 무효", async () => {
    const r = await saveEvent(ev, input("2027-03-08", "2027-03-08"));
    expect(r).toMatchObject({ ok: true, expired: 1, kept: 1 });
    expect(await statuses()).toEqual(["승인된 신청:approved", "대기 신청:expired"]);
    expect(await titles(1)).toEqual(["행사와 겹치는 승인된 신청"]);
  });

  it("관리자는 승인된 신청까지 무효로 한다", async () => {
    expect(await saveEvent(admin, input("2027-03-08", "2027-03-08"))).toMatchObject({ ok: true, expired: 2, kept: 0 });
  });

  it("이미 시작한 행사는 이름·끝나는 날만 고칠 수 있다", async () => {
    vi.setSystemTime(new Date("2027-03-01T03:00:00Z"));
    const r = await saveEvent(ev, input("2027-03-02", "2027-03-05"));
    vi.setSystemTime(new Date("2027-03-03T03:00:00Z"));
    if (!r.ok) throw new Error(r.error);
    expect(await saveEvent(ev, { ...input("2027-03-02", "2027-03-06"), name: "체육대회2" }, r.id)).toMatchObject({ ok: true });
    expect(await saveEvent(ev, { ...input("2027-03-02", "2027-03-06"), periods: [1] }, r.id)).toMatchObject({ ok: false });
  });

  it("같은 행사를 몇 번 고쳐 저장해도 10분 안에는 소식 한 번", async () => {
    const r = await saveEvent(ev, input("2027-03-08", "2027-03-08"));
    if (!r.ok) throw new Error(r.error);
    for (const name of ["체육대회 1", "체육대회 2", "체육대회 3"]) await saveEvent(ev, { ...input("2027-03-08", "2027-03-08"), name }, r.id);
    expect((await titles(4)).filter((t) => t === "행사로 수업 없음")).toHaveLength(1);
    vi.setSystemTime(new Date("2027-03-03T03:11:00Z"));
    await saveEvent(ev, { ...input("2027-03-08", "2027-03-08"), name: "체육대회 4" }, r.id);
    expect((await titles(4)).filter((t) => t === "행사로 수업 없음")).toHaveLength(2);
    vi.setSystemTime(new Date("2027-03-03T03:00:00Z"));
  });
});
