/**
 * 복무·일정 안정성 시험(무작위 반복).
 * 데모 학교(교사 43명·18학급·세트수업·코티칭)를 만들고, 한 판마다 무작위로
 * 복무 넣기·고치기·지우기, 대강·자습·교체 확정, 복무와 함께 확정, 교사 신청·승인·돌려보내기,
 * 행사(수업 없음·함께·교체 불가·학년·학급) 넣기·취소·한 칸 빼기, 요일 바꾸기, 교체 취소, 교체 불가 시간을
 * 섞어 실행하고, 매 동작 뒤에 시간표가 깨지지 않았는지 검사한다.
 *
 * 판 수: STRESS_ROUNDS(기본 3판, 평소 테스트에서는 짧게). 100판: STRESS_ROUNDS=100 npx vitest run tests/dutySchedule.stress.test.ts
 * 판마다 같은 씨앗(판 번호)을 쓰므로 실패한 판은 다시 그대로 재현된다. 판은 앞 판의 결과 위에 이어서 쌓인다(학교에서 계속 쓰는 것처럼).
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

const ROUNDS = Number(process.env.STRESS_ROUNDS || 3);
const OPS_PER_ROUND = Number(process.env.STRESS_OPS || 40);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-stress-"));
process.env.DB_FILE = path.join(dir, "t.db");

const ADMIN = { id: 1, loginId: "admin", name: "관리자", role: "admin" as const, teacherId: null, canManageEvents: true, mustChangePassword: false, expiresAt: 0 };
type User = typeof ADMIN | { id: number; loginId: string; name: string; role: "teacher"; teacherId: number; canManageEvents: boolean; mustChangePassword: boolean; expiresAt: number };

/* eslint-disable @typescript-eslint/no-explicit-any */
let M: any; // 불러온 모듈들

/** 씨앗이 같으면 같은 순서로 나오는 난수 */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (xs: readonly any[]): any => xs[Math.floor(next() * xs.length)];
  const chance = (p: number) => next() < p;
  return { next, int, pick, chance };
}
type R = ReturnType<typeof rng>;

const form = (o: Record<string, string | number | boolean | undefined>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== false) f.set(k, v === true ? "1" : String(v));
  return f;
};

/** 시험 기간: 기준일(다음 월요일)부터 3주의 수업일 */
const DATES: string[] = [];
let TODAY = "";
let teacherUsers: User[] = [];

/** 결과 모음 */
const tally = new Map<string, { ok: number; refused: number }>();
const refusals = new Map<string, number>();
const problems: { round: number; step: number; op: string; detail: string }[] = [];
const notes = new Map<string, number>();
const note = (k: string) => notes.set(k, (notes.get(k) ?? 0) + 1);
const count = (op: string, ok: boolean, why?: string) => {
  const t = tally.get(op) ?? { ok: 0, refused: 0 };
  if (ok) t.ok++;
  else {
    t.refused++;
    const k = `${op}: ${(why ?? "").replace(/\d+/g, "#").slice(0, 90)}`;
    refusals.set(k, (refusals.get(k) ?? 0) + 1);
  }
  tally.set(op, t);
};

beforeAll(async () => {
  // 데모 학교를 새 DB 에 만든다(npm run db:migrate · db:seed 와 같음)
  const env = { ...process.env, DB_FILE: process.env.DB_FILE };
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
    board: await import("@/lib/timetable/board"),
    eff: await import("@/lib/timetable/effective"),
    dates: await import("@/lib/timetable/dates"),
    blocks: await import("@/lib/server/teacherBlocks"),
  };
  TODAY = M.dates.todayKST();
  // 다음 월요일부터 3주(오늘이 언제든 '지난 날짜' 규칙에 걸리지 않게)
  let d = M.dates.addDays(TODAY, 1);
  while (M.dates.weekdayOf(d) !== 1) d = M.dates.addDays(d, 1);
  for (let i = 0; i < 21; i++) {
    const x = M.dates.addDays(d, i);
    if (M.dates.weekdayOf(x) <= 5) DATES.push(x);
  }
  const rows = (await db.client.execute("select id, login_id, name, teacher_id from users where role = 'teacher' and teacher_id is not null")).rows;
  teacherUsers = rows.map((r) => ({ id: Number(r.id), loginId: String(r.login_id), name: String(r.name), role: "teacher" as const, teacherId: Number(r.teacher_id), canManageEvents: false, mustChangePassword: false, expiresAt: 0 }));
  const [a] = (await db.client.execute("select id from users where role = 'admin' limit 1")).rows;
  ADMIN.id = Number(a.id);
}, 180_000);

afterAll(() => {
  const lines: string[] = [];
  lines.push(`# 복무·일정 안정성 시험 결과`, ``, `- 판 수: ${ROUNDS}판 × 동작 ${OPS_PER_ROUND}개(판마다 다른 무작위, 앞 판 결과 위에 이어서)`, `- 시험 기간: ${DATES[0]} ~ ${DATES.at(-1)} (수업일 ${DATES.length}일)`, ``);
  lines.push(`## 동작별 결과(성공 / 앱이 거절)`, ``, `| 동작 | 성공 | 거절 |`, `|---|---:|---:|`);
  for (const [k, v] of [...tally].sort()) lines.push(`| ${k} | ${v.ok} | ${v.refused} |`);
  lines.push(``, `## 앱이 거절한 까닭(많은 순)`, ``);
  for (const [k, n] of [...refusals].sort((a, b) => b[1] - a[1]).slice(0, 40)) lines.push(`- ${n}회 · ${k}`);
  lines.push(``, `## 관찰(문제는 아니지만 판단이 필요할 수 있는 것)`, ``);
  for (const [k, n] of [...notes].sort((a, b) => b[1] - a[1])) lines.push(`- ${n}회 · ${k}`);
  lines.push(``, `## 문제(${problems.length}건)`, ``);
  const byKind = new Map<string, typeof problems>();
  for (const p of problems) byKind.set(p.detail.split(":")[0], [...(byKind.get(p.detail.split(":")[0]) ?? []), p]);
  for (const [k, ps] of byKind) lines.push(`- ${ps.length}건 · ${k} (처음: ${ps[0].round}판 ${ps[0].step}번째 ${ps[0].op} → ${ps[0].detail.slice(0, 300)})`);
  const out = process.env.STRESS_REPORT || path.join(dir, "report.md");
  fs.writeFileSync(out, lines.join("\n"));
  console.log(`\n[stress] 결과: ${out}\n`);
});

/* ───────── 동작 ───────── */

const teacherIds = async (): Promise<number[]> => (await M.data.getMaster()).teachers.filter((t: any) => t.active).map((t: any) => t.id);

async function opAddAbsence(r: R) {
  const ts = await teacherIds();
  const from = r.pick(DATES);
  const days = r.pick([0, 0, 0, 1, 2, 4]);
  const allDay = r.chance(0.5);
  const pf = r.int(1, 7);
  const odd = r.chance(0.08); // 일부러 틀린 값: 주말만·거꾸로·교시 거꾸로
  const res = await M.actions.addAbsence(
    form({
      teacherId: r.pick(ts),
      type: r.pick(["출장", "연가", "병가", "공가", "특별휴가", "조퇴", "외출", "연수", "기타"]),
      dateFrom: odd && r.chance(0.5) ? M.dates.addDays(from, 2) : from,
      dateTo: odd ? from : M.dates.addDays(from, days),
      allDay,
      periodFrom: odd ? 6 : pf,
      periodTo: odd ? 2 : r.int(pf, 7),
      reason: r.chance(0.3) ? "시험용 사유" : undefined,
    }),
  );
  count("복무 넣기", res.ok, res.error);
}

async function anyAbsence(r: R) {
  const rows = (await M.client.execute({ sql: `select id, batch_id from absences where date between ? and ?`, args: [DATES[0], DATES.at(-1)!] })).rows;
  return rows.length ? r.pick(rows) : null;
}

async function opUpdateAbsence(r: R) {
  const a = await anyAbsence(r);
  if (!a) return;
  const pf = r.int(1, 7);
  const res = await M.actions.updateAbsence(
    form({ id: Number(a.id), type: r.pick(["출장", "병가", "연수", "조퇴"]), allDay: r.chance(0.3), periodFrom: pf, periodTo: r.int(pf, 7), date: r.chance(0.4) ? r.pick(DATES) : undefined, all: r.chance(0.3) }),
  );
  count("복무 고치기", res.ok, res.error);
}

async function opDeleteAbsence(r: R) {
  const a = await anyAbsence(r);
  if (!a) return;
  const res = await M.actions.deleteAbsence(form({ id: Number(a.id) }));
  count("복무 지우기", res.ok, res.error);
}

/** 추천(교체 화면이 쓰는 것과 같은 계산)으로 후보를 만든다 */
async function candidates(target: { lessonId: number; origDate: string }) {
  const m = await M.data.getMaster();
  const from = M.dates.addDays(target.origDate, -7);
  const to = M.dates.addDays(target.origDate, 14);
  const [overrides, absRows, events] = await Promise.all([M.data.loadOverrides(from, to), M.data.loadAbsences(from, to), M.events.loadEvents(from, to)]);
  const ctx = {
    lessons: m.lessons,
    overrides,
    absences: M.data.toEngineAbsences(absRows),
    settings: m.engineSettings,
    names: m.names,
    events,
    gradeOf: (c: number) => m.classById.get(c)?.grade,
    substituteCounts: new Map(),
    activeTeacherIds: m.teachers.filter((t: any) => t.active).map((t: any) => t.id),
    departments: m.departments,
  };
  return M.rec.recommend(ctx, target, { includeNextWeek: true, limit: 30 }) as any[];
}

/**
 * 화면과 같은 길: 대강 넣기 창(수업 편집)에서 그 시간 빈 선생님(재직 중, 수업·복무 없음)을 골라 대강·자습을 넣는다.
 * SwapBoard 의 coverChange·freeTeachers 와 같은 함수를 쓴다(이미 옮겨진 수업은 옮긴 시간을 그대로 둔다).
 */
function boardCovers(d: any, o: any): { kind: "substitute" | "self_study"; tid: number | null; ops: any[] }[] {
  const active = d.m.teachers.filter((t: any) => t.active).map((t: any) => t.id);
  const free: number[] = M.board.freeTeachers(d.occs, { absences: d.absences } as any, active, o.date, o.period);
  const out: { kind: "substitute" | "self_study"; tid: number | null; ops: any[] }[] = [];
  for (const tid of free) out.push({ kind: "substitute", tid, ops: [M.board.coverChange(o, {}, "substitute", tid).op] });
  out.push({ kind: "self_study", tid: free[0] ?? null, ops: [M.board.coverChange(o, {}, "self_study", free[0] ?? null).op] });
  return out;
}

/** 대강이 필요한 수업 하나에 대강·자습을 넣는다(관리자 확정, 화면의 '대강 넣기'와 같은 길) */
async function opCoverVacancy(r: R) {
  const d = await M.views.loadDays(DATES);
  if (!d.vacancies.length) return;
  const v = r.pick(d.vacancies) as any;
  const changed = !!v.overrideId;
  const cs = boardCovers(d, v);
  // 빈 선생님이 있으면 대강을 더 자주 고른다
  const c = cs.length > 1 && r.chance(0.8) ? r.pick(cs.slice(0, -1)) : cs.at(-1)!;
  if (cs.length === 1) note(`그 시간 빈 선생님이 없어 자습(감독 없음)만 가능${changed ? " · 이미 바뀐 수업" : ""}`);
  const res = await M.changes.commitChange({ ops: c.ops, kind: c.kind, user: ADMIN, notify: false });
  count(`대강 넣기(${c.kind === "substitute" ? "대강" : "자습"}${changed ? " · 이미 바뀐 수업" : ""})`, res.ok, res.ok ? undefined : res.errors?.join(" "));
  if (!res.ok) {
    problems.push({ round: cur.round, step: cur.step, op: "대강 넣기", detail: `${changed ? "이미 바뀐 수업 " : ""}${v.date} ${v.period}교시 → ${c.kind} ${JSON.stringify(c.ops)} → ${res.errors.join(" ")}` });
    return;
  }
  // 넣은 뒤: 같은 시간에 그대로 있고(옮긴 시간 유지), 고른 선생님이 맡고, 더는 결원이 아니어야 한다
  const after = await M.views.loadDays(DATES);
  const now = after.occs.find((o: any) => o.key === v.key);
  const bad: string[] = [];
  if (!now) bad.push("수업이 사라짐");
  else {
    if (now.date !== v.date || now.period !== v.period) bad.push(`시간이 바뀜(${v.date} ${v.period} → ${now.date} ${now.period})`);
    if (c.kind === "substitute" && now.teacherId !== c.tid) bad.push(`맡은 선생님이 다름(${now.teacherId}, 고른 ${c.tid})`);
    if (c.kind === "self_study" && now.status !== "self_study") bad.push("자습으로 안 바뀜");
    if (after.vacantKeys.has(v.key)) bad.push("아직 결원");
  }
  if (bad.length) problems.push({ round: cur.round, step: cur.step, op: "대강 넣기 뒤", detail: `${changed ? "이미 바뀐 수업 " : ""}${v.key}: ${bad.join(", ")}` });
}

/** 병가 전화를 받고 바로 대강을 넣는 경우: 수업 하나를 골라 복무와 함께 확정 */
async function opCommitWithAbsence(r: R) {
  const d = await M.views.loadDays(DATES);
  const live = d.occs.filter((o: any) => o.status === "normal" && o.teacherId != null && !o.eventOff && !d.vacantKeys.has(o.key));
  if (!live.length) return;
  const o = r.pick(live) as any;
  const cs = (await candidates({ lessonId: o.lessonId, origDate: o.origDate })).filter((c) => c.kind === "substitute" || c.kind === "self_study" || c.kind === "swap");
  if (!cs.length) return;
  const c = r.pick(cs);
  const res = await M.changes.commitChange({ ops: c.ops, kind: c.kind, user: ADMIN, notify: false, absence: { type: r.pick(["병가", "조퇴", "출장"]), teacherId: o.teacherId, reason: null } });
  count("복무와 함께 확정", res.ok, res.ok ? undefined : res.errors?.join(" "));
}

async function opTeacherRequest(r: R) {
  const u = r.pick(teacherUsers) as Extract<User, { role: "teacher" }>;
  const d = await M.views.loadDays(DATES);
  const mine = d.occs.filter((o: any) => o.teacherId === u.teacherId && o.status === "normal" && !o.eventOff);
  if (!mine.length) return;
  const o = r.pick(mine) as any;
  const cs = (await candidates({ lessonId: o.lessonId, origDate: o.origDate })).filter((c) => c.kind !== "self_study");
  if (!cs.length) return;
  const c = r.pick(cs);
  const res = await M.requests.createRequest({ user: u, lessonId: o.lessonId, date: o.origDate, ops: c.ops, kind: c.kind, absenceType: r.chance(0.3) ? "출장" : null });
  count(`교사 신청(${c.kind})`, res.ok, res.ok ? undefined : res.errors?.join(" "));
}

async function opDecideRequest(r: R) {
  const rows = (await M.client.execute("select id from change_requests where status = 'pending'")).rows;
  if (!rows.length) return;
  const id = Number(r.pick(rows).id);
  const how = r.pick(["approve", "approve", "reject"]);
  const res = how === "approve" ? await M.requests.approveRequest(id, ADMIN, null) : await M.requests.rejectRequest(id, ADMIN, "시험");
  count(how === "approve" ? "신청 승인" : "신청 돌려보내기", res.ok, res.ok ? undefined : res.errors?.join(" "));
}

async function opCancelBundle(r: R) {
  const rows = (await M.client.execute("select id from change_bundles where status = 'confirmed' and kind != 'dayplan' order by id desc limit 30")).rows;
  if (!rows.length) return;
  const res = await M.changes.cancelBundle(Number(r.pick(rows).id), ADMIN, false);
  count("교체 취소", res.ok, res.errors?.join(" "));
}

async function opEvent(r: R) {
  const m = await M.data.getMaster();
  const from = r.pick(DATES);
  const scope = r.pick(["all", "grade", "grade", "class", "class"]);
  const periods = r.chance(0.4) ? [] : [...new Set([r.int(1, 7), r.int(1, 7), r.int(1, 7)])];
  const res = await M.events.saveEvent(ADMIN, {
    name: r.pick(["중간고사", "체육대회", "수련회", "현장학습", "모의고사", "졸업식"]),
    dateFrom: from,
    dateTo: M.dates.addDays(from, r.pick([0, 0, 1, 2, 3])),
    periods,
    scope,
    grades: scope === "grade" ? [r.int(1, 3)] : [],
    classIds: scope === "class" ? [(r.pick(m.classes) as any).id] : [],
    cancelsLessons: r.chance(0.6),
    locksSwaps: r.chance(0.3),
    note: null,
  });
  count("행사 넣기", res.ok, res.ok ? undefined : res.error ?? res.errors?.join(" "));
}

async function opEventCancelOrSkip(r: R) {
  const rows = (await M.client.execute("select id, date_from, date_to, periods from events where cancelled_at is null")).rows;
  if (!rows.length) return;
  const e = r.pick(rows) as any;
  if (r.chance(0.5)) {
    const res = await M.events.cancelEvent(ADMIN, Number(e.id));
    count("행사 취소", res.ok, res.error);
  } else {
    const ps = JSON.parse(String(e.periods));
    const res = await M.events.skipEventSlot(ADMIN, Number(e.id), String(e.date_from), ps.length ? r.pick(ps) : r.int(1, 7));
    count("행사 한 칸 빼기", res.ok, res.error);
  }
}

async function opDayPlan(r: R) {
  const date = r.pick(DATES);
  if (r.chance(0.5)) {
    const res = await M.dayPlans.addDayPlan(ADMIN, date, r.int(1, 5), false);
    count("요일 바꾸기", res.ok, res.error);
  } else {
    const res = await M.dayPlans.removeDayPlan(ADMIN, date, false);
    count("요일 바꾸기 지우기", res.ok, res.error);
  }
}

async function opBlocks(r: R) {
  const ts = await teacherIds();
  const t = r.pick(ts);
  const slots = Array.from({ length: r.int(0, 3) }, () => ({ weekday: r.int(1, 5), period: r.int(1, 7) }));
  const res = await M.actions.saveTeacherBlocks(form({ teacherId: t, slots: slots.map((s) => `${"월화수목금"[s.weekday - 1]}${s.period}`).join(", "), label: "겸임" }));
  count("교체 불가 시간", res.ok, res.error);
}

const OPS: [string, (r: R) => Promise<void>, number][] = [
  ["복무 넣기", opAddAbsence, 14],
  ["복무 고치기", opUpdateAbsence, 4],
  ["복무 지우기", opDeleteAbsence, 4],
  ["대강 처리", opCoverVacancy, 14],
  ["복무와 함께 확정", opCommitWithAbsence, 5],
  ["교사 신청", opTeacherRequest, 8],
  ["신청 처리", opDecideRequest, 7],
  ["교체 취소", opCancelBundle, 4],
  ["행사 넣기", opEvent, 6],
  ["행사 취소·한 칸 빼기", opEventCancelOrSkip, 3],
  ["요일 바꾸기", opDayPlan, 3],
  ["교체 불가 시간", opBlocks, 2],
];
const WEIGHT = OPS.reduce((s, o) => s + o[2], 0);
const pickOp = (r: R) => {
  let x = r.next() * WEIGHT;
  for (const o of OPS) if ((x -= o[2]) < 0) return o;
  return OPS[0];
};

/* ───────── 검사 ───────── */

async function checkInvariants(): Promise<string[]> {
  const errs: string[] = [];
  const d = await M.views.loadDays(DATES);
  const m = d.m;
  // 1) 한 시간에 같은 선생님 두 수업, 같은 학급 두 수업(세트·코티칭 묶음 제외), 특별실 겹침
  const bySlot = M.eff.indexBySlot(d.occs.filter((o: any) => !o.eventOff));
  for (const [slot, list] of bySlot as Map<string, any[]>) {
    const c = M.eff.slotConflicts(list, m.names);
    for (const e of c) errs.push(`시간 겹침: ${slot} ${e}`);
  }
  // 2) 그날 교시 수를 벗어난 수업
  for (const o of d.occs) {
    const max = M.eff.periodsOn(m.engineSettings, o.date);
    if (o.period > max) errs.push(`교시 범위 밖: ${o.date} ${o.period}교시(그날 ${max}교시까지) 수업 ${o.lessonId}`);
  }
  // 3) 결원 목록은 '복무 중인 선생님 + 진행되는 수업'과 정확히 같아야 한다
  for (const o of d.occs) {
    const absent = o.teacherId != null && M.eff.absenceAt(d.absences, o.teacherId, o.date, o.period);
    const shouldVacant = !!absent && o.status === "normal" && !o.eventOff;
    if (shouldVacant !== d.vacantKeys.has(o.key)) errs.push(`결원 표시 어긋남: ${o.key} ${o.date} ${o.period}교시`);
  }
  // 4) '수업 하지 않음' 행사 시간의 대상 학급 수업은 행사로 빠져야 한다
  for (const e of d.events.filter((x: any) => x.cancelsLessons && !x.cancelledAt) as any[]) {
    for (const o of d.occs) {
      const target = e.scope === "all" || (e.scope === "grade" && o.classIds.some((c: number) => e.grades.includes(m.classById.get(c)?.grade))) || (e.scope === "class" && o.classIds.some((c: number) => e.classIds.includes(c)));
      const inTime = o.date >= e.dateFrom && o.date <= e.dateTo && (!e.periods.length || e.periods.includes(o.period)) && !(e.skips ?? []).some((s: any) => s.date === o.date && s.period === o.period);
      if (target && inTime && !o.eventOff) errs.push(`행사 시간인데 수업이 그대로: ${e.name} ${o.date} ${o.period}교시 수업 ${o.lessonId}`);
    }
  }
  // 5) 같은 선생님·같은 날 복무가 교시로 겹치지 않아야 한다
  const abs = (await M.client.execute("select id, teacher_id, date, period_from, period_to from absences")).rows;
  const seen = new Map<string, any[]>();
  for (const a of abs) seen.set(`${a.teacher_id}@${a.date}`, [...(seen.get(`${a.teacher_id}@${a.date}`) ?? []), a]);
  for (const [k, list] of seen)
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        if (Number(list[i].period_from) <= Number(list[j].period_to) && Number(list[j].period_from) <= Number(list[i].period_to)) errs.push(`복무 겹침: ${k} ${list[i].period_from}~${list[i].period_to} / ${list[j].period_from}~${list[j].period_to}`);
  // 6) 진행 중(대기·승인) 신청끼리 같은 수업을 잡지 않아야 한다
  const open = (await M.client.execute("select id, ops from change_requests where status in ('pending','approved')")).rows;
  const held = new Map<string, number>();
  for (const q of open)
    for (const op of JSON.parse(String(q.ops))) {
      const k = `${op.lessonId}@${op.date}`;
      if (held.has(k)) errs.push(`신청 겹침: ${k} 를 신청 ${held.get(k)} 과 ${q.id} 가 함께 잡음`);
      held.set(k, Number(q.id));
    }
  // 7) 한 수업 1회에 살아 있는 변경은 하나
  const dup = (await M.client.execute("select lesson_id, date, count(*) n from lesson_overrides where active group by lesson_id, date having n > 1")).rows;
  for (const x of dup) errs.push(`변경 중복: 수업 ${x.lesson_id} ${x.date} 에 살아 있는 변경 ${x.n}개`);
  // 8) 취소된 교체에서 생긴 복무가 남아 있지 않아야 한다
  const orphan = (await M.client.execute("select count(*) n from absences a join change_bundles b on b.absence_batch_id = a.batch_id where b.status = 'cancelled'")).rows[0];
  if (Number(orphan.n)) errs.push(`취소된 교체의 복무가 남음: ${orphan.n}건`);
  // 9) DB 자체
  const ic = String((await M.client.execute("pragma integrity_check")).rows[0][0]);
  if (ic !== "ok") errs.push(`DB 손상: ${ic}`);
  const fk = (await M.client.execute("pragma foreign_key_check")).rows;
  if (fk.length) errs.push(`DB 연결 끊김(외래키): ${fk.length}건`);
  return errs;
}

/** 문제는 아니지만 보고할 것: 복무가 없어졌는데 대강이 남은 수업, 복무 중인 선생님이 대강을 맡은 수업 */
async function observe() {
  const d = await M.views.loadDays(DATES);
  for (const o of d.occs) {
    if (o.substituted && o.teacherId != null && o.status === "normal" && !o.moved) {
      const origAbsent = M.eff.absenceAt(d.absences, o.origTeacherId, o.date, o.period);
      if (!origAbsent) note("복무가 지워지거나 바뀌었는데 넣어 둔 대강이 그대로 남은 수업(원래 선생님이 그 시간에 비어 있음)");
    }
  }
}

const cur = { round: 0, step: 0 };

describe("복무·일정 안정성(무작위 반복)", () => {
  it("처음 상태가 깨끗하다", async () => {
    expect(await checkInvariants()).toEqual([]);
  });

  for (let round = 1; round <= ROUNDS; round++) {
    it(`${round}판`, async () => {
      cur.round = round;
      const r = rng(round * 7919);
      for (let step = 1; step <= OPS_PER_ROUND; step++) {
        cur.step = step;
        const [name, run] = pickOp(r);
        try {
          await run(r);
        } catch (e) {
          problems.push({ round, step, op: name, detail: `오류로 멈춤: ${(e as Error).message?.slice(0, 300)}` });
          continue;
        }
        const errs = await checkInvariants();
        for (const e of errs) problems.push({ round, step, op: name, detail: e });
        if (errs.length) break; // 깨진 상태로 계속 쌓지 않는다(보고에 처음 원인만)
      }
      await observe();
      const mine = problems.filter((p) => p.round === round);
      expect(mine.map((p) => `${p.step}번째 ${p.op}: ${p.detail}`)).toEqual([]);
    }, 600_000);
  }
});
