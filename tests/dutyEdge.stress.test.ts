/**
 * 복무·일정 특이 상황(하나씩 정해 두고 결과를 본다). 데모 학교를 새로 만들어 쓴다.
 * 결과는 STRESS_EDGE_REPORT(없으면 임시 폴더)에 표로 남긴다. 앱이 깨지는 것(오류·시간 겹침)만 실패로 본다.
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

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-edge-"));
process.env.DB_FILE = path.join(dir, "t.db");
const ADMIN = { id: 1, loginId: "admin", name: "관리자", role: "admin" as const, teacherId: null, canManageEvents: true, mustChangePassword: false, expiresAt: 0 };

/* eslint-disable @typescript-eslint/no-explicit-any */
let M: any;
let W: string[] = []; // 다음 주 월~금
const rows: { id: string; case: string; result: string; verdict: "통과" | "판단 필요" | "문제" }[] = [];
const report = (id: string, c: string, result: string, verdict: "통과" | "판단 필요" | "문제") => rows.push({ id, case: c, result, verdict });

const form = (o: Record<string, string | number | boolean | undefined>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== false) f.set(k, v === true ? "1" : String(v));
  return f;
};

beforeAll(async () => {
  const env = { ...process.env };
  const tsx = path.join("node_modules", ".bin", "tsx");
  execFileSync(tsx, ["scripts/migrate.ts"], { env, stdio: "ignore" });
  execFileSync(tsx, ["--conditions=react-server", "scripts/seed.ts"], { env, stdio: "ignore" });
  const db = await import("@/db");
  await db.dbReady;
  M = {
    ...db,
    actions: await import("@/app/(app)/admin/actions"),
    changes: await import("@/lib/server/changes"),
    requests: await import("@/lib/server/requests"),
    events: await import("@/lib/server/events"),
    dayPlans: await import("@/lib/server/dayPlans"),
    views: await import("@/lib/server/views"),
    data: await import("@/lib/server/data"),
    rec: await import("@/lib/timetable/recommend"),
    eff: await import("@/lib/timetable/effective"),
    dates: await import("@/lib/timetable/dates"),
  };
  const [a] = (await db.client.execute("select id from users where role = 'admin' limit 1")).rows;
  ADMIN.id = Number(a.id);
  let d = M.dates.addDays(M.dates.todayKST(), 7);
  while (M.dates.weekdayOf(d) !== 1) d = M.dates.addDays(d, 1);
  W = [0, 1, 2, 3, 4].map((i) => M.dates.addDays(d, i));
  // 처음 데모 복무·행사는 지워서 상황마다 깨끗하게 본다
  for (const t of ["absences", "events"]) await db.client.execute(`delete from ${t}`);
}, 180_000);

afterAll(() => {
  const out = process.env.STRESS_EDGE_REPORT || path.join(dir, "edge.md");
  fs.writeFileSync(out, [`| # | 상황 | 결과 | 판정 |`, `|---|---|---|---|`, ...rows.map((r) => `| ${r.id} | ${r.case} | ${r.result.replace(/\|/g, "/")} | ${r.verdict} |`)].join("\n"));
  console.log(`\n[edge] 결과: ${out}\n`);
});

const days = (dates = W) => M.views.loadDays(dates);
async function candidates(lessonId: number, origDate: string) {
  const m = await M.data.getMaster();
  const [from, to] = [M.dates.addDays(origDate, -7), M.dates.addDays(origDate, 14)];
  const [overrides, absRows, events] = await Promise.all([M.data.loadOverrides(from, to), M.data.loadAbsences(from, to), M.events.loadEvents(from, to)]);
  return M.rec.recommend(
    { lessons: m.lessons, overrides, absences: M.data.toEngineAbsences(absRows), settings: m.engineSettings, names: m.names, events, gradeOf: (c: number) => m.classById.get(c)?.grade, substituteCounts: new Map(), activeTeacherIds: m.teachers.filter((t: any) => t.active).map((t: any) => t.id), departments: m.departments },
    { lessonId, origDate },
    { includeNextWeek: true, limit: 50 },
  ) as any[];
}
/** 그날 수업이 있는 선생님 하나와 그 수업들 */
async function busyTeacher(date: string, notIn: number[] = [], opts: { set?: boolean } = {}) {
  const d = await days([date]);
  const by = new Map<number, any[]>();
  for (const o of d.occs) if (o.teacherId != null && o.status === "normal" && !o.eventOff && (opts.set === undefined || !!o.groupName === opts.set)) by.set(o.teacherId, [...(by.get(o.teacherId) ?? []), o]);
  const [tid, list] = [...by].filter(([t]) => !notIn.includes(t)).sort((a, b) => b[1].length - a[1].length)[0];
  return { tid, list: list.sort((a: any, b: any) => a.period - b.period) };
}
const addAbs = (teacherId: number, from: string, to: string, extra: Record<string, any> = {}) => M.actions.addAbsence(form({ teacherId, type: "출장", dateFrom: from, dateTo: to, allDay: true, ...extra }));
const conflicts = async (dates = W) => {
  const d = await days(dates);
  const out: string[] = [];
  for (const [slot, list] of M.eff.indexBySlot(d.occs.filter((o: any) => !o.eventOff))) for (const e of M.eff.slotConflicts(list, d.m.names)) out.push(`${slot} ${e}`);
  return out;
};

describe("복무·일정 특이 상황", () => {
  it("A. 복무", async () => {
    const [mon, tue, wed] = W;
    // A1 하루 종일 병가: 그날 수업이 모두 결원
    const t1 = await busyTeacher(mon);
    let r = await addAbs(t1.tid, mon, mon, { type: "병가" });
    let d = await days([mon]);
    const vac1 = d.vacancies.filter((v: any) => v.teacherId === t1.tid).length;
    report("A1", "하루 종일 병가", `${r.ok ? "넣어짐" : r.error} · 그날 수업 ${t1.list.length}개 중 결원 ${vac1}개`, r.ok && vac1 === t1.list.length ? "통과" : "문제");

    // A2 조퇴 5~7교시: 그 시간만 결원
    const t2 = await busyTeacher(tue, [t1.tid]);
    r = await addAbs(t2.tid, tue, tue, { type: "조퇴", allDay: false, periodFrom: 5, periodTo: 7 });
    d = await days([tue]);
    const vac2 = d.vacancies.filter((v: any) => v.teacherId === t2.tid);
    const want2 = t2.list.filter((o: any) => o.period >= 5).length;
    report("A2", "5~7교시 조퇴", `결원 ${vac2.length}개(5교시 이후 수업 ${want2}개)`, vac2.length === want2 && vac2.every((v: any) => v.period >= 5) ? "통과" : "문제");

    // A4 같은 날 오전 연수 + 오후 조퇴(겹치지 않음), 겹치는 세 번째는 거절
    const t4 = await busyTeacher(wed, [t1.tid, t2.tid]);
    const a = await addAbs(t4.tid, wed, wed, { type: "연수", allDay: false, periodFrom: 1, periodTo: 4 });
    const b = await addAbs(t4.tid, wed, wed, { type: "조퇴", allDay: false, periodFrom: 5, periodTo: 7 });
    const c = await addAbs(t4.tid, wed, wed, { type: "외출", allDay: false, periodFrom: 3, periodTo: 5 });
    report("A4", "같은 날 오전 연수 + 오후 조퇴, 그리고 겹치는 외출", `연수 ${a.ok ? "됨" : a.error} · 조퇴 ${b.ok ? "됨" : b.error} · 겹치는 외출: ${c.ok ? "들어감" : c.error}`, a.ok && b.ok && !c.ok ? "통과" : "문제");

    // A3 여러 날 출장(월~수) 중 하루만 지우기
    const t3 = await busyTeacher(W[3], [t1.tid, t2.tid, t4.tid]);
    r = await addAbs(t3.tid, W[2], W[4]);
    const ids = (await M.client.execute({ sql: "select id, date from absences where teacher_id = ? order by date", args: [t3.tid] })).rows;
    const del = await M.actions.deleteAbsence(form({ id: Number(ids[1].id) }));
    const left = (await M.client.execute({ sql: "select date from absences where teacher_id = ? order by date", args: [t3.tid] })).rows.map((x: any) => x.date);
    report("A3", "3일 출장 중 가운데 하루만 지우기", `${ids.length}일로 나뉘어 들어감 → 하루 지운 뒤 ${left.join(", ")}`, r.ok && ids.length === 3 && del.ok && left.length === 2 ? "통과" : "문제");

    // A5 대강을 넣은 뒤 복무를 지우면
    const v = (await days([mon])).vacancies.find((x: any) => x.teacherId === t1.tid);
    const cs = (await candidates(v.lessonId, v.origDate)).filter((x) => x.kind === "substitute");
    const sub = cs[0];
    const cm = await M.changes.commitChange({ ops: sub.ops, kind: "substitute", user: ADMIN, notify: false });
    const absId = (await M.client.execute({ sql: "select id from absences where teacher_id = ? and date = ?", args: [t1.tid, mon] })).rows[0].id;
    await M.actions.deleteAbsence(form({ id: Number(absId) }));
    d = await days([mon]);
    const still = d.occs.find((o: any) => o.key === v.key);
    report(
      "A5",
      "대강을 넣은 뒤 원래 선생님 복무를 지움",
      `대강 확정 ${cm.ok ? "됨" : cm.errors}. 복무를 지워도 대강(${d.m.names.teacher(still?.teacherId)})은 그대로 남음. 원래 선생님은 그 시간 비어 있음. 앱은 따로 알리지 않음`,
      "판단 필요",
    );

    // A6 대강 맡은 선생님이 그 시간에 복무(대강의 대강)
    const subT = sub.substituteTeacherId ?? sub.ops[0].teacherId;
    r = await addAbs(subT, mon, mon, { type: "병가", allDay: false, periodFrom: still.period, periodTo: still.period });
    d = await days([mon]);
    report("A6", "대강을 맡은 선생님이 그 시간에 병가(대강의 대강)", `${r.ok ? "복무 들어감" : r.error} · 그 수업이 다시 결원으로: ${d.vacantKeys.has(v.key) ? "예" : "아니오"}`, r.ok && d.vacantKeys.has(v.key) ? "통과" : "문제");

    // A6b 복무 중인 선생님이 추천 후보로 나오지 않아야
    const v2 = (await days(W)).vacancies[0];
    const cs2 = await candidates(v2.lessonId, v2.origDate);
    const absNow = M.data.toEngineAbsences(await M.data.loadAbsences(W[0], M.dates.addDays(W[4], 7)));
    const bad = cs2.filter((x) => x.kind === "substitute" && x.ops.some((op: any) => op.teacherId != null && M.eff.absenceAt(absNow, op.teacherId, op.targetDate ?? op.date, op.targetPeriod ?? v2.period)));
    report("A6b", "대강 후보에 그 시간 복무 중인 선생님이 나오는가", `후보 ${cs2.length}개 중 복무 중인 선생님 ${bad.length}명`, bad.length ? "문제" : "통과");

    // A8 세트수업 선생님 복무: 시간 옮기기 후보가 없어야(대강·자습만)
    const so = (await days(W)).occs.find((o: any) => o.groupName && o.classIds.length > 1 && o.status === "normal" && !o.eventOff);
    if (so) {
      const cs3 = await candidates(so.lessonId, so.origDate);
      const kinds = [...new Set(cs3.map((x) => x.kind))];
      report("A8", "세트수업(여러 반이 나뉘어 듣는 이동수업) 대신하기", `후보 종류: ${kinds.join(", ") || "없음"}`, kinds.every((k) => k === "substitute" || k === "self_study") ? "통과" : "문제");
    }

    // A9 방학·주말·지난 날짜·60일 넘게
    const m = await M.data.getMaster();
    const vac = M.dates.nextSchoolDay(M.dates.addDays(m.settings.termEnd, 1));
    const rv = await addAbs(t1.tid, vac, vac);
    // 학기 밖이라고 저절로 '방학'이 되지 않는다: 행사가 없고 수업이 그대로 보여 결원이 생긴다
    const vacEvents = await M.events.loadEvents(vac, vac);
    const vacDay = await days([vac]);
    const vacLessons = vacDay.occs.filter((o: any) => o.teacherId === t1.tid && !o.eventOff).length;
    const vacGaps = vacDay.vacancies.filter((v: any) => v.teacherId === t1.tid).length;
    report("A9a", `학기 끝 다음 수업일(${vac})에 복무`, `${rv.ok ? "넣어짐" : rv.error} · 저절로 생긴 행사 ${vacEvents.length}개 · 그날 수업 ${vacLessons}개 중 결원 ${vacGaps}칸`, rv.ok && vacEvents.length === 0 && vacLessons > 0 && vacGaps === vacLessons ? "통과" : "문제");
    let sat = W[4];
    while (M.dates.weekdayOf(sat) !== 6) sat = M.dates.addDays(sat, 1);
    const rs = await addAbs(t1.tid, sat, M.dates.addDays(sat, 1));
    report("A9b", "토·일만 고른 복무", rs.ok ? "넣어짐" : rs.error, rs.ok ? "문제" : "통과");
    const past = M.dates.addDays(M.dates.todayKST(), -3);
    const rp = await addAbs(t2.tid, past, past);
    report("A9c", "지난 날짜 복무(기록 정정)", rp.ok ? "넣어짐(관리자는 지난 기록도 적을 수 있음)" : rp.error, "통과");
    const rl = await addAbs(t2.tid, W[0], M.dates.addDays(W[0], 100));
    report("A9d", "100일 넘는 복무", rl.ok ? "넣어짐" : rl.error, rl.ok ? "문제" : "통과");

    // A10 교과가 빈 선생님 대강
    const noDept = m.teachers.find((t: any) => t.active && !t.department);
    report("A10", "교과가 빈 선생님", noDept ? `데모에 ${m.teachers.filter((t: any) => t.active && !t.department).length}명 있음. 이분 수업은 같은 교과 대강 후보가 없어 자습만(오늘 화면에 안내 있음)` : "데모에 없음", "통과");
    expect(await conflicts()).toEqual([]);
  }, 300_000);

  it("B. 행사", async () => {
    const day = W[1];
    // B1 시험(전체, 1~3교시, 수업 없음): 그 시간 수업은 '행사', 결원 아님
    const t = await busyTeacher(day);
    await addAbs(t.tid, day, day, { type: "연수" });
    let r = await M.events.saveEvent(ADMIN, { name: "중간고사", dateFrom: day, dateTo: day, periods: [1, 2, 3], scope: "all", grades: [], classIds: [], cancelsLessons: true, locksSwaps: true, note: null });
    let d = await days([day]);
    const off = d.occs.filter((o: any) => o.period <= 3 && o.eventOff).length;
    const all = d.occs.filter((o: any) => o.period <= 3).length;
    const vacIn = d.vacancies.filter((v: any) => v.teacherId === t.tid && v.period <= 3).length;
    report("B1", "시험(전교 1~3교시, 수업 없음) + 그날 연수 선생님", `${r.ok ? "넣어짐" : r.error} · 1~3교시 수업 ${all}개 중 행사로 빠짐 ${off}개 · 연수 선생님 1~3교시 결원 ${vacIn}개(0이어야)`, r.ok && off === all && vacIn === 0 ? "통과" : "문제");

    // B1b 교체 불가 행사 시간으로 옮기기: 경고(막지 않음)
    const o4 = d.occs.find((o: any) => o.period >= 4 && o.status === "normal" && !o.groupName);
    const moveIn = (await candidates(o4.lessonId, o4.origDate)).find((c) => c.ops.some((op: any) => (op.targetDate ?? op.date) === day && (op.targetPeriod ?? 99) <= 3));
    report("B1b", "수업 없는 시험 시간으로 수업 옮기기 추천", moveIn ? `추천에 나옴: ${JSON.stringify(moveIn.ops)}` : "추천에 나오지 않음", moveIn ? "문제" : "통과");

    // B2 한 학년 수련회 3일: 다른 학년은 그대로
    const from = W[2];
    r = await M.events.saveEvent(ADMIN, { name: "수련회", dateFrom: from, dateTo: W[4], periods: [], scope: "grade", grades: [2], classIds: [], cancelsLessons: true, note: null });
    d = await days([from, W[3], W[4]]);
    const g = (o: any) => o.classIds.map((c: number) => d.m.classById.get(c)?.grade);
    const g2On = d.occs.filter((o: any) => g(o).every((x: number) => x === 2) && !o.eventOff).length;
    const othersOff = d.occs.filter((o: any) => g(o).every((x: number) => x !== 2) && o.eventOff).length;
    report("B2", "2학년만 3일 수련회", `${r.ok ? "넣어짐" : r.error} · 2학년 수업 중 남은 것 ${g2On}개 · 다른 학년 중 빠진 것 ${othersOff}개`, r.ok && g2On === 0 && othersOff === 0 ? "통과" : "문제");

    // B5 이미 교체가 확정된 날에 '수업 없음' 행사를 넣으면
    const day5 = W[0];
    const dd = await days([day5]);
    let sw: any = null;
    for (const o of dd.occs.filter((x: any) => x.status === "normal" && !x.groupName && !x.eventOff && !x.moved && !x.substituted).slice(0, 40)) {
      sw = (await candidates(o.lessonId, o.origDate)).find((c) => c.kind === "swap" && c.ops.every((op: any) => op.date === day5 && (op.targetDate ?? op.date) === day5));
      if (sw) break;
    }
    let msg = "맞교환 후보 없음";
    if (sw) {
      const cm = await M.changes.commitChange({ ops: sw.ops, kind: "swap", user: ADMIN, notify: false });
      const targetP = sw.ops[0].targetPeriod;
      const pv = await M.events.previewEvent({ name: "체육대회", dateFrom: day5, dateTo: day5, periods: [targetP], scope: "all", grades: [], classIds: [], cancelsLessons: true, locksSwaps: false, note: null, skips: [] }, ADMIN);
      r = await M.events.saveEvent(ADMIN, { name: "체육대회", dateFrom: day5, dateTo: day5, periods: [targetP], scope: "all", grades: [], classIds: [], cancelsLessons: true, note: null });
      const after = await days([day5]);
      const moved = after.occs.find((x: any) => x.key === sw.ops[0].lessonId + "@" + sw.ops[0].date);
      msg = `교체 확정 ${cm.ok ? "됨" : cm.errors} → 옮겨 온 ${targetP}교시에 행사 ${r.ok ? "넣어짐" : r.error}. 옮겨 온 수업: ${moved?.eventOff ? "행사로 빠짐(교체는 기록에 남음)" : "그대로"}. 미리보기 안내: ${JSON.stringify(pv).slice(0, 160)}`;
    }
    report("B5", "교체를 확정해 둔 시간에 '수업 없음' 행사", msg, "판단 필요");

    // B7 행사 취소하면 수업이 돌아온다
    const ev = (await M.client.execute("select id from events where name = '중간고사'")).rows[0];
    await M.events.cancelEvent(ADMIN, Number(ev.id));
    d = await days([day]);
    report("B7", "시험 취소", `1~3교시 행사로 빠진 수업 ${d.occs.filter((o: any) => o.period <= 3 && o.eventOff).length}개(0이어야) · 연수 선생님 결원 다시 ${d.vacancies.filter((v: any) => v.teacherId === t.tid && v.period <= 3).length}개`, d.occs.filter((o: any) => o.period <= 3 && o.eventOff).length === 0 ? "통과" : "문제");

    // B9 같은 시간 행사 두 개
    r = await M.events.saveEvent(ADMIN, { name: "모의고사", dateFrom: day, dateTo: day, periods: [5], scope: "grade", grades: [3], classIds: [], cancelsLessons: true, note: null });
    const r2 = await M.events.saveEvent(ADMIN, { name: "진로 특강", dateFrom: day, dateTo: day, periods: [5], scope: "all", grades: [], classIds: [], cancelsLessons: false, note: null });
    report("B9", "같은 시간에 행사 두 개(학년 시험 + 전교 특강)", `${r.ok ? "시험 됨" : r.error} · ${r2.ok ? "특강 됨" : r2.error}`, r.ok && r2.ok ? "통과" : "판단 필요");

    // B10 학기 끝을 넘는 행사
    const m = await M.data.getMaster();
    const rEnd = await M.events.saveEvent(ADMIN, { name: "방학 캠프", dateFrom: m.settings.termEnd, dateTo: M.dates.addDays(m.settings.termEnd, 5), periods: [], scope: "all", grades: [], classIds: [], cancelsLessons: true, note: null });
    report("B10", "학기 끝을 넘는 행사", rEnd.ok ? "넣어짐" : rEnd.error, "통과");
    expect(await conflicts()).toEqual([]);
  }, 300_000);

  it("C. 요일 바꾸기 · 교체와 복무 함께", async () => {
    // C1 요일 바꾸기 날에 복무: 바뀐 요일 수업으로 결원 계산
    const date = W[3];
    const t = await busyTeacher(date);
    const mondayLessons = (await M.data.getMaster()).lessons.filter((l: any) => l.weekday === 1 && l.teacherId === t.tid).length;
    const rp = await M.dayPlans.addDayPlan(ADMIN, date, 1, false);
    await addAbs(t.tid, date, date, { type: "출장" });
    const d = await days([date]);
    const vac = d.vacancies.filter((v: any) => v.teacherId === t.tid).length;
    const ok = d.occs.every((o: any) => (d.m.lessons.find((l: any) => l.id === o.lessonId)?.weekday ?? 1) === 1 || o.moved);
    report("C1", "목요일을 월요일 시간표로 + 그날 출장", `${rp.ok ? "요일 바꿈" : rp.error} · 결원 ${vac}개(그 선생님 월요일 수업 ${mondayLessons}개, 행사 제외) · 그날 수업이 모두 월요일 것: ${ok ? "예" : "아니오"}`, rp.ok && ok ? "통과" : "문제");

    // C2 교체가 있는 날에는 요일 바꾸기를 막는다
    const day2 = W[0];
    const had = (await M.client.execute({ sql: "select count(*) n from lesson_overrides where active and (date = ? or target_date = ?)", args: [day2, day2] })).rows[0];
    const r2 = await M.dayPlans.addDayPlan(ADMIN, day2, 3, false);
    report("C2", "교체가 확정된 날 요일 바꾸기", `그날 교체 ${had.n}건 · ${r2.ok ? "바뀜" : r2.error}`, Number(had.n) > 0 ? (r2.ok ? "문제" : "통과") : "판단 필요");

    // C3 복무와 함께 확정 → 교체 취소하면 그 복무도 지워진다
    const day3 = W[2];
    const t3 = await busyTeacher(day3, [t.tid, ...(await M.client.execute({ sql: "select distinct teacher_id from absences where date = ?", args: [day3] })).rows.map((x: any) => Number(x.teacher_id))]);
    const o = t3.list.find((x: any) => !x.groupName) ?? t3.list[0];
    const c = (await candidates(o.lessonId, o.origDate)).find((x) => x.kind === "substitute" || x.kind === "self_study");
    const n0 = (await M.client.execute({ sql: "select count(*) n from absences where teacher_id = ? and date = ?", args: [t3.tid, day3] })).rows[0].n;
    const cm = await M.changes.commitChange({ ops: c.ops, kind: c.kind, user: ADMIN, notify: false, absence: { type: "병가", teacherId: t3.tid, reason: null } });
    const n1 = (await M.client.execute({ sql: "select count(*) n from absences where teacher_id = ? and date = ?", args: [t3.tid, day3] })).rows[0].n;
    const cb = cm.ok ? await M.changes.cancelBundle(cm.bundleId, ADMIN, false) : { ok: false };
    const n2 = (await M.client.execute({ sql: "select count(*) n from absences where teacher_id = ? and date = ?", args: [t3.tid, day3] })).rows[0].n;
    report("C3", "병가 전화 → 대강과 복무를 함께 확정 → 그 교체 취소", `확정 ${cm.ok ? "됨" : cm.errors} · 복무 ${n0}건 → ${n1}건 → 취소 ${cb.ok ? "됨" : "안 됨"} → ${n2}건`, cm.ok && Number(n1) > Number(n0) && cb.ok && Number(n2) === Number(n0) ? "통과" : "문제");

    // C4 신청 후 그 수업에 복무가 들어오고 승인
    const u = (await M.client.execute("select id, login_id, name, teacher_id from users where role='teacher' and teacher_id is not null limit 5")).rows.map((x: any) => ({ id: Number(x.id), loginId: x.login_id, name: x.name, role: "teacher", teacherId: Number(x.teacher_id), canManageEvents: false, mustChangePassword: false, expiresAt: 0 }));
    let done = "신청할 수업 없음";
    for (const tu of u) {
      const dd = await days([W[4]]);
      const own = dd.occs.find((x: any) => x.teacherId === tu.teacherId && x.status === "normal" && !x.eventOff && !x.groupName);
      if (!own) continue;
      const sw = (await candidates(own.lessonId, own.origDate)).find((x) => x.kind === "swap");
      if (!sw) continue;
      const rq = await M.requests.createRequest({ user: tu, lessonId: own.lessonId, date: own.origDate, ops: sw.ops, kind: "swap", absenceType: null });
      if (!rq.ok) continue;
      const other = sw.ops.find((op: any) => op.lessonId !== own.lessonId);
      const otherT = dd.m.lessons.find((l: any) => l.id === other.lessonId).teacherId;
      await addAbs(otherT, W[4], W[4], { type: "병가" });
      const id = (await M.client.execute("select id from change_requests where status = 'pending' order by id desc limit 1")).rows[0].id;
      const ap = await M.requests.approveRequest(Number(id), ADMIN, null);
      const after = await days([W[4]]);
      const stillVac = after.vacancies.filter((v: any) => v.teacherId === otherT).length;
      done = `맞교환 신청 뒤 상대 선생님이 그날 병가 → 승인 ${ap.ok ? "됨" : ap.errors?.join(" ")} · 상대 선생님 그날 결원 ${stillVac}개(교체된 수업 포함)`;
      break;
    }
    report("C4", "맞교환 신청 뒤 상대 선생님이 그날 병가, 그래도 승인", done, done.includes("승인할 수 없습니다") ? "통과" : "판단 필요");
    expect(await conflicts()).toEqual([]);
  }, 300_000);

  it("D. 인사", async () => {
    // D1 재직 해제한 선생님에게 복무
    const m = await M.data.getMaster();
    const t = m.teachers.find((x: any) => x.active && m.lessons.some((l: any) => l.teacherId === x.id));
    await M.client.execute({ sql: "update teachers set active = 0 where id = ?", args: [t.id] });
    const r = await addAbs(t.id, W[1], W[1]);
    report("D1", "재직 해제한 선생님에게 복무 넣기", r.ok ? "넣어짐" : r.error, r.ok ? "문제" : "통과");
    // D2 재직 해제 선생님은 대강 후보에 안 나와야
    const v = (await days()).vacancies.find((x: any) => x.teacherId !== t.id);
    const cs = v ? await candidates(v.lessonId, v.origDate) : [];
    const bad = cs.filter((c) => c.ops.some((op: any) => op.teacherId === t.id));
    report("D2", "재직 해제한 선생님이 대강 후보에 나오는가", `후보 ${cs.length}개 중 ${bad.length}개`, bad.length ? "문제" : "통과");
    await M.client.execute({ sql: "update teachers set active = 1 where id = ?", args: [t.id] });
  }, 300_000);

  it("E. 동시에", async () => {
    // E1 관리자 두 명이 같은 결원에 동시에 대강 확정
    const t = await busyTeacher(W[4]);
    await addAbs(t.tid, W[4], W[4], { type: "병가" }).catch(() => null);
    const v = (await days([W[4]])).vacancies[0];
    const cs = (await candidates(v.lessonId, v.origDate)).filter((c) => c.kind === "substitute");
    const [a, b] = await Promise.all([M.changes.commitChange({ ops: cs[0].ops, kind: "substitute", user: ADMIN, notify: false }), M.changes.commitChange({ ops: cs[1 % cs.length].ops, kind: "substitute", user: ADMIN, notify: false })]);
    const live = (await M.client.execute({ sql: "select count(*) n from lesson_overrides where active and lesson_id = ? and date = ?", args: [v.lessonId, v.origDate] })).rows[0].n;
    report("E1", "같은 결원에 대강 두 개를 동시에 확정", `첫째 ${a.ok ? "됨" : a.errors?.join(" ")} · 둘째 ${b.ok ? "됨" : b.errors?.join(" ")} · 살아 있는 변경 ${live}개${a.ok && b.ok ? "(나중 것이 앞의 것을 '다시 바꿈'으로 덮음, 기록에는 둘 다 남음)" : ""}`, Number(live) === 1 ? (a.ok && b.ok ? "판단 필요" : "통과") : "문제");

    // E2 선생님 두 명이 같은 빈칸으로 동시에 신청
    const us = (await M.client.execute("select id, login_id, name, teacher_id from users where role='teacher' and teacher_id is not null")).rows.map((x: any) => ({ id: Number(x.id), loginId: x.login_id, name: x.name, role: "teacher", teacherId: Number(x.teacher_id), canManageEvents: false, mustChangePassword: false, expiresAt: 0 }));
    const res = await Promise.all(
      us.slice(0, 12).map(async (u: any) => {
        const dd = await days([W[3]]);
        const own = dd.occs.find((x: any) => x.teacherId === u.teacherId && x.status === "normal" && !x.eventOff && !x.groupName);
        if (!own) return null;
        const c = (await candidates(own.lessonId, own.origDate)).find((x) => x.kind === "swap");
        return c ? M.requests.createRequest({ user: u, lessonId: own.lessonId, date: own.origDate, ops: c.ops, kind: "swap", absenceType: null }) : null;
      }),
    );
    const open = (await M.client.execute("select ops from change_requests where status in ('pending','approved')")).rows;
    const seen = new Set<string>();
    let dup = 0;
    for (const q of open)
      for (const op of JSON.parse(String(q.ops))) {
        if (seen.has(`${op.lessonId}@${op.date}`)) dup++;
        else seen.add(`${op.lessonId}@${op.date}`);
      }
    report("E2", "선생님 12명이 동시에 교체 신청", `신청 ${res.filter((x) => x?.ok).length}건 들어감 · ${res.filter((x) => x && !x.ok).length}건 거절 · 같은 수업을 잡은 신청 ${dup}건`, dup ? "문제" : "통과");
    expect(await conflicts()).toEqual([]);
  }, 300_000);
});
