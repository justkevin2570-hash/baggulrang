/**
 * 시간표 가져오기와 확정된 교체(10차 점검 AE1).
 * 바뀌는 수업의 교체는 짝까지 함께 없애고, 새 시간표와 새로 겹치는 교체도 없앤다. 가져오기 전부터 있던 겹침은 건드리지 않는다.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-import-"));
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

/**
 * 1-1반: X(월1, A) · Y(화2, B) · V(목4, C)
 * 묶음 100: 3/8 X(월1) ↔ 3/9 Y(화2) 맞바꾸기
 * 묶음 101: 3/16 Y(화2) → 3/17 수3 으로 옮기기
 * 묶음 102: 3/23 Y(화2) → 3/25 목4 으로 옮기기(V 와 겹치는데 관리자가 경고를 무시하고 저장한 것)
 */
async function setup(xValidFrom: string | null) {
  for (const t of ["notifications", "lesson_overrides", "change_requests", "change_bundles", "lesson_classes", "lessons", "classes", "subjects", "users", "teachers"]) await client.execute(`delete from ${t}`);
  await client.execute("insert into teachers(id,name) values (1,'A'),(2,'B'),(3,'C'),(4,'D')");
  await client.execute("insert into subjects(id,name) values (1,'국어')");
  await client.execute("insert into classes(id,grade,number) values (1,1,1)");
  await client.execute({ sql: "insert into lessons(id,weekday,period,subject_id,teacher_id,valid_from) values (10,1,1,1,1,?),(20,2,2,1,2,null),(30,4,4,1,3,null)", args: [xValidFrom] });
  await client.execute("insert into lesson_classes(lesson_id,class_id) values (10,1),(20,1),(30,1)");
  await client.execute("insert into users(id,login_id,name,password_hash,role) values (1,'admin','관리자','x','admin')");
  await client.execute("insert into change_bundles(id,kind,summary,created_by) values (100,'swap','3/8 X↔Y',1),(101,'swap','3/16 Y 옮김',1),(102,'swap','3/23 Y 옮김(겹침 무시)',1)");
  await client.execute(
    "insert into lesson_overrides(bundle_id,lesson_id,date,target_date,target_period) values (100,10,'2027-03-08','2027-03-09',2),(100,20,'2027-03-09','2027-03-08',1),(101,20,'2027-03-16','2027-03-17',3),(102,20,'2027-03-23','2027-03-25',4)",
  );
}

/** 3/2부터: X 를 지우고 월1 에 새 수업(D), 수3 에 새 수업(C) */
const plan = () => ({
  newTeachers: [],
  newSubjects: [],
  newClasses: [],
  newRooms: [],
  lessons: [
    { id: 20, weekday: 2, period: 2, subject: "#1", teacher: "#2", roomId: null, classes: ["#1"], groupName: null, displayClass: null },
    { id: 30, weekday: 4, period: 4, subject: "#1", teacher: "#3", roomId: null, classes: ["#1"], groupName: null, displayClass: null },
    { id: null, weekday: 1, period: 1, subject: "#1", teacher: "#4", roomId: null, classes: ["#1"], groupName: null, displayClass: null },
    { id: null, weekday: 3, period: 3, subject: "#1", teacher: "#3", roomId: null, classes: ["#1"], groupName: null, displayClass: null },
  ],
  deleteIds: [10],
  scopeClassIds: [1],
  updateIds: [],
  insertCount: 2,
  keepCount: 2,
  periodsPerDay: [7, 7, 7, 7, 7],
  errors: [],
  warnings: [],
  teacherRef: (n: string) => n,
  classRef: () => "#1",
});

const rows = async (q: string) => (await client.execute(q)).rows.map((r) => ({ ...r }));

describe("시간표 가져오기와 확정된 교체", () => {

  for (const [label, validFrom] of [
    ["이미 시작한 수업이 끝날 때", null],
    ["아직 시작 안 한 수업이 지워질 때", "2027-03-02"],
  ] as const) {
    it(`${label}: 교체 짝까지 없애고, 새로 겹치는 교체도 없애고, 전부터 있던 겹침은 그대로`, async () => {
      await setup(validFrom);
      const { applyImport } = await import("@/lib/server/importTimetable");
      const r = await applyImport({ teachers: [] }, plan() as never, {}, "2027-03-02");

      const active = await rows("select bundle_id, lesson_id from lesson_overrides where active = 1 order by id");
      // 100: X 가 바뀌어 짝(Y)까지 꺼짐. 101: Y 를 옮긴 수3 에 새 수업이 들어와 꺼짐. 102: 가져오기 전부터 겹쳐 있던 것이라 그대로
      expect(active).toEqual([{ bundle_id: 102, lesson_id: 20 }]);
      const bundles = await rows("select id, status from change_bundles order by id");
      expect(bundles).toEqual([
        { id: 100, status: "cancelled" },
        { id: 101, status: "cancelled" },
        { id: 102, status: "confirmed" },
      ]);
      expect(r.droppedSwaps.sort()).toEqual(["3/16 Y 옮김", "3/8 X↔Y"]);
    });
  }
  it("교시 수가 줄면(AE14) 없어지는 교시로 옮겨 둔 교체를 짝까지 없애고, 미리보기에도 센다", async () => {
    await setup(null);
    // 묶음 103: 3/30 Y(화2) → 3/31 수7 으로 옮기기. 새 시간표는 수요일이 6교시까지
    await client.execute("insert into change_bundles(id,kind,summary,created_by) values (103,'swap','3/30 Y → 수7',1)");
    await client.execute("insert into lesson_overrides(bundle_id,lesson_id,date,target_date,target_period) values (103,20,'2027-03-30','2027-03-31',7)");
    const p = plan();
    p.periodsPerDay = [7, 7, 6, 7, 7];
    const { applyImport, countLosses } = await import("@/lib/server/importTimetable");
    const before = await countLosses([], "2027-03-02", p.periodsPerDay);
    expect(before.swaps).toEqual(["3/30 Y → 수7"]);
    const r = await applyImport({ teachers: [] }, p as never, {}, "2027-03-02");
    expect(r.droppedSwaps).toContain("3/30 Y → 수7");
    expect(await rows("select status from change_bundles where id = 103")).toEqual([{ status: "cancelled" }]);
    expect(await rows("select count(*) n from lesson_overrides where bundle_id = 103 and active = 1")).toEqual([{ n: 0 }]);
  });
  it("아직 시작 안 한 수업을 다시 가져와 지울 때(AE2): 겹침이 없어도 짝 교체를 없애고, 신청은 무효로 알림", async () => {
    await setup("2027-03-02");
    // 묶음 101·102 를 빼서 화2 수업 Y 에는 묶음 100(X↔Y) 짝만 남긴다. 새 시간표엔 월1 수업이 없어 겹침이 생기지 않는다
    await client.execute("delete from change_bundles where id in (101,102)");
    await client.execute("insert into users(id,login_id,name,password_hash,role,teacher_id) values (2,'a','A','x','teacher',1),(3,'b','B','x','teacher',2)");
    await client.execute(
      `insert into change_requests(requested_by,teacher_id,lesson_id,date,kind,ops,summary) values (2,1,10,'2027-03-15','swap','[{"lessonId":10,"date":"2027-03-15","targetDate":"2027-03-16","targetPeriod":2}]','3/15 X 옮김 신청')`,
    );
    const p = plan();
    p.lessons = p.lessons.filter((l) => !(l.weekday === 1 && l.period === 1));
    const { applyImport } = await import("@/lib/server/importTimetable");
    const r = await applyImport({ teachers: [] }, p as never, {}, "2027-03-02");

    expect(await rows("select id from lessons where id = 10")).toEqual([]);
    expect(await rows("select bundle_id, lesson_id from lesson_overrides where active = 1")).toEqual([]);
    expect(await rows("select id, status from change_bundles")).toEqual([{ id: 100, status: "cancelled" }]);
    expect(r.droppedSwaps).toEqual(["3/8 X↔Y"]);
    const got = await rows("select user_id, title from notifications order by user_id, title");
    expect(got).toEqual([
      { user_id: 2, title: "교체 신청 무효" },
      { user_id: 2, title: "기본 시간표가 바뀌어 교체가 없어졌습니다" },
      { user_id: 3, title: "기본 시간표가 바뀌어 교체가 없어졌습니다" },
    ]);
  });
});
