/**
 * 학기 시뮬레이션에서 찾은 두 문제의 재현 시험(데모 학교 DB).
 * 1) 관리자가 넣어 둔 다른 교과 대강이 수업을 옮길 때 따라가면, 선생님 신청도 받아들인다(새로 고른 다른 교과 대강은 여전히 막음).
 * 2) 수업 넘기기: 그 날 앞에서 뒤로 옮겨 둔 수업은 걸린 교체로 막고(넘긴 뒤 원래 선생님으로 남지 않게),
 *    그 날 뒤에서 앞으로 당겨 이미 한 수업은 취소하라고 하지 않고 날짜를 뒤로 잡으라고 안내한다.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/server/device", () => ({ phoneRefusal: async () => null }));
vi.mock("@/lib/server/auth", async (orig) => ({ ...(await orig<object>()), requireAdmin: async () => ADMIN }));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-ties-"));
process.env.DB_FILE = path.join(dir, "t.db");
const ADMIN = { id: 1, loginId: "admin", name: "관리자", role: "admin" as const, teacherId: null, canManageEvents: true, mustChangePassword: false, expiresAt: 0 };

/* eslint-disable @typescript-eslint/no-explicit-any */
let M: any;
const form = (o: Record<string, string | number>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, String(v));
  return f;
};
const MON = "2027-03-08"; // 월요일
const day = (n: number) => M.dates.addDays(MON, n);
const setToday = (d: string) => vi.setSystemTime(new Date(`${d}T07:50:00+09:00`));

beforeAll(async () => {
  const env = { ...process.env, DB_FILE: process.env.DB_FILE };
  const tsx = path.join("node_modules", ".bin", "tsx");
  execFileSync(tsx, ["scripts/migrate.ts"], { env, stdio: "ignore" });
  execFileSync(tsx, ["--conditions=react-server", "scripts/seed.ts"], { env, stdio: "ignore" });
  vi.useFakeTimers({ toFake: ["Date"] });
  const db = await import("@/db");
  await db.dbReady;
  M = {
    ...db,
    actions: await import("@/app/(app)/admin/actions"),
    changes: await import("@/lib/server/changes"),
    requests: await import("@/lib/server/requests"),
    views: await import("@/lib/server/views"),
    data: await import("@/lib/server/data"),
    events: await import("@/lib/server/events"),
    board: await import("@/lib/timetable/board"),
    sets: await import("@/lib/timetable/sets"),
    dates: await import("@/lib/timetable/dates"),
  };
  const [a] = (await db.client.execute("select id from users where role = 'admin' limit 1")).rows;
  ADMIN.id = Number(a.id);
}, 180_000);
afterAll(() => vi.useRealTimers());

/** 교체 화면 계산으로 source 를 보낼 수 있는 칸(mode 가 맞는 'ok')을 찾는다 */
async function findSlot(source: any, dates: string[], mode: "swap" | "move", ok: (s: { date: string; period: number }) => boolean = () => true) {
  const m = await M.data.getMaster();
  const [overrides, abs, events] = await Promise.all([M.data.loadOverrides(dates[0], dates.at(-1)), M.data.loadAbsences(dates[0], dates.at(-1)), M.events.loadEvents(dates[0], dates.at(-1))]);
  const ctx0 = { lessons: m.lessons, overrides, absences: M.data.toEngineAbsences(abs), settings: m.engineSettings, names: m.names, events, gradeOf: (c: number) => m.classById.get(c)?.grade, now: { date: M.dates.todayKST(), period: 0 }, dates, pending: [] };
  const { occs, ctx } = M.board.boardBase(ctx0);
  const src = M.sets.setMembersOf(occs, occs.find((o: any) => o.key === source.key));
  for (const date of dates)
    for (let p = 1; p <= 7; p++) {
      if (!ok({ date, period: p })) continue;
      const v = M.board.evaluateSlot(occs, occs, ctx, {}, src, date, p);
      if (v.kind === "ok" && v.mode === mode) return { ops: v.ops, occs, partners: M.board.swapPartners(occs, src, date, p) };
    }
  return null;
}

describe("시뮬레이션에서 찾은 문제", () => {
  it("관리자가 넣은 다른 교과 대강이 따라가는 교체는 선생님도 신청할 수 있다", async () => {
    setToday(MON);
    const m = await M.data.getMaster();
    const dates = [day(1), day(2), day(3), day(4)];
    const d = await M.views.loadDays(dates);
    const dept = (id: number) => m.departments.get(id) ?? null;
    let tried = 0;
    for (const o of d.occs.filter((x: any) => x.date === day(1) && x.status === "normal" && !x.groupName && x.teacherId != null)) {
      // 그 시간 빈 선생님 가운데 교과가 다른 선생님을 대강으로(관리자는 넣을 수 있다)
      const active = m.teachers.filter((t: any) => t.active).map((t: any) => t.id);
      const free: number[] = M.board.freeTeachers(d.occs, { absences: d.absences } as any, active, o.date, o.period);
      const other = free.find((t) => dept(t) && dept(o.teacherId) && dept(t) !== dept(o.teacherId) && !String(dept(t)).includes(String(dept(o.teacherId))));
      if (!other) continue;
      const cov = await M.changes.commitChange({ ops: [M.board.coverChange(o, {}, "substitute", other).op], kind: "substitute", user: ADMIN, notify: false });
      expect(cov.ok).toBe(true);
      // 그 수업을 같은 반 다른 수업과 맞바꾸는 교체(대강 선생님이 따라감)를 상대 수업 선생님이 신청
      const now = (await M.views.loadDays(dates)).occs.find((x: any) => x.key === o.key);
      const found = await findSlot(now, dates, "swap", (s) => s.date !== o.date || s.period !== o.period);
      const partner = found?.partners?.[0];
      const users = (await M.client.execute("select id, login_id, name, teacher_id from users where role = 'teacher'")).rows;
      const u = partner && users.find((r: any) => Number(r.teacher_id) === partner.teacherId);
      if (!found || !u || partner.teacherId === other) {
        await M.changes.cancelBundle(cov.bundleId, ADMIN, false);
        continue;
      }
      const carriedOp = found.ops.find((op: any) => op.lessonId === o.lessonId);
      expect(carriedOp.teacherId).toBe(other); // 대강 선생님이 따라감
      const user = { id: Number(u.id), loginId: String(u.login_id), name: String(u.name), role: "teacher" as const, teacherId: partner.teacherId, canManageEvents: false, mustChangePassword: false, expiresAt: 0 };
      const res = await M.requests.createRequest({ user, ops: found.ops, kind: "swap", absenceType: null });
      expect(res.ok ? "ok" : res.errors.join(" ")).toBe("ok");
      // 뒷정리(새로 고른 다른 교과 대강을 막는 것은 tests/requests.test.ts 가 본다)
      await M.requests.withdrawRequest((await M.client.execute("select max(id) id from change_requests")).rows[0].id, user);
      tried++;
      break;
    }
    expect(tried).toBe(1);
  });

  it("수업 넘기기: 그 날 앞에서 뒤로 옮겨 둔 수업이 있으면 막고, 취소하면 넘긴 선생님 수업이 남지 않는다", async () => {
    setToday(day(7));
    const m = await M.data.getMaster();
    const from = day(10); // 다음 주 수요일부터
    const dates = [day(8), day(9), day(10), day(11), day(14), day(15)];
    const d = await M.views.loadDays(dates);
    // 넘기는 날 앞(화)의 수업을 넘기는 날 뒤(다음 주)로 옮긴다
    let moved: any = null;
    let teacher = 0;
    for (const o of d.occs.filter((x: any) => x.date === day(8) && x.status === "normal" && !x.groupName && x.teacherId != null)) {
      const f = await findSlot(o, dates, "swap", (s) => s.date >= day(14));
      if (!f) continue;
      const res = await M.changes.commitChange({ ops: f.ops, kind: "swap", user: ADMIN, notify: false });
      if (!res.ok) continue;
      moved = { o, bundleId: res.bundleId };
      teacher = o.teacherId;
      break;
    }
    expect(moved).not.toBeNull();
    const ins = await M.client.execute({ sql: "insert into teachers (name, department, active, public_name_auto) values ('기간제', ?, 1, 1) returning id", args: [m.teacherById.get(teacher)?.department ?? null] });
    const newT = Number(ins.rows[0].id);
    const r1 = await M.actions.handOverLessons(form({ fromTeacher: teacher, toTeacher: newT, from }));
    expect(r1.ok).toBe(false);
    expect(r1.error).toContain("옮겨 둔 교체");
    // 안내대로 그 교체를 취소하면(앞날 교체라 지난 기록은 그대로) 넘길 수 있고, 넘긴 날 뒤에 원래 선생님 수업이 없다
    const other = (await M.client.execute({ sql: "select distinct o.bundle_id from lesson_overrides o join lessons l on l.id = o.lesson_id where o.active and l.teacher_id = ? and (o.date >= ? or coalesce(o.target_date, o.date) >= ?)", args: [teacher, from, from] })).rows;
    for (const b of other) expect((await M.changes.cancelBundle(Number(b.bundle_id), ADMIN, false)).ok).toBe(true);
    const r2 = await M.actions.handOverLessons(form({ fromTeacher: teacher, toTeacher: newT, from }));
    expect(r2.ok ? "ok" : r2.error).toBe("ok");
    const after = await M.views.loadDays(dates.filter((x) => x >= from));
    expect(after.occs.filter((o: any) => o.teacherId === teacher && o.origTeacherId === teacher)).toEqual([]);
  });

  it("수업 넘기기: 그 날 뒤에서 앞으로 당겨 이미 한 수업은 취소하라고 하지 않고 날짜를 뒤로 잡으라고 한다", async () => {
    setToday(day(14));
    const m = await M.data.getMaster();
    const dates = [day(15), day(16), day(17), day(18), day(21), day(22), day(23), day(24), day(25)];
    const d = await M.views.loadDays(dates);
    // 다다음 주(22일 뒤) 수업을 이번 주(15일 뒤)로 당긴다
    let pulled: any = null;
    for (const o of d.occs.filter((x: any) => x.date === day(22) && x.status === "normal" && !x.groupName && x.teacherId != null)) {
      const f = await findSlot(o, dates, "swap", (s) => s.date === day(15));
      if (!f) continue;
      const res = await M.changes.commitChange({ ops: f.ops, kind: "swap", user: ADMIN, notify: false });
      if (res.ok) {
        pulled = { o, at: f.ops[0] };
        break;
      }
    }
    expect(pulled).not.toBeNull();
    const t = pulled.o.teacherId;
    const before = (await M.views.loadDays([day(15)])).occs.filter((o: any) => o.date === day(15)).map((o: any) => `${o.key}:${o.teacherId}`).sort();
    // 당긴 수업을 한 뒤(오늘 = 17일 뒤), 그 수업의 원래 날짜(22일 뒤)보다 앞에서 넘기려 하면
    setToday(day(17));
    const ins = await M.client.execute({ sql: "insert into teachers (name, department, active, public_name_auto) values ('기간제2', ?, 1, 1) returning id", args: [m.teacherById.get(t)?.department ?? null] });
    const newT = Number(ins.rows[0].id);
    const r1 = await M.actions.handOverLessons(form({ fromTeacher: t, toTeacher: newT, from: day(21) }));
    expect(r1.ok).toBe(false);
    expect(r1.error).toContain("이미 한 교체");
    expect(r1.error).toContain(M.dates.formatDateShort(day(23)));
    // 지난 시간표는 그대로
    const still = (await M.views.loadDays([day(15)])).occs.filter((o: any) => o.date === day(15)).map((o: any) => `${o.key}:${o.teacherId}`).sort();
    expect(still).toEqual(before);
  });

  it("수업 넘기기: 넘기는 선생님이 그 날부터 맡은 대강(확정·진행 중 신청)이 있으면 막고 알려 준다. 그 전 대강은 상관없다", async () => {
    setToday(day(28));
    const m = await M.data.getMaster();
    const from = day(30);
    const before = day(29);
    const after = day(31);
    const d = await M.views.loadDays([before, after]);
    const dept = (id: number) => m.departments.get(id) ?? null;
    const active = m.teachers.filter((t: any) => t.active).map((t: any) => t.id);
    const users = (await M.client.execute("select id, login_id, name, teacher_id from users where role = 'teacher'")).rows;
    const userOf = (tid: number) => {
      const u = users.find((r: any) => Number(r.teacher_id) === tid);
      return u && { id: Number(u.id), loginId: String(u.login_id), name: String(u.name), role: "teacher" as const, teacherId: tid, canManageEvents: false, mustChangePassword: false, expiresAt: 0 };
    };
    // 그 날 뒤(after) 다른 선생님 수업 o 에, 같은 교과이고 그 시간 빈 선생님 T 를 대강으로. T 는 그 전 날(before)에도 대강을 하나 맡는다
    let pick: any = null;
    for (const o of d.occs.filter((x: any) => x.date === after && x.status === "normal" && !x.groupName && x.teacherId != null && userOf(x.teacherId))) {
      const free: number[] = M.board.freeTeachers(d.occs, { absences: d.absences } as any, active, o.date, o.period);
      const T = free.find((t) => t !== o.teacherId && dept(t) && dept(t) === dept(o.teacherId) && m.lessons.some((l: any) => l.teacherId === t));
      if (!T) continue;
      const early = d.occs.find((x: any) => x.date === before && x.status === "normal" && !x.groupName && x.teacherId != null && x.teacherId !== T && M.board.freeTeachers(d.occs, { absences: d.absences } as any, [T], x.date, x.period).length);
      if (!early) continue;
      pick = { o, T, early };
      break;
    }
    expect(pick).not.toBeNull();
    const { o, T, early } = pick;
    const pre = await M.changes.commitChange({ ops: [M.board.coverChange(early, {}, "substitute", T).op], kind: "substitute", user: ADMIN, notify: false });
    expect(pre.ok).toBe(true);
    const cov = await M.changes.commitChange({ ops: [M.board.coverChange(o, {}, "substitute", T).op], kind: "substitute", user: ADMIN, notify: false });
    expect(cov.ok).toBe(true);
    const ins = await M.client.execute({ sql: "insert into teachers (name, department, active, public_name_auto) values ('기간제3', ?, 1, 1) returning id", args: [dept(T)] });
    const newT = Number(ins.rows[0].id);
    const lessonsBefore = (await M.client.execute({ sql: "select count(*) n from lessons where teacher_id = ?", args: [T] })).rows[0].n;

    const r1 = await M.actions.handOverLessons(form({ fromTeacher: T, toTeacher: newT, from }));
    expect(r1.ok).toBe(false);
    expect(r1.error).toContain("대강·자습 감독이 1건");
    expect(r1.error).toContain(`${M.dates.formatDateShort(after)} ${o.period}교시`);
    expect(r1.error).not.toContain(M.dates.formatDateShort(before)); // 그 전 대강은 넘기기와 상관없다
    expect((await M.client.execute({ sql: "select count(*) n from lessons where teacher_id = ?", args: [T] })).rows[0].n).toBe(lessonsBefore); // 아무것도 바뀌지 않음

    // 확정 대강을 취소하고, 이번에는 수업 선생님이 T 를 대강으로 고른 신청(승인 대기)을 넣어도 막는다
    expect((await M.changes.cancelBundle(cov.bundleId, ADMIN, false)).ok).toBe(true);
    const owner = userOf(o.teacherId)!;
    const now = (await M.views.loadDays([after])).occs.find((x: any) => x.key === o.key);
    const req = await M.requests.createRequest({ user: owner, ops: [M.board.coverChange(now, {}, "substitute", T).op], kind: "substitute", absenceType: null });
    expect(req.ok ? "ok" : req.errors.join(" ")).toBe("ok");
    const r2 = await M.actions.handOverLessons(form({ fromTeacher: T, toTeacher: newT, from }));
    expect(r2.ok).toBe(false);
    expect(r2.error).toContain("진행 중 신청");

    // 신청을 거두면 넘길 수 있고, 휴직이면 재직 해제도 하라고 안내한다
    await M.requests.withdrawRequest((await M.client.execute("select max(id) id from change_requests")).rows[0].id, owner);
    const r3 = await M.actions.handOverLessons(form({ fromTeacher: T, toTeacher: newT, from }));
    expect(r3.ok ? r3.message ?? "ok" : r3.error).toContain("재직 해제");
  });
});
