/**
 * 학기 시뮬레이션: 데모 학교(교사 43명·18학급·세트수업·코티칭)로 '오늘'을 하루씩 넘기며 학기를 통째로 돌린다.
 *
 * 하루마다(무작위지만 씨앗이 같으면 똑같이 되풀이된다)
 *  - 아침: 그날 병가·조퇴 전화 → 관리자가 복무를 넣고 대강·자습으로 채움(또는 복무와 함께 바로 확정)
 *  - 미리 잡힌 출장·연수·연가: 선생님이 복무를 적어 교체 신청(맞바꾸기·옮기기·순환·대강) 또는 관리자가 복무만 넣고 나중에 대강
 *  - 평소 교체 신청, 여러 번 바꾸기(교체 화면의 1:1:1 이어 옮기기), 같은 수업을 두 선생님이 동시에 신청
 *  - 관리자: 승인·돌려보내기·반영(승인하면 바로 반영 켬/끔 학기마다 바꿈)·교체 취소·다시 교체, 선생님 신청 취소
 *  - 행사: 학기마다 중간·기말고사(학년), 체육대회, 현장체험학습, 학급 행사, 행사 취소·한 칸 빼기, 요일 바꾸기
 *  - 학기 중 휴직: 한 선생님 수업을 기간제 선생님에게 넘겼다가 학기 끝에 돌려받음
 *  - 해서는 안 되는 것 시도: 지난 수업 신청, 남의 수업만 바꾸는 신청(앱이 거절해야 함)
 * 하루가 끝날 때 검사
 *  - 같은 시간 같은 선생님·학급 두 수업 없음, 결원 표시 정확, 행사 시간 수업 없음, 복무·신청 겹침 없음, DB 무결성
 *  - 오늘까지 결원(복무 중인데 수업이 남은 칸)이 남지 않음
 *  - 지난 날짜 시간표가 그 뒤 어떤 일로도 바뀌지 않음(그날 끝에 찍어 둔 지문과 비교)
 *  - 수업 시간이 지난 신청이 진행 중으로 남지 않음
 *  - 매주: 학교 밖 보기 사본에 실명·복무가 없음, 대강 횟수(추천에 쓰는 달별 집계)가 시간표와 맞음, 바뀐 기록이 시간표와 맞음
 *
 * 평소 테스트에서는 짧게(1학기 2주). 20학기 전체:
 *   SIM_SEMESTERS=20 SIM_WEEKS=19 SIM_REPORT=/tmp/sim.md npx vitest run tests/semester.sim.test.ts
 * 학기는 앞 학기 결과 위에 이어서 쌓인다(같은 DB 를 10년 동안 쓰는 것처럼).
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

const SEMESTERS = Number(process.env.SIM_SEMESTERS || 1);
const WEEKS = Number(process.env.SIM_WEEKS || 2);
const SEED = Number(process.env.SIM_SEED || 1);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bg-sim-"));
process.env.DB_FILE = path.join(dir, "t.db");

const ADMIN = { id: 1, loginId: "admin", name: "관리자", role: "admin" as const, teacherId: null, canManageEvents: true, mustChangePassword: false, expiresAt: 0 };
type Teacher = { id: number; loginId: string; name: string; role: "teacher"; teacherId: number; canManageEvents: boolean; mustChangePassword: boolean; expiresAt: number };

/* eslint-disable @typescript-eslint/no-explicit-any */
let M: any;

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
  const shuffle = <T>(xs: T[]): T[] => {
    const a2 = [...xs];
    for (let i = a2.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [a2[i], a2[j]] = [a2[j], a2[i]];
    }
    return a2;
  };
  return { next, int, pick, chance, shuffle };
}
type R = ReturnType<typeof rng>;

const form = (o: Record<string, string | number | boolean | undefined>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== false) f.set(k, v === true ? "1" : String(v));
  return f;
};

/** 시뮬레이션 안의 '지금' */
const now = { date: "", sem: 0, day: 0 };
let teacherUsers: Teacher[] = [];
const REASON = "SIM-사유";

/* ───────── 결과 모음 ───────── */
const tally = new Map<string, { ok: number; refused: number }>();
const refusals = new Map<string, number>();
const notes = new Map<string, number>();
const problems: { sem: number; date: string; op: string; detail: string }[] = [];
const semStats: { sem: number; from: string; to: string; days: number; avgMs: number; maxMs: number; maxDay: string; dbMB: number; bundles: number; requests: number; absences: number }[] = [];
const stepMs = new Map<string, { n: number; ms: number; max: number }>();
const note = (k: string, n = 1) => notes.set(k, (notes.get(k) ?? 0) + n);
const count = (op: string, ok: boolean, why?: string) => {
  const t = tally.get(op) ?? { ok: 0, refused: 0 };
  if (ok) t.ok++;
  else {
    t.refused++;
    const k = `${op}: ${(why ?? "").replace(/\d+/g, "#").slice(0, 100)}`;
    refusals.set(k, (refusals.get(k) ?? 0) + 1);
  }
  tally.set(op, t);
};
const problem = (op: string, detail: string) => problems.push({ sem: now.sem, date: now.date, op, detail });

/* ───────── 날짜 ───────── */
const D = () => M.dates;
const isSchoolDay = (d: string) => D().weekdayOf(d) <= 5;
const schoolDays = (from: string, n: number) => {
  const out: string[] = [];
  for (let d = from; out.length < n; d = D().addDays(d, 1)) if (isSchoolDay(d)) out.push(d);
  return out;
};
const range = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = D().addDays(d, 1)) if (isSchoolDay(d)) out.push(d);
  return out;
};
/** k번째 학기(0부터): 해마다 3월 첫 월요일(2일 이후)·8월 셋째 주 월요일에 시작 */
function semesterOf(k: number) {
  const year = 2027 + Math.floor(k / 2);
  let start = k % 2 === 0 ? `${year}-03-02` : `${year}-08-17`;
  while (D().weekdayOf(start) !== 1) start = D().addDays(start, 1);
  const end = D().addDays(start, WEEKS * 7 - 3); // 마지막 주 금요일
  return { start, end };
}
/** '지금'을 그 날 아침 7시 50분(한국 시간)으로 */
function setToday(d: string) {
  now.date = d;
  vi.setSystemTime(new Date(`${d}T07:50:00+09:00`));
}
/** 오늘을 둘러싼 검사 창: 2주 전 ~ 3주 뒤 수업일 */
const windowDates = () => range(D().addDays(now.date, -14), D().addDays(now.date, 21));

/* ───────── 준비 ───────── */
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
    events: await import("@/lib/server/events"),
    dayPlans: await import("@/lib/server/dayPlans"),
    views: await import("@/lib/server/views"),
    data: await import("@/lib/server/data"),
    history: await import("@/lib/server/history"),
    outside: await import("@/lib/server/outsideView"),
    rec: await import("@/lib/timetable/recommend"),
    board: await import("@/lib/timetable/board"),
    sets: await import("@/lib/timetable/sets"),
    eff: await import("@/lib/timetable/effective"),
    dates: await import("@/lib/timetable/dates"),
  };
  const rows = (await db.client.execute("select id, login_id, name, teacher_id from users where role = 'teacher' and teacher_id is not null")).rows;
  teacherUsers = rows.map((r) => ({ id: Number(r.id), loginId: String(r.login_id), name: String(r.name), role: "teacher" as const, teacherId: Number(r.teacher_id), canManageEvents: false, mustChangePassword: false, expiresAt: 0 }));
  const [a] = (await db.client.execute("select id from users where role = 'admin' limit 1")).rows;
  ADMIN.id = Number(a.id);
}, 300_000);

afterAll(() => {
  vi.useRealTimers();
  const L: string[] = [];
  const total = semStats.reduce((s, x) => s + x.days, 0);
  L.push(`# 학기 시뮬레이션 결과`, ``, `- ${semStats.length}학기 × ${WEEKS}주(수업일 ${total}일), 씨앗 ${SEED}. 같은 씨앗이면 똑같이 되풀이됩니다.`, `- 데모 학교 하나를 처음부터 끝까지 이어서 씀(${semStats[0]?.from ?? ""} ~ ${semStats.at(-1)?.to ?? ""})`, ``);
  L.push(`## 문제(${problems.length}건)`, ``);
  if (!problems.length) L.push(`- 없음`);
  const byKind = new Map<string, typeof problems>();
  for (const p of problems) {
    const k = `${p.op} · ${p.detail.split(":")[0]}`;
    byKind.set(k, [...(byKind.get(k) ?? []), p]);
  }
  for (const [k, ps] of byKind) L.push(`- ${ps.length}건 · ${k} (처음: ${ps[0].sem + 1}학기 ${ps[0].date} → ${ps[0].detail.slice(0, 400)})`);
  L.push(``, `## 학기별`, ``, `| 학기 | 기간 | 하루 처리 평균 | 가장 느린 날 | DB 크기 | 교체 묶음(누적) | 신청(누적) | 복무(누적) |`, `|---|---|---:|---:|---:|---:|---:|---:|`);
  for (const s of semStats) L.push(`| ${s.sem + 1} | ${s.from} ~ ${s.to} | ${s.avgMs}ms | ${s.maxMs}ms (${s.maxDay}) | ${s.dbMB}MB | ${s.bundles} | ${s.requests} | ${s.absences} |`);
  L.push(``, `## 하루 일과별 처리 시간`, ``, `| 일 | 횟수 | 평균 | 가장 길게 |`, `|---|---:|---:|---:|`);
  for (const [k, v] of [...stepMs].sort((a, b) => b[1].ms - a[1].ms)) L.push(`| ${k} | ${v.n} | ${Math.round(v.ms / v.n)}ms | ${Math.round(v.max)}ms |`);
  L.push(``, `## 일어난 일(성공 / 앱이 거절)`, ``, `| 동작 | 성공 | 거절 |`, `|---|---:|---:|`);
  for (const [k, v] of [...tally].sort()) L.push(`| ${k} | ${v.ok} | ${v.refused} |`);
  L.push(``, `## 앱이 거절한 까닭(많은 순)`, ``);
  for (const [k, n] of [...refusals].sort((a, b) => b[1] - a[1]).slice(0, 50)) L.push(`- ${n}회 · ${k}`);
  L.push(``, `## 관찰`, ``);
  for (const [k, n] of [...notes].sort((a, b) => b[1] - a[1])) L.push(`- ${n}회 · ${k}`);
  const out = process.env.SIM_REPORT || path.join(dir, "report.md");
  fs.writeFileSync(out, L.join("\n"));
  console.log(`\n[sim] 결과: ${out}\n`);
});

/* ───────── 도우미 ───────── */

const activeTeachers = async (): Promise<number[]> => (await M.data.getMaster()).teachers.filter((t: any) => t.active).map((t: any) => t.id);
const userOf = (tid: number) => teacherUsers.find((u) => u.teacherId === tid);
const errText = (res: any) => (res.ok ? undefined : (res.errors?.join(" ") ?? res.error ?? ""));

/** 교체 화면과 같은 추천(지난 시간은 빼고) */
async function candidates(target: { lessonId: number; origDate: string }) {
  const m = await M.data.getMaster();
  const from = D().addDays(target.origDate, -7);
  const to = D().addDays(target.origDate, 14);
  const [overrides, absRows, events] = await Promise.all([M.data.loadOverrides(from, to), M.data.loadAbsences(from, to), M.events.loadEvents(from, to)]);
  const ctx = {
    lessons: m.lessons,
    overrides,
    absences: M.data.toEngineAbsences(absRows),
    settings: m.engineSettings,
    names: m.names,
    events,
    gradeOf: (c: number) => m.classById.get(c)?.grade,
    substituteCounts: await M.data.substituteCounts(target.origDate),
    activeTeacherIds: m.teachers.filter((t: any) => t.active).map((t: any) => t.id),
    departments: m.departments,
    now: { date: now.date, period: 0 },
  };
  return M.rec.recommend(ctx, target, { includeNextWeek: true, limit: 30 }) as any[];
}

/** 그 선생님의 앞으로 수업(오늘부터 days 일 안, 진행되는 것만) */
async function lessonsOf(tid: number, dates: string[]) {
  const d = await M.views.loadDays(dates);
  return d.occs.filter((o: any) => o.teacherId === tid && o.status === "normal" && !o.eventOff && o.date >= now.date);
}

/** 대강 넣기(교체 화면 '대강 넣기' 창과 같은 길): 빈 선생님이 있으면 대강, 없거나 가끔은 자습 */
async function cover(r: R, d: any, v: any, label: string) {
  const active = d.m.teachers.filter((t: any) => t.active).map((t: any) => t.id);
  const free: number[] = M.board.freeTeachers(d.occs, { absences: d.absences } as any, active, v.date, v.period);
  const self = !free.length || r.chance(0.2);
  const tid = self ? (free.length && r.chance(0.6) ? r.pick(free) : null) : r.pick(free);
  const op = M.board.coverChange(v, {}, self ? "self_study" : "substitute", tid).op;
  const res = await M.changes.commitChange({ ops: [op], kind: self ? "self_study" : "substitute", user: ADMIN, notify: false });
  count(`${label}(${self ? (tid ? "자습·감독" : "자습·감독 없음") : "대강"})`, res.ok, errText(res));
  if (!free.length) note("그 시간 빈 선생님이 없어 자습으로 처리");
  if (!res.ok) problem(label, `대강 실패: ${v.date} ${v.period}교시 ${v.key} → ${errText(res)}`);
  return res.ok;
}

/** 가까운 날의 결원을 모두 채운다(관리자가 아침에 하는 일) */
async function coverVacancies(r: R, upTo: string, label: string) {
  for (let guard = 0; guard < 60; guard++) {
    const d = await M.views.loadDays(range(now.date, upTo));
    const vs = d.vacancies.filter((v: any) => v.date <= upTo);
    if (!vs.length) return;
    if (!(await cover(r, d, vs[0], label))) return;
  }
  problem(label, "결원을 60번 채워도 끝나지 않음");
}

/* ───────── 하루 일과 ───────── */

/** 아침 병가·조퇴 전화 */
async function morningSick(r: R) {
  const n = r.pick([0, 0, 0, 1, 1, 1, 2, 3]);
  const ts = r.shuffle(await activeTeachers()).slice(0, n);
  for (const tid of ts) {
    const how = r.next();
    if (how < 0.65) {
      // 관리자가 복무를 넣고 대강
      const type = r.pick(["병가", "병가", "병가", "조퇴", "특별휴가", "공가"] as const);
      const allDay = type !== "조퇴" && r.chance(0.8);
      const pf = type === "조퇴" ? r.int(3, 6) : r.int(1, 3);
      const days = type === "병가" ? r.pick([0, 0, 0, 1, 2, 4]) : 0;
      const res = await M.actions.addAbsence(form({ teacherId: tid, type, dateFrom: now.date, dateTo: D().addDays(now.date, days), allDay, periodFrom: pf, periodTo: 7, reason: r.chance(0.5) ? REASON : undefined }));
      count(`아침 복무 넣기(${type})`, res.ok, res.error);
    } else {
      // 복무와 함께 바로 확정(수업 하나씩 대강·교체를 정하면서 복무가 함께 기록됨)
      const mine = await lessonsOf(tid, [now.date]);
      for (const o of mine.filter((x: any) => x.date === now.date)) {
        const cs = (await candidates({ lessonId: o.lessonId, origDate: o.origDate })).filter((c) => c.kind === "substitute" || c.kind === "self_study" || (c.kind === "swap" && r.chance(0.3)));
        if (!cs.length) {
          note("복무와 함께 확정: 고를 후보가 없음");
          continue;
        }
        const c = r.chance(0.7) ? cs[0] : r.pick(cs);
        const res = await M.changes.commitChange({ ops: c.ops, kind: c.kind, user: ADMIN, notify: false, absence: { type: "병가", teacherId: tid, reason: r.chance(0.5) ? REASON : null } });
        count(`복무와 함께 확정(${c.kind})`, res.ok, errText(res));
      }
    }
  }
}

/** 미리 잡힌 출장·연수·연가 */
async function plannedAbsence(r: R, semEnd: string) {
  const n = r.pick([0, 0, 1, 1, 1, 2, 3]);
  for (let i = 0; i < n; i++) {
    const u = r.pick(teacherUsers);
    const lead = r.int(1, 15);
    const day = schoolDays(D().addDays(now.date, lead), 1)[0];
    if (day > semEnd) continue;
    const type = r.pick(["출장", "출장", "연수", "연가", "공가", "외출"] as const);
    const len = type === "연수" ? r.pick([0, 1, 2]) : 0;
    const dates = schoolDays(day, len + 1).filter((d) => d <= semEnd);
    const half = type === "외출" || r.chance(0.3);
    const pf = half ? r.int(1, 5) : 1;
    const pt = half ? Math.min(7, pf + r.int(1, 3)) : 7;
    if (r.chance(0.55) && userOf(u.teacherId)) {
      // 선생님이 수업마다 교체를 신청하면서 복무를 적는다
      const mine = (await lessonsOf(u.teacherId, dates)).filter((o: any) => dates.includes(o.date) && o.period >= pf && o.period <= pt);
      for (const o of mine) {
        const cs = (await candidates({ lessonId: o.lessonId, origDate: o.origDate })).filter((c) => c.kind !== "self_study");
        if (!cs.length) {
          note("출장 신청: 그 수업에 고를 교체 후보가 없음");
          continue;
        }
        const c = r.chance(0.6) ? cs[0] : r.pick(cs);
        const res = await M.requests.createRequest({ user: u, lessonId: o.lessonId, date: o.origDate, ops: c.ops, kind: c.kind, absenceType: type, reason: r.chance(0.4) ? REASON : null });
        count(`복무 신청(${type}·${c.kind})`, res.ok, errText(res));
      }
    } else {
      // 관리자가 복무만 넣고(공문 출장 등) 대강은 그날 아침이나 미리
      const res = await M.actions.addAbsence(form({ teacherId: u.teacherId, type, dateFrom: dates[0], dateTo: dates.at(-1), allDay: !half, periodFrom: pf, periodTo: pt, reason: r.chance(0.4) ? REASON : undefined }));
      count(`미리 복무 넣기(${type})`, res.ok, res.error);
    }
  }
}

/** 평소 교체 신청(추천 후보에서 고름) */
async function ordinaryRequest(r: R) {
  const u = r.pick(teacherUsers);
  const dates = schoolDays(D().addDays(now.date, r.int(0, 3)), r.int(3, 10));
  const mine = await lessonsOf(u.teacherId, dates);
  if (!mine.length) return;
  const o = r.pick(mine);
  const cs = (await candidates({ lessonId: o.lessonId, origDate: o.origDate })).filter((c) => c.kind !== "self_study" && c.kind !== "substitute");
  if (!cs.length) return note("평소 신청: 맞바꿀 후보가 없음");
  const c = r.pick(cs.slice(0, 8));
  const res = await M.requests.createRequest({ user: u, lessonId: o.lessonId, date: o.origDate, ops: c.ops, kind: c.kind, absenceType: null });
  count(`교체 신청(${c.kind}${o.groupName ? "·세트" : ""})`, res.ok, errText(res));
}

/** 교체 화면의 칸 누르기: 여러 번 바꾸기(1:1:1)까지 이어서 만든 뒤 신청하거나 관리자가 바로 확정 */
async function boardChain(r: R, asAdmin: boolean) {
  const m = await M.data.getMaster();
  const dates = schoolDays(now.date, 10);
  const [overrides, absRows, events, pending] = await Promise.all([M.data.loadOverrides(dates[0], dates.at(-1)), M.data.loadAbsences(dates[0], dates.at(-1)), M.events.loadEvents(dates[0], dates.at(-1)), M.changes.loadOpenRequests()]);
  const ctx0 = {
    lessons: m.lessons,
    overrides,
    absences: M.data.toEngineAbsences(absRows),
    settings: asAdmin ? { ...m.engineSettings, allowExtraSlots: true } : m.engineSettings,
    names: m.names,
    events,
    gradeOf: (c: number) => m.classById.get(c)?.grade,
    now: { date: now.date, period: 0 },
    dates,
    pending: pending.map((p: any) => ({ id: p.id, ops: p.ops })),
    request: !asAdmin,
  };
  const { occs: base, ctx } = M.board.boardBase(ctx0);
  const u = r.pick(teacherUsers);
  const own = base.filter((o: any) => o.teacherId === u.teacherId && !M.board.moveLockReason(o, ctx, {}) && o.date >= now.date);
  if (!own.length) return;
  let source = M.sets.setMembersOf(base, r.pick(own));
  let draft: Record<string, any> = {};
  let cur = base;
  let steps = 0;
  const slots = dates.flatMap((d: string) => Array.from({ length: M.eff.periodsOn(m.engineSettings, d) }, (_, i) => ({ date: d, period: i + 1 })));
  const wantChain = r.chance(0.7);
  for (; steps < 4; steps++) {
    let chosen: { v: any; s: any } | null = null;
    let fallback: { v: any; s: any } | null = null;
    for (const s of r.shuffle(slots).slice(0, 60)) {
      const v = M.board.evaluateSlot(base, cur, ctx, draft, source, s.date, s.period);
      if (v.kind === "chain" && (wantChain || steps > 0) && steps < 3) {
        chosen = { v, s };
        break;
      }
      if (v.kind === "ok" && !fallback) fallback = { v, s };
      if (v.kind === "ok" && !wantChain) {
        chosen = { v, s };
        break;
      }
    }
    chosen ??= fallback;
    if (!chosen) return note(`여러 번 바꾸기: ${steps}단계에서 갈 칸이 없음`);
    draft = M.board.mergeDraft(draft, M.board.slotChanges(cur, draft, source, chosen.s.date, chosen.s.period));
    cur = M.board.applyDraft(base, draft, m.lessons);
    if (chosen.v.kind === "ok") break;
    const need = M.board.needsMove(cur, draft);
    if (!need.length) break;
    source = M.sets.setMembersOf(cur, r.pick(need));
    if (M.board.moveLockReason(source[0], ctx, draft)) return note("여러 번 바꾸기: 이어 옮길 수업이 잠겨 있음");
  }
  const errs = [...(asAdmin ? [] : M.board.requestRevertErrors(base, draft)), ...M.board.draftErrors(ctx, draft)];
  const ops = Object.values(draft);
  if (errs.length || !ops.length) return note(`여러 번 바꾸기: 화면에서 완성하지 못함`);
  const kind = M.board.draftKind(base, draft);
  const label = `교체 화면(${steps + 1}단계·${kind})${asAdmin ? " 관리자 확정" : " 신청"}`;
  const res = asAdmin
    ? await M.changes.commitChange({ ops, kind, user: ADMIN, notify: false, respectPending: true })
    : await M.requests.createRequest({ user: u, ops, kind, absenceType: r.chance(0.15) ? "출장" : null });
  count(label, res.ok, errText(res));
  // 화면이 된다고 한 것을 서버가 거절하면 화면과 서버 규칙이 어긋난 것
  if (!res.ok && !/복무|본인 수업이 남아/.test(errText(res) ?? "")) problem(label, `화면은 가능했는데 서버가 거절: ${JSON.stringify(ops).slice(0, 300)} → ${errText(res)}`);
}

/** 두 선생님이 같은 수업이 걸린 교체를 동시에 신청 */
async function concurrentRequests(r: R) {
  const a = r.pick(teacherUsers);
  const mine = await lessonsOf(a.teacherId, schoolDays(now.date, 8));
  if (!mine.length) return;
  const o = r.pick(mine);
  const cs = (await candidates({ lessonId: o.lessonId, origDate: o.origDate })).filter((c) => c.kind === "swap");
  if (!cs.length) return;
  const c = r.pick(cs);
  // 상대 수업 선생님이 같은 상대 수업으로 다른 교체를 신청
  const otherOp = c.ops.find((op: any) => op.lessonId !== o.lessonId);
  const d = await M.views.loadDays([otherOp.date]);
  const other = d.occs.find((x: any) => x.lessonId === otherOp.lessonId && x.origDate === otherOp.date);
  const b = other && userOf(other.teacherId);
  if (!b || b.teacherId === a.teacherId) return;
  const cs2 = (await candidates({ lessonId: other.lessonId, origDate: other.origDate })).filter((x) => x.kind !== "self_study");
  if (!cs2.length) return;
  const c2 = r.pick(cs2);
  const [r1, r2] = await Promise.all([
    M.requests.createRequest({ user: a, lessonId: o.lessonId, date: o.origDate, ops: c.ops, kind: c.kind, absenceType: null }),
    M.requests.createRequest({ user: b, lessonId: other.lessonId, date: other.origDate, ops: c2.ops, kind: c2.kind, absenceType: null }),
  ]);
  count("동시 신청(같은 수업)", r1.ok && r2.ok ? true : r1.ok || r2.ok, r1.ok && r2.ok ? undefined : `${errText(r1) ?? ""} ${errText(r2) ?? ""}`);
  if (r1.ok && r2.ok) note("동시 신청 두 건이 모두 받아들여짐(서로 다른 칸을 잡은 경우)");
}

/** 관리자 신청 처리·반영, 선생님 신청 취소 */
async function adminInbox(r: R, autoApply: boolean) {
  const rows = (await M.client.execute("select id, requested_by, status from change_requests where status in ('pending','approved') order by id")).rows;
  for (const q of rows) {
    const id = Number(q.id);
    if (q.status === "pending") {
      const x = r.next();
      if (x < 0.15) continue; // 오늘은 못 봄
      if (x < 0.25) {
        const u = teacherUsers.find((t) => t.id === Number(q.requested_by));
        if (u) {
          const res = await M.requests.withdrawRequest(id, u);
          count("선생님이 신청 취소", res.ok, errText(res));
        }
        continue;
      }
      if (x < 0.35) {
        const res = await M.requests.rejectRequest(id, ADMIN, "시뮬레이션");
        count("신청 돌려보내기", res.ok, errText(res));
        continue;
      }
      const res = await M.requests.approveRequest(id, ADMIN, null);
      count(`신청 승인${autoApply ? "(바로 반영)" : ""}`, res.ok, errText(res));
    }
  }
  if (!autoApply && r.chance(0.7)) {
    const { applied, failed } = await M.requests.publishApproved(ADMIN);
    applied.forEach(() => count("승인한 신청 반영(알림)", true));
    for (const f of failed) count("승인한 신청 반영(알림)", false, f.errors.join(" "));
  }
}

/** 앞으로의 교체 취소(출장 취소 등) → 가끔 다시 교체 */
async function cancelFuture(r: R) {
  const rows = (
    await M.client.execute({
      sql: `select b.id from change_bundles b where b.status = 'confirmed' and b.kind != 'dayplan'
            and not exists (select 1 from lesson_overrides o where o.bundle_id = b.id and (o.date < ? or coalesce(o.target_date, o.date) < ?))
            and exists (select 1 from lesson_overrides o where o.bundle_id = b.id) order by b.id desc limit 40`,
      args: [now.date, now.date],
    })
  ).rows;
  if (!rows.length) return;
  const res = await M.changes.cancelBundle(Number(r.pick(rows).id), ADMIN, false);
  count("앞으로의 교체 취소", res.ok, res.errors?.join(" "));
  if (res.ok && r.chance(0.5)) await ordinaryRequest(r);
}

/** 미리 넣은 복무 고치기·지우기(앞으로의 것만) */
async function editFutureAbsence(r: R) {
  const rows = (await M.client.execute({ sql: "select id from absences where date > ? order by id desc limit 40", args: [now.date] })).rows;
  if (!rows.length) return;
  const id = Number(r.pick(rows).id);
  if (r.chance(0.5)) {
    const res = await M.actions.deleteAbsence(form({ id }));
    count("앞으로의 복무 지우기", res.ok, res.error);
  } else {
    const pf = r.int(1, 6);
    const res = await M.actions.updateAbsence(form({ id, type: r.pick(["출장", "연수", "병가"]), allDay: r.chance(0.4), periodFrom: pf, periodTo: r.int(pf, 7) }));
    count("앞으로의 복무 고치기", res.ok, res.error);
  }
}

const EVENT_NAMES = ["현장체험학습", "학급 행사", "수련회", "모의고사", "학생 상담 주간", "방송 조회", "축제 준비"];
async function randomEvent(r: R, semEnd: string) {
  const m = await M.data.getMaster();
  const from = schoolDays(D().addDays(now.date, r.int(1, 20)), 1)[0];
  if (from > semEnd) return;
  const scope = r.pick(["all", "grade", "grade", "class", "class", "class"]);
  const res = await M.events.saveEvent(ADMIN, {
    name: r.pick(EVENT_NAMES),
    dateFrom: from,
    dateTo: r.chance(0.8) ? from : schoolDays(from, 2)[1],
    periods: r.chance(0.4) ? [] : [...new Set([r.int(1, 7), r.int(1, 7)])].sort(),
    scope,
    grades: scope === "grade" ? [r.int(1, 3)] : [],
    classIds: scope === "class" ? [r.pick(m.classes as any[]).id] : [],
    cancelsLessons: r.chance(0.6),
    locksSwaps: r.chance(0.25),
    note: null,
  });
  count(`행사 넣기(${scope})`, res.ok, errText(res));
}

async function eventCancelOrSkip(r: R) {
  const rows = (await M.client.execute({ sql: "select id, date_from, periods from events where cancelled_at is null and date_from > ?", args: [now.date] })).rows;
  if (!rows.length) return;
  const e: any = r.pick(rows);
  if (r.chance(0.4)) {
    const res = await M.events.cancelEvent(ADMIN, Number(e.id));
    count("앞으로의 행사 취소", res.ok, res.error);
  } else {
    const ps = JSON.parse(String(e.periods));
    const res = await M.events.skipEventSlot(ADMIN, Number(e.id), String(e.date_from), ps.length ? r.pick(ps) : r.int(1, 7));
    count("행사 한 칸 빼기", res.ok, res.error);
  }
}

/** 학기 계획: 중간·기말고사(학년별 사흘, 오후 수업 없음), 체육대회 */
async function semesterPlan(r: R, start: string, end: string) {
  const weeks = WEEKS;
  const plan: { name: string; at: number; len: number; scope: string; periods: number[]; grades: number[] }[] = [];
  if (weeks >= 6) plan.push({ name: "중간고사", at: Math.floor(weeks * 0.45), len: 3, scope: "grade", periods: [5, 6, 7], grades: [1, 2, 3] });
  if (weeks >= 10) plan.push({ name: "기말고사", at: weeks - 3, len: 3, scope: "grade", periods: [5, 6, 7], grades: [1, 2, 3] });
  if (weeks >= 4) plan.push({ name: "체육대회", at: Math.floor(weeks * 0.3), len: 1, scope: "all", periods: [], grades: [] });
  for (const p of plan) {
    const from = schoolDays(D().addDays(start, p.at * 7 + r.int(0, 2)), 1)[0];
    const to = schoolDays(from, p.len).at(-1)!;
    if (to > end || from <= now.date) continue;
    for (const g of p.scope === "grade" ? p.grades : [0]) {
      const res = await M.events.saveEvent(ADMIN, { name: p.name, dateFrom: from, dateTo: to, periods: p.periods, scope: p.scope, grades: g ? [g] : [], classIds: [], cancelsLessons: true, locksSwaps: p.name !== "체육대회", note: null });
      count(`학기 계획 행사(${p.name})`, res.ok, errText(res));
    }
  }
}

async function dayPlan(r: R) {
  const date = schoolDays(D().addDays(now.date, r.int(2, 20)), 1)[0];
  const real = D().weekdayOf(date);
  const res = await M.dayPlans.addDayPlan(ADMIN, date, r.pick([1, 2, 3, 4, 5].filter((w) => w !== real)), false);
  count("요일 바꾸기", res.ok, res.error);
}

/** 그 수업들에 걸린, 그 날부터의 확정 교체 묶음 가운데 지난 수업을 건드리지 않는 것(관리자가 취소해도 지난 시간표가 그대로인 것) */
async function futureBundles(ids: number[], from: string) {
  return (
    await M.client.execute({
      sql: `select distinct o.bundle_id from lesson_overrides o join change_bundles b on b.id = o.bundle_id where o.active and b.status = 'confirmed' and o.date >= ? and o.lesson_id in (${ids.join(",")})
            and not exists (select 1 from lesson_overrides x where x.bundle_id = o.bundle_id and (x.date < ? or coalesce(x.target_date, x.date) < ?)) order by o.bundle_id desc`,
      args: [from, now.date, now.date],
    })
  ).rows;
}
/** 넘긴 날부터 넘긴 선생님 수업이 남아 있으면 안 된다(그 전 날짜에서 옮겨 온 수업 포함) */
async function checkHandover(fromTeacher: number, toTeacher: number, from: string, what: string) {
  const d = await M.views.loadDays(range(from, D().addDays(from, 21)));
  const left = d.occs.filter((o: any) => o.date >= from && o.teacherId === fromTeacher && o.origTeacherId === fromTeacher && !o.eventOff);
  for (const o of left) problem(what, `넘긴 뒤에도 넘긴 선생님 수업이 남음: ${o.date} ${o.period}교시 수업 ${o.lessonId}(원래 ${o.origDate}) 선생님 ${fromTeacher}→${toTeacher}`);
  // 넘긴 선생님이 그 날부터 맡은 다른 선생님 수업 대강·감독도 남지 않아야 한다(넘기기가 막아 줌)
  const covers = d.occs.filter((o: any) => o.date >= from && o.teacherId === fromTeacher && o.origTeacherId !== fromTeacher && o.status !== "cancel" && !o.eventOff);
  for (const o of covers) problem(what, `넘긴 뒤에도 넘긴 선생님 대강이 남음: ${o.date} ${o.period}교시 수업 ${o.lessonId} 선생님 ${fromTeacher}`);
}

/**
 * 넘기기 안내대로: 넘기는 선생님이 from 부터 맡은 다른 선생님 수업 대강·감독을 다른 빈 선생님으로(없으면 감독 없는 자습) 바꾸고,
 * 그 선생님을 대강으로 고른 진행 중 신청은 돌려보내거나 승인을 취소한다.
 */
async function moveCovers(teacherId: number, from: string, what: string) {
  const m = await M.data.getMaster();
  const rows = (await M.client.execute({ sql: "select o.lesson_id, o.date, coalesce(o.target_date, o.date) day from lesson_overrides o join lessons l on l.id = o.lesson_id where o.active and o.teacher_id = ? and l.teacher_id <> ? and o.status <> 'cancel' and coalesce(o.target_date, o.date) >= ?", args: [teacherId, teacherId, from] })).rows;
  const days = [...new Set(rows.map((x: any) => String(x.day)))].sort();
  if (days.length) {
    const d = await M.views.loadDays(days);
    const active = m.teachers.filter((t: any) => t.active && t.id !== teacherId).map((t: any) => t.id);
    for (const x of rows) {
      const o = d.occs.find((y: any) => y.lessonId === Number(x.lesson_id) && y.origDate === String(x.date));
      if (!o) continue;
      const free: number[] = M.board.freeTeachers(d.occs, { absences: d.absences } as any, active, o.date, o.period);
      const sub = free.find((t) => t !== o.origTeacherId);
      const op = M.board.coverChange(o, {}, sub ? "substitute" : "self_study", sub ?? null).op;
      const c = await M.changes.commitChange({ ops: [op], kind: sub ? "substitute" : "self_study", user: ADMIN, notify: false });
      count(`${what} 전 대강 바꾸기`, c.ok, errText(c));
    }
  }
  for (const q of (await M.client.execute("select id, status, ops from change_requests where status in ('pending','approved')")).rows) {
    if (!JSON.parse(String(q.ops)).some((op: any) => op.teacherId === teacherId && (op.targetDate ?? op.date) >= from)) continue;
    const c = q.status === "pending" ? await M.requests.rejectRequest(Number(q.id), ADMIN, what) : await M.requests.cancelApproved(Number(q.id), ADMIN, what);
    count(`${what} 전 대강 신청 정리`, c.ok, errText(c));
  }
}

/** 학기 중 휴직: 수업을 기간제 선생님께 넘긴다(돌려받기는 학기 끝) */
const leave: Record<string, unknown> = {};
async function longLeave(r: R) {
  const m = await M.data.getMaster();
  const withLessons = m.teachers.filter((t: any) => t.active && m.lessons.some((l: any) => l.teacherId === t.id && (l.validTo == null || l.validTo >= now.date)));
  const a = r.pick(withLessons) as any;
  const ins = await M.client.execute({ sql: "insert into teachers (name, department, active, public_name_auto) values (?, ?, 1, 1) returning id", args: [`기간제${now.sem + 1}`, a.department ?? null] });
  const bId = Number(ins.rows[0].id);
  const from = schoolDays(D().addDays(now.date, r.int(3, 8)), 1)[0];
  let res = await M.actions.handOverLessons(form({ fromTeacher: a.id, toTeacher: bId, from }));
  count("휴직: 수업 넘기기", res.ok, res.error);
  if (!res.ok && /대강·자습 감독/.test(res.error ?? "")) {
    await moveCovers(a.id, from, "휴직");
    res = await M.actions.handOverLessons(form({ fromTeacher: a.id, toTeacher: bId, from }));
    count("휴직: 수업 넘기기(대강 바꾼 뒤 다시)", res.ok, res.error);
  }
  if (!res.ok && /교체|신청/.test(res.error ?? "")) {
    // 화면 안내대로: 그 날부터 걸린 교체를 취소하고 진행 중 신청을 돌려보낸 뒤 다시 넘긴다
    const ids = m.lessons.filter((l: any) => l.teacherId === a.id).map((l: any) => l.id);
    const bundles = await futureBundles(ids, from);
    for (const b of bundles) {
      const c = await M.changes.cancelBundle(Number(b.bundle_id), ADMIN, false);
      count("휴직 전 교체 취소", c.ok, c.errors?.join(" "));
    }
    for (const q of (await M.client.execute("select id, status, ops from change_requests where status in ('pending','approved')")).rows) {
      if (!JSON.parse(String(q.ops)).some((op: any) => ids.includes(op.lessonId) && op.date >= from)) continue;
      const c = q.status === "pending" ? await M.requests.rejectRequest(Number(q.id), ADMIN, "휴직") : await M.requests.cancelApproved(Number(q.id), ADMIN, "휴직");
      count("휴직 전 신청 정리", c.ok, errText(c));
    }
    res = await M.actions.handOverLessons(form({ fromTeacher: a.id, toTeacher: bId, from }));
    count("휴직: 수업 넘기기(정리 뒤 다시)", res.ok, res.error);
  }
  if (!res.ok && /대강·자습 감독/.test(res.error ?? "")) {
    await moveCovers(a.id, from, "휴직");
    res = await M.actions.handOverLessons(form({ fromTeacher: a.id, toTeacher: bId, from }));
    count("휴직: 수업 넘기기(대강 바꾼 뒤 다시)", res.ok, res.error);
  }
  if (res.ok) {
    Object.assign(leave, { from: a.id, to: bId, at: from });
    await checkHandover(a.id, bId, from, "휴직: 수업 넘기기");
  } else if (/교체|신청/.test(res.error ?? "")) note("휴직: 지난 수업을 건드리는 교체가 걸려 있어 취소하지 않고는 넘길 수 없음");
  else await M.client.execute({ sql: "update teachers set active = 0 where id = ?", args: [bId] });
}
async function leaveReturn() {
  const l = leave as any;
  if (!l.from) return;
  const from = schoolDays(D().addDays(now.date, 1), 1)[0];
  let res = await M.actions.handOverLessons(form({ fromTeacher: l.to, toTeacher: l.from, from }));
  count("복직: 수업 돌려받기", res.ok, res.error);
  if (!res.ok && /대강·자습 감독/.test(res.error ?? "")) {
    await moveCovers(l.to, from, "복직");
    res = await M.actions.handOverLessons(form({ fromTeacher: l.to, toTeacher: l.from, from }));
    count("복직: 수업 돌려받기(대강 바꾼 뒤 다시)", res.ok, res.error);
  }
  if (!res.ok && /교체|신청/.test(res.error ?? "")) {
    const m = await M.data.getMaster();
    const ids = m.lessons.filter((x: any) => x.teacherId === l.to).map((x: any) => x.id);
    const bundles = await futureBundles(ids, from);
    for (const b of bundles) await M.changes.cancelBundle(Number(b.bundle_id), ADMIN, false);
    res = await M.actions.handOverLessons(form({ fromTeacher: l.to, toTeacher: l.from, from }));
    count("복직: 수업 돌려받기(정리 뒤 다시)", res.ok, res.error);
  }
  if (!res.ok && /대강·자습 감독/.test(res.error ?? "")) {
    await moveCovers(l.to, from, "복직");
    res = await M.actions.handOverLessons(form({ fromTeacher: l.to, toTeacher: l.from, from }));
    count("복직: 수업 돌려받기(대강 바꾼 뒤 다시)", res.ok, res.error);
  }
  if (res.ok) await checkHandover(l.to, l.from, from, "복직: 수업 돌려받기");
  delete l.from;
}

/** 해서는 안 되는 것: 지난 수업 신청, 남의 수업만 바꾸는 신청 */
async function forbidden(r: R) {
  const u = r.pick(teacherUsers);
  const past = range(D().addDays(now.date, -10), D().addDays(now.date, -1));
  if (past.length) {
    const d = await M.views.loadDays(past);
    const mine = d.occs.filter((o: any) => o.teacherId === u.teacherId && o.status === "normal" && !o.eventOff);
    if (mine.length) {
      const o = r.pick(mine) as any;
      const other = d.occs.find((x: any) => x.date === o.date && x.period !== o.period && x.classIds.some((c: number) => o.classIds.includes(c)) && x.teacherId !== u.teacherId);
      if (other) {
        const ops = [
          { lessonId: o.lessonId, date: o.origDate, targetDate: other.date, targetPeriod: other.period },
          { lessonId: other.lessonId, date: other.origDate, targetDate: o.date, targetPeriod: o.period },
        ];
        const res = await M.requests.createRequest({ user: u, lessonId: o.lessonId, date: o.origDate, ops, kind: "swap", absenceType: null });
        count("시도: 지난 수업 교체 신청(거절돼야 함)", !res.ok, errText(res));
        if (res.ok) problem("지난 수업 신청", `받아들여짐: ${JSON.stringify(ops)}`);
      }
    }
  }
  const fut = await M.views.loadDays(schoolDays(now.date, 5));
  const others = fut.occs.filter((o: any) => o.teacherId != null && o.teacherId !== u.teacherId && o.status === "normal" && !o.eventOff);
  if (others.length) {
    const o = r.pick(others) as any;
    const res = await M.requests.createRequest({ user: u, ops: [{ lessonId: o.lessonId, date: o.origDate, status: "self_study", teacherId: null }], kind: "self_study", absenceType: null });
    count("시도: 남의 수업만 바꾸는 신청(거절돼야 함)", !res.ok, errText(res));
    if (res.ok) problem("남의 수업 신청", `받아들여짐: ${o.key}`);
  }
}

/* ───────── 검사 ───────── */

async function checkInvariants(dates: string[]): Promise<string[]> {
  const errs: string[] = [];
  const d = await M.views.loadDays(dates);
  const m = d.m;
  const bySlot = M.eff.indexBySlot(d.occs.filter((o: any) => !o.eventOff));
  for (const [slot, list] of bySlot as Map<string, any[]>) for (const e of M.eff.slotConflicts(list, m.names)) errs.push(`시간 겹침: ${slot} ${e}`);
  for (const o of d.occs) {
    const max = M.eff.periodsOn(m.engineSettings, o.date);
    if (o.period > max) errs.push(`교시 범위 밖: ${o.date} ${o.period}교시(그날 ${max}교시까지) 수업 ${o.lessonId}`);
  }
  for (const o of d.occs) {
    const absent = o.teacherId != null && M.eff.absenceAt(d.absences, o.teacherId, o.date, o.period);
    const shouldVacant = !!absent && o.status === "normal" && !o.eventOff;
    if (shouldVacant !== d.vacantKeys.has(o.key)) errs.push(`결원 표시 어긋남: ${o.key} ${o.date} ${o.period}교시`);
  }
  for (const e of d.events.filter((x: any) => x.cancelsLessons && !x.cancelledAt) as any[]) {
    for (const o of d.occs) {
      const target = e.scope === "all" || (e.scope === "grade" && o.classIds.some((c: number) => e.grades.includes(m.classById.get(c)?.grade))) || (e.scope === "class" && o.classIds.some((c: number) => e.classIds.includes(c)));
      const inTime = o.date >= e.dateFrom && o.date <= e.dateTo && (!e.periods.length || e.periods.includes(o.period)) && !(e.skips ?? []).some((s: any) => s.date === o.date && s.period === o.period);
      if (target && inTime && !o.eventOff) errs.push(`행사 시간인데 수업이 그대로: ${e.name} ${o.date} ${o.period}교시 수업 ${o.lessonId}`);
    }
  }
  // 오늘까지 결원이 남으면 안 된다(아침에 모두 채움)
  for (const v of d.vacancies) if (v.date <= now.date) errs.push(`채우지 않은 결원: ${v.date} ${v.period}교시 ${v.key}`);
  const abs = (await M.client.execute({ sql: "select id, teacher_id, date, period_from, period_to from absences where date between ? and ?", args: [dates[0], dates.at(-1)] })).rows;
  const seen = new Map<string, any[]>();
  for (const a of abs) seen.set(`${a.teacher_id}@${a.date}`, [...(seen.get(`${a.teacher_id}@${a.date}`) ?? []), a]);
  for (const [k, list] of seen)
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        if (Number(list[i].period_from) <= Number(list[j].period_to) && Number(list[j].period_from) <= Number(list[i].period_to)) errs.push(`복무 겹침: ${k}`);
  const open = (await M.client.execute("select id, ops from change_requests where status in ('pending','approved')")).rows;
  const held = new Map<string, number>();
  for (const q of open)
    for (const op of JSON.parse(String(q.ops))) {
      const k = `${op.lessonId}@${op.date}`;
      if (held.has(k)) errs.push(`신청 겹침: ${k} 를 신청 ${held.get(k)} 과 ${q.id} 가 함께 잡음`);
      held.set(k, Number(q.id));
      if (op.date < now.date && !op.targetDate) errs.push(`지난 수업 신청이 진행 중으로 남음: 신청 ${q.id} ${k}`);
    }
  const dup = (await M.client.execute("select lesson_id, date, count(*) n from lesson_overrides where active group by lesson_id, date having n > 1")).rows;
  for (const x of dup) errs.push(`변경 중복: 수업 ${x.lesson_id} ${x.date} 에 살아 있는 변경 ${x.n}개`);
  const orphan = (await M.client.execute("select count(*) n from absences a join change_bundles b on b.absence_batch_id = a.batch_id where b.status = 'cancelled'")).rows[0];
  if (Number(orphan.n)) errs.push(`취소된 교체의 복무가 남음: ${orphan.n}건`);
  return errs;
}

/** 그날 시간표 지문(그날 실제로 열린 수업). 그날에서 앞날로 옮겨 간 수업은 앞날 것이라 바뀌어도 된다 */
const fingerprints = new Map<string, string>();
function fingerprintOf(occs: any[], date: string) {
  return occs
    .filter((o) => o.date === date)
    .map((o) => `${o.key}>${o.date}/${o.period}:${o.teacherId}:${o.status}:${o.subjectId}:${o.roomId ?? ""}:${o.eventOff ?? ""}`)
    .sort()
    .join("|");
}
async function recordToday() {
  const d = await M.views.loadDays(range(D().addDays(now.date, -14), D().addDays(now.date, 14)));
  fingerprints.set(now.date, fingerprintOf(d.occs, now.date));
}
async function checkPast(dates: string[]) {
  if (!dates.length) return;
  const d = await M.views.loadDays(range(D().addDays(dates[0], -14), D().addDays(dates.at(-1)!, 14)));
  for (const x of dates) {
    const want = fingerprints.get(x);
    if (want == null) continue;
    const got = fingerprintOf(d.occs, x);
    if (got !== want) {
      const a = new Set(want.split("|"));
      const b = new Set(got.split("|"));
      problem("지난 시간표", `지난 날 시간표가 바뀜: ${x} 없어진 것 ${[...a].filter((s) => !b.has(s)).slice(0, 3).join(", ")} / 생긴 것 ${[...b].filter((s) => !a.has(s)).slice(0, 3).join(", ")}`);
      fingerprints.set(x, got); // 같은 문제를 날마다 다시 세지 않게
    }
  }
}

/** 학교 밖 보기 사본: 실명·복무·사유가 들어 있으면 안 된다 */
async function checkSnapshot() {
  const t0 = Date.now();
  const snap = await M.outside.buildSnapshotNow(new Date(`${now.date}T07:50:00+09:00`));
  const json = JSON.stringify(snap);
  const m = await M.data.getMaster();
  const leaks: string[] = [];
  for (const t of m.teachers) if (t.name.length >= 2 && json.includes(t.name)) leaks.push(`실명 ${t.name}`);
  for (const w of ["병가", "연가", "출장", "조퇴", "공가", "특별휴가", REASON]) if (json.includes(w)) leaks.push(`복무 '${w}'`);
  if (leaks.length) problem("학교 밖 보기", `사본에 들어가면 안 되는 것: ${[...new Set(leaks)].slice(0, 6).join(", ")}`);
  count("학교 밖 보기 사본 검사", !leaks.length, leaks[0]);
  void t0;
}

/** 대강 횟수(추천에 쓰는 달별 집계)와 시간표가 맞는지 */
async function checkSubstituteCounts() {
  const monthStart = `${now.date.slice(0, 7)}-01`;
  const [y, mo] = now.date.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
  const days = range(monthStart, monthEnd);
  if (!days.length) return;
  const counts: Map<number, number> = await M.data.substituteCounts(now.date);
  const d = await M.views.loadDays(range(D().addDays(monthStart, -14), D().addDays(monthEnd, 14)));
  const mine = new Map<number, number>();
  for (const o of d.occs) if (o.origDate >= monthStart && o.origDate <= monthEnd && o.teacherId != null && o.teacherId !== o.origTeacherId) mine.set(o.teacherId, (mine.get(o.teacherId) ?? 0) + 1);
  const diff: string[] = [];
  for (const t of new Set([...counts.keys(), ...mine.keys()])) if ((counts.get(t) ?? 0) !== (mine.get(t) ?? 0)) diff.push(`선생님 ${t}: 집계 ${counts.get(t) ?? 0} / 시간표 ${mine.get(t) ?? 0}`);
  if (diff.length) problem("대강 횟수", `달별 대강 집계가 시간표와 다름(${now.date.slice(0, 7)}): ${diff.slice(0, 4).join(", ")}`);
  count("대강 횟수 검사", !diff.length);
}

/** 바뀐 기록(결재용 표)의 '반영' 줄 수 = 살아 있는 변경 수 */
async function checkHistory(from: string, to: string) {
  const rep = await M.history.loadHistoryReport({ from, to, includeCancelled: false });
  const applied = rep.rows.filter((x: any) => x.status === "반영").length;
  const live = Number(
    (await M.client.execute({ sql: "select count(*) n from lesson_overrides o join change_bundles b on b.id = o.bundle_id where o.active and b.status != 'cancelled' and o.date between ? and ?", args: [from, to] })).rows[0].n,
  );
  if (applied !== live) problem("바뀐 기록", `기록의 반영 ${applied}줄 / 살아 있는 변경 ${live}개 (${from} ~ ${to})`);
  count("바뀐 기록 검사", applied === live);
}

/* ───────── 실행 ───────── */

describe("학기 시뮬레이션", () => {
  for (let k = 0; k < SEMESTERS; k++) {
    it(`${k + 1}학기`, async () => {
      now.sem = k;
      const { start, end } = semesterOf(k);
      const r = rng(SEED * 100_003 + k * 7919);
      const autoApply = k % 2 === 0;
      await M.client.execute({ sql: "update settings set term_start = ?, term_end = ?, auto_apply = ? where id = 1", args: [start, end, autoApply ? 1 : 0] });
      // 방학 중(학기 시작 1주 전)에 학기 계획
      setToday(D().addDays(start, -7));
      await semesterPlan(r, start, end);
      const days = range(start, end);
      const times: { d: string; ms: number }[] = [];
      const leaveAt = days[Math.floor(days.length * 0.3)];
      const returnAt = days[Math.max(0, days.length - 4)];
      for (const day of days) {
        setToday(day);
        const t0 = performance.now();
        const step = async (name: string, f: () => Promise<unknown>) => {
          const s0 = performance.now();
          try {
            await f();
          } catch (e) {
            problem(name, `오류로 멈춤: ${(e as Error).message?.slice(0, 300)}`);
          }
          const ms = performance.now() - s0;
          const t = stepMs.get(name) ?? { n: 0, ms: 0, max: 0 };
          stepMs.set(name, { n: t.n + 1, ms: t.ms + ms, max: Math.max(t.max, ms) });
        };
        await step("지난 신청 정리", () => M.requests.expirePastRequests());
        await step("아침 병가", () => morningSick(r));
        await step("아침 대강", () => coverVacancies(r, now.date, "아침 대강"));
        if (r.chance(0.3)) await step("미리 대강", () => coverVacancies(r, schoolDays(D().addDays(now.date, 1), 2).at(-1)!, "미리 대강"));
        await step("미리 잡힌 복무", () => plannedAbsence(r, end));
        for (let i = r.int(0, 3); i > 0; i--) await step("교체 신청", () => ordinaryRequest(r));
        if (r.chance(0.35)) await step("교체 화면", () => boardChain(r, r.chance(0.3)));
        if (r.chance(0.12)) await step("동시 신청", () => concurrentRequests(r));
        await step("신청 처리", () => adminInbox(r, autoApply));
        if (r.chance(0.15)) await step("교체 취소", () => cancelFuture(r));
        if (r.chance(0.12)) await step("복무 고치기", () => editFutureAbsence(r));
        if (r.chance(0.08)) await step("행사", () => randomEvent(r, end));
        if (r.chance(0.05)) await step("행사 취소", () => eventCancelOrSkip(r));
        if (r.chance(0.02)) await step("요일 바꾸기", () => dayPlan(r));
        if (r.chance(0.1)) await step("거절돼야 할 시도", () => forbidden(r));
        if (day === leaveAt && days.length >= 15) await step("휴직", () => longLeave(r));
        if (day === returnAt) await step("복직", () => leaveReturn());
        // 하루 끝: 그날 생긴 결원도 채운다(오후 조퇴 등)
        await step("하루 끝 대강", () => coverVacancies(r, now.date, "하루 끝 대강"));
        const ms = Math.round(performance.now() - t0);
        times.push({ d: day, ms });
        // 검사
        for (const e of await checkInvariants(windowDates())) problem("하루 끝 검사", e);
        await recordToday();
        if (D().weekdayOf(day) === 5 || day === end) {
          await checkPast(range(D().addDays(day, -20), D().addDays(day, -1)));
          await checkSnapshot();
          await checkSubstituteCounts();
          await checkHistory(D().addDays(day, -30), D().addDays(day, 30));
        }
      }
      // 학기 끝: 학기 전체 지난 시간표·기록·DB
      setToday(D().addDays(end, 3));
      for (let i = 0; i < days.length; i += 10) await checkPast(days.slice(i, i + 10));
      await checkHistory(start, end);
      const ic = String((await M.client.execute("pragma integrity_check")).rows[0][0]);
      if (ic !== "ok") problem("DB", `DB 손상: ${ic}`);
      const fk = (await M.client.execute("pragma foreign_key_check")).rows;
      if (fk.length) problem("DB", `외래키 끊김 ${fk.length}건`);
      const n = async (t: string) => Number((await M.client.execute(`select count(*) n from ${t}`)).rows[0].n);
      const slow = times.reduce((a, b) => (b.ms > a.ms ? b : a), times[0]);
      semStats.push({
        sem: k,
        from: start,
        to: end,
        days: days.length,
        avgMs: Math.round(times.reduce((s, x) => s + x.ms, 0) / times.length),
        maxMs: slow.ms,
        maxDay: slow.d,
        dbMB: Math.round((fs.statSync(process.env.DB_FILE!).size / 1048576) * 10) / 10,
        bundles: await n("change_bundles"),
        requests: await n("change_requests"),
        absences: await n("absences"),
      });
      const mine = problems.filter((p) => p.sem === k);
      expect(mine.map((p) => `${p.date} ${p.op}: ${p.detail}`)).toEqual([]);
    }, 7_200_000);
  }
});
