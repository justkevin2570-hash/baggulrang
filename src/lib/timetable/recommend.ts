import { schoolDaysOfWeek, addDays, weekStart } from "./dates";
import { canCoverDept } from "./departments";
import {
  absenceAt,
  applyOps,
  buildOccurrences,
  indexBySlot,
  periodsOn,
  teacherDayStats,
  validateOps,
  type ValidationContext,
} from "./effective";
import { type BaseLesson, type Occurrence, type Op, slotKey } from "./types";
import { isFixedSet } from "./sets";

export type CandidateKind = "swap" | "cycle" | "move" | "substitute" | "self_study";

export interface Candidate {
  kind: CandidateKind;
  score: number;
  ops: Op[];
  /** 좋은 점 */
  merits: string[];
  /** 주의할 점(반드시 지킬 조건은 이미 통과함) */
  warnings: string[];
  /** 화면 표시용: 이동하는 수업들(고리 순서) */
  moves: { occ: Occurrence; to: { date: string; period: number } }[];
  substituteTeacherId?: number;
}

export interface RecommendContext extends ValidationContext {
  /** 이번 달 교사별 대강 횟수 */
  substituteCounts: Map<number, number>;
  activeTeacherIds: number[];
  /** 교사별 교과(군). 주면 대강은 담당 교사와 같은 교과 교사만 후보로 낸다. */
  departments?: Map<number, string | null>;
}

export interface RecommendOptions {
  /** 맞교환 탐색 범위: 같은 주(기본) + 다음 주 */
  includeNextWeek?: boolean;
  limit?: number;
}

/** 교체 고리에 한 번에 넣을 수 있는 수업 수: 1:1(2) ~ 1:1:1:1(4) */
export const MAX_CHAIN = 4;

/**
 * 비게 된 수업(target)에 대한 교체·대강 후보를 점수순으로 돌려준다.
 *
 * - 맞교환(1:1): 대상 수업과 같은 학급의 다른 시간 수업이 서로 시간을 바꾼다.
 * - 순환 교체(1:1:1, 1:1:1:1): 1:1로는 막히지만 선생님 3~4명이 같은 학급 수업 시간을
 *   한 바퀴 돌리면 되는 경우. ① 수업 → ② 시간, ② 수업 → ③ 시간, … 마지막 수업 → ① 시간.
 * - 세트수업(이동수업 묶음)은 시간을 옮기지 않는다: 대상이 세트면 대강·자습만,
 *   교체 상대 시간에 세트 수업이 있으면 그 시간은 후보에서 뺀다.
 */
export function recommend(ctx: RecommendContext, target: { lessonId: number; origDate: string }, opts: RecommendOptions = {}): Candidate[] {
  const now = ctx.now;

  // 탐색할 날짜: 대상 수업의 주(월~금) (+ 다음 주)
  const targetWeek = schoolDaysOfWeek(target.origDate);
  let windowDates = [...targetWeek];
  if (opts.includeNextWeek ?? true) windowDates.push(...schoolDaysOfWeek(addDays(weekStart(target.origDate), 7)));
  // 대상 날짜가 옮겨진 수업일 수도 있으므로 전체 범위로 계산
  const occs = buildOccurrences(ctx.lessons, ctx.overrides, windowDates);
  const t = occs.find((o) => o.lessonId === target.lessonId && o.origDate === target.origDate);
  if (!t) return [];
  if (t.overrideId) return []; // 이미 변경된 수업
  windowDates = windowDates.filter((d) => !now || d >= now.date);

  const lessonMap = new Map(ctx.lessons.map((l) => [l.id, l]));
  const bySlot = indexBySlot(occs);
  const s1 = slotKey(t.date, t.period);
  const absentTeacher = t.teacherId;
  const teachesSubject = new Map<number, Set<number>>(); // teacher -> subjects
  const teachesClass = new Map<number, Set<number>>(); // teacher -> classes
  for (const l of ctx.lessons) {
    (teachesSubject.get(l.teacherId) ?? teachesSubject.set(l.teacherId, new Set()).get(l.teacherId)!).add(l.subjectId);
    const set = teachesClass.get(l.teacherId) ?? teachesClass.set(l.teacherId, new Set()).get(l.teacherId)!;
    l.classIds.forEach((c) => set.add(c));
  }

  const candidates: Candidate[] = [];
  const chainCtx = { ctx, occs, lessonMap, targetWeek, targetDate: t.date, skipTeacher: absentTeacher };

  // 세트수업은 시간을 옮기지 않으므로 맞교환·시간 이동·순환 교체는 일반 수업일 때만
  if (!isFixedSet(t)) {
    /* ── 1. 맞교환(1:1) / 시간 이동 ── */
    for (const d2 of windowDates) {
      const nPeriods = periodsOn(ctx.settings, d2);
      for (let p2 = 1; p2 <= nPeriods; p2++) {
        const s2 = slotKey(d2, p2);
        if (s2 === s1) continue;
        if (now && d2 === now.date && p2 < now.period) continue;
        const there = classLessonsAt(bySlot, s2, t.classIds);

        if (there.length === 0) {
          // 학급이 비어 있는 시간으로 옮기기
          const ops: Op[] = [{ lessonId: t.lessonId, date: t.origDate, targetDate: d2, targetPeriod: p2 }];
          normalizeOps(ops, lessonMap);
          if (validateOps(ctx, ops, occs).length) continue;
          const after = applyOps(occs, ops, lessonMap).occs;
          const { merits, warnings, bonus } = proximity([t.date, d2], t.date, targetWeek);
          const burden = assessBurden(ctx, after, [t], [t.date, d2], t.date, new Set(t.classIds), absentTeacher);
          candidates.push({
            kind: "move",
            score: 55 + bonus - burden.penalty,
            ops,
            merits,
            warnings: [...new Set([...warnings, "학급이 비어 있는 시간으로 수업을 옮김", ...burden.warnings])],
            moves: [{ occ: t, to: { date: d2, period: p2 } }],
          });
          continue;
        }
        if (there.length !== 1) continue;
        const ev = evaluateChain(chainCtx, [t, there[0]]);
        if (!ev.ok) continue;
        candidates.push({ kind: "swap", score: 70 + ev.bonus - ev.penalty, ops: ev.ops, merits: ev.merits, warnings: ev.warnings, moves: ev.moves });
      }
    }

    /* ── 2. 순환 교체(1:1:1 · 1:1:1:1) ── */
    candidates.push(...cycleCandidates(chainCtx, { bySlot, t, windowDates }));
  }

  /* ── 3. 대강 ── */
  const busy = new Set((bySlot.get(s1) ?? []).map((o) => o.teacherId).filter((x): x is number => x != null));
  for (const tid of ctx.activeTeacherIds) {
    if (tid === absentTeacher || busy.has(tid)) continue;
    if (absenceAt(ctx.absences, tid, t.date, t.period)) continue;
    if (ctx.departments && !sameDepartment(ctx.departments, tid, t.teacherId)) continue;
    const ops: Op[] = [{ lessonId: t.lessonId, date: t.origDate, teacherId: tid }];
    if (validateOps(ctx, ops, occs).length) continue;

    const merits: string[] = [];
    const warnings: string[] = [];
    let score = 50;
    if (teachesSubject.get(tid)?.has(t.subjectId)) {
      score += 15;
      merits.push(`같은 과목(${ctx.names.subject(t.subjectId)}) 교사`);
    }
    if (t.classIds.some((c) => teachesClass.get(tid)?.has(c))) {
      score += 5;
      merits.push("이 학급을 가르치는 선생님");
    }
    const cnt = ctx.substituteCounts.get(tid) ?? 0;
    score -= cnt * 4;
    if (cnt > 0) warnings.push(`이번 달 대강 ${cnt}회`);
    else merits.push("이번 달 대강 없음");
    const after = applyOps(occs, ops, lessonMap).occs;
    const st = teacherDayStats(after, tid, t.date);
    if (st.count > ctx.settings.maxDailyLessons) {
      score -= 10;
      warnings.push(`당일 수업 ${st.count}시간`);
    }
    if (st.maxRun > ctx.settings.maxConsecutiveLessons) {
      score -= 8;
      warnings.push(`${st.maxRun}시간 연속 수업`);
    }
    if (st.count <= 2) score += 3;
    candidates.push({ kind: "substitute", score, ops, merits, warnings, moves: [], substituteTeacherId: tid });
  }

  /* ── 4. 자습 ── */
  candidates.push({
    kind: "self_study",
    score: 5,
    ops: [{ lessonId: t.lessonId, date: t.origDate, status: "self_study", teacherId: null }],
    merits: [],
    warnings: ["수업이 비게 됨"],
    moves: [],
  });

  candidates.sort((a, b) => b.score - a.score);
  return opts.limit ? candidates.slice(0, opts.limit) : candidates;
}

/* ───────────── 교체 고리(1:1 · 1:1:1 · 1:1:1:1) ───────────── */

export interface ChainContext {
  ctx: ValidationContext & { settings: RecommendContext["settings"] };
  occs: Occurrence[];
  lessonMap: Map<number, BaseLesson>;
  /** 대상 수업의 주(같은 주 안 교체 판단용) */
  targetWeek: string[];
  /** 대상 수업 날짜("당일" 표현용) */
  targetDate: string;
  /** 하루 부담을 따지지 않을 교사(복무로 빠지는 교사) */
  skipTeacher: number | null;
}

export type ChainEvaluation = {
  ok: boolean;
  /** 반드시 지킬 조건을 어긴 이유(있으면 확정 불가) */
  errors: string[];
  kind: "swap" | "cycle";
  ops: Op[];
  moves: Candidate["moves"];
  merits: string[];
  /** 확정은 되지만 주의할 점 */
  warnings: string[];
  /** 같은 날·같은 주 가산 */
  bonus: number;
  /** 하루 부담 등 감점 */
  penalty: number;
};

/**
 * 고른 수업들을 순서대로 고리로 돌릴 때의 모양 검사.
 * 시간표 조건(겹침·복무 등)은 validateOps 가 따로 본다.
 */
export function chainShapeErrors(picks: Occurrence[]): string[] {
  if (picks.length < 2) return ["바꿀 수업을 하나 이상 더 고르세요."];
  if (picks.length > MAX_CHAIN) return [`한 번에 ${MAX_CHAIN}개 수업(1:1:1:1)까지 돌릴 수 있습니다.`];
  const errors: string[] = [];
  if (new Set(picks.map((o) => o.key)).size < picks.length) errors.push("같은 수업을 두 번 고를 수 없습니다.");
  if (picks.some(isFixedSet)) errors.push("세트수업은 시간을 옮길 수 없습니다(대강·자습만 가능).");
  if (picks.some((o) => o.overrideId)) errors.push("이미 변경된 수업이 들어 있습니다. 신청·기록 메뉴에서 기존 변경을 먼저 취소하세요.");
  const cls = (o: Occurrence) => [...o.classIds].sort((a, b) => a - b).join(",");
  if (picks.some((o) => cls(o) !== cls(picks[0]))) errors.push("같은 학급 수업끼리만 바꿀 수 있습니다.");
  for (let i = 0; i < picks.length; i++) {
    const a = picks[i];
    const b = picks[(i + 1) % picks.length];
    if (a.date === b.date && a.period === b.period) errors.push("같은 시간에 있는 수업끼리는 돌릴 수 없습니다.");
    if (sameLesson(a, b)) errors.push(`${a.period}교시와 ${b.period}교시는 같은 선생님·과목 수업이라 바꿔도 달라지는 것이 없습니다.`);
  }
  return [...new Set(errors)];
}

/** 고른 수업 순서 → 변경 작업. ① 수업 → ② 시간, ② 수업 → ③ 시간, … 마지막 수업 → ① 시간 */
export function chainOps(picks: Occurrence[], lessonMap: Map<number, BaseLesson>): { ops: Op[]; moves: Candidate["moves"] } {
  const ops: Op[] = [];
  const moves: Candidate["moves"] = [];
  picks.forEach((o, i) => {
    const next = picks[(i + 1) % picks.length];
    const to = { date: next.date, period: next.period };
    ops.push({ lessonId: o.lessonId, date: o.origDate, targetDate: to.date, targetPeriod: to.period });
    moves.push({ occ: o, to });
  });
  normalizeOps(ops, lessonMap);
  return { ops, moves };
}

/** 교체 고리를 검사하고(확정 가능 여부·이유) 주의할 점과 점수 재료를 계산한다. 추천과 직접 교체가 함께 쓴다. */
export function evaluateChain(c: ChainContext, picks: Occurrence[]): ChainEvaluation {
  const kind = picks.length <= 2 ? "swap" : "cycle";
  const shape = chainShapeErrors(picks);
  const { ops, moves } = picks.length >= 2 ? chainOps(picks, c.lessonMap) : { ops: [], moves: [] };
  const empty = { kind, ops, moves, merits: [], warnings: [], bonus: 0, penalty: 0 } as const;
  if (shape.length) return { ...empty, ok: false, errors: shape, merits: [], warnings: [] };
  const errors = validateOps(c.ctx, ops, c.occs);
  if (errors.length) return { ...empty, ok: false, errors, merits: [], warnings: [] };

  const after = applyOps(c.occs, ops, c.lessonMap).occs;
  const dates = picks.map((o) => o.date);
  const { merits, warnings, bonus } = proximity(dates, c.targetDate, c.targetWeek);
  let penalty = 0;
  if (picks.length > 2) {
    penalty += 10 * (picks.length - 2); // 관련 교사가 많을수록 1:1보다 뒤로
    warnings.push(`선생님 ${new Set(picks.map((o) => o.teacherId)).size}명이 함께 바뀜`);
  }
  const burden = assessBurden(c.ctx as RecommendContext, after, picks, dates, c.targetDate, new Set(picks[0].classIds), c.skipTeacher);
  penalty += burden.penalty;
  return { ok: true, errors: [], kind, ops, moves, merits, warnings: [...new Set([...warnings, ...burden.warnings])], bonus, penalty };
}

/** 같은 날·같은 주·다음 주 판단 */
function proximity(dates: string[], targetDate: string, targetWeek: string[]) {
  const merits: string[] = [];
  const warnings: string[] = [];
  let bonus = 0;
  if (dates.every((d) => d === targetDate)) {
    bonus = 15;
    merits.push("같은 날 안에서 교체");
  } else if (dates.every((d) => targetWeek.includes(d))) {
    bonus = 5;
    merits.push("같은 주 안에서 교체");
  } else {
    warnings.push("다음 주로 넘어가는 교체");
  }
  return { merits, warnings, bonus };
}

/** 기본 시간으로 돌아가는 이동은 target 없음으로 정리 */
function normalizeOps(ops: Op[], lessonMap: Map<number, BaseLesson>) {
  for (const op of ops) {
    const l = lessonMap.get(op.lessonId)!;
    if (op.targetDate === op.date && op.targetPeriod === l.period) {
      op.targetDate = null;
      op.targetPeriod = null;
    }
  }
}

/** 그 시간에 해당 학급이 듣는 수업들 */
function classLessonsAt(bySlot: Map<string, Occurrence[]>, slot: string, classIds: number[]) {
  return (bySlot.get(slot) ?? []).filter((o) => o.classIds.some((c) => classIds.includes(c)));
}

/** 교사·과목·학급이 모두 같은 수업: 서로 바꿔도 달라지는 것이 없다 */
function sameLesson(a: Occurrence, b: Occurrence) {
  return a.teacherId === b.teacherId && a.subjectId === b.subjectId && a.classIds.length === b.classIds.length && a.classIds.every((c) => b.classIds.includes(c));
}

/** 두 교사가 서로 대강할 수 있는 교과인지(같은 교과, 또는 사회 쪽끼리·과학 쪽끼리). 교과가 비어 있으면 아니다. */
export function sameDepartment(departments: Map<number, string | null>, a: number | null, b: number | null) {
  if (a == null || b == null) return false;
  return canCoverDept(departments.get(a), departments.get(b));
}

/** 수업을 옮긴 뒤 관련 교사의 하루 부담과 같은 과목 하루 2회를 점수에 반영한다. */
function assessBurden(
  ctx: RecommendContext,
  after: Occurrence[],
  moved: Occurrence[],
  dates: string[],
  targetDate: string,
  classes: Set<number>,
  skipTeacher: number | null,
): { penalty: number; warnings: string[] } {
  let penalty = 0;
  const warnings: string[] = [];
  const days = [...new Set(dates)];
  const involved = new Set<number>();
  moved.forEach((o) => o.teacherId != null && involved.add(o.teacherId));
  for (const tid of involved) {
    if (tid === skipTeacher) continue;
    for (const d of days) {
      const st = teacherDayStats(after, tid, d);
      if (st.count > ctx.settings.maxDailyLessons) {
        penalty += 8;
        warnings.push(`${ctx.names.teacher(tid)} 선생님 ${d === targetDate ? "당일" : "그날"} 수업 ${st.count}시간`);
      }
      if (st.maxRun > ctx.settings.maxConsecutiveLessons) {
        penalty += 6;
        warnings.push(`${ctx.names.teacher(tid)} 선생님 ${st.maxRun}시간 연속 수업`);
      }
    }
  }
  for (const d of days) {
    for (const c of classes) {
      const subjects = after.filter((o) => o.date === d && o.status !== "cancel" && o.classIds.includes(c) && !o.groupName).map((o) => o.subjectId);
      const dup = subjects.find((s, i) => subjects.indexOf(s) !== i);
      if (dup != null) {
        penalty += 4;
        warnings.push(`${ctx.names.classes([c])} 하루에 ${ctx.names.subject(dup)} 2회`);
      }
    }
  }
  return { penalty, warnings };
}

/** 한 번 추천에서 순환 교체를 끝까지 검사하는 횟수 상한(4자 교환은 경우의 수가 많다) */
const CYCLE_VALIDATION_BUDGET = 4000;
/** 순환 교체 후보는 점수 높은 순으로 이만큼만 낸다 */
const MAX_CYCLE_CANDIDATES = 15;

/**
 * 순환 교체 후보. 대상 수업 → s2 → s3 (→ s4) → 대상 시간으로 같은 학급 수업을 한 칸씩 돌린다.
 * 세트 수업이 있는 시간은 고리에 넣지 않는다. 4자 교환의 마지막 시간은 같은 주 안에서만 찾는다.
 */
function cycleCandidates(c: ChainContext, w: { bySlot: Map<string, Occurrence[]>; t: Occurrence; windowDates: string[] }): Candidate[] {
  const { bySlot, t, windowDates } = w;
  const now = c.ctx.now;
  const s1 = slotKey(t.date, t.period);
  const dateSet = new Set(windowDates);
  const rank = (d: string) => (d === t.date ? 0 : c.targetWeek.includes(d) ? 1 : 2);

  // 고리에 넣을 수 있는 수업: 같은 학급, 일반 수업 1개만 있는 시간, 바뀌지 않음, 지나지 않음
  const pool = [...new Set(c.occs.filter((o) => dateSet.has(o.date) && o.classIds.some((x) => t.classIds.includes(x))).map((o) => slotKey(o.date, o.period)))]
    .filter((s) => s !== s1)
    .map((s) => classLessonsAt(bySlot, s, t.classIds))
    .filter((g) => g.length === 1 && !isFixedSet(g[0]) && !g[0].overrideId)
    .map((g) => g[0])
    .filter((o) => !(now && (o.date < now.date || (o.date === now.date && o.period < now.period))))
    .sort((a, b) => rank(a.date) - rank(b.date) || a.date.localeCompare(b.date) || a.period - b.period);

  // o 의 교사가 to 수업 시간으로 갈 수 있는가(to 수업은 그 시간을 떠난다)
  const canGo = (o: Occurrence, to: Occurrence) => {
    if (o.teacherId == null) return true;
    if ((bySlot.get(slotKey(to.date, to.period)) ?? []).some((x) => x.teacherId === o.teacherId && x.key !== to.key)) return false;
    return !absenceAt(c.ctx.absences, o.teacherId, to.date, to.period);
  };

  const found: Candidate[] = [];
  let budget = CYCLE_VALIDATION_BUDGET;
  const path: Occurrence[] = [t];
  const extend = () => {
    for (const o of pool) {
      if (budget <= 0) return;
      if (path.includes(o)) continue;
      if (path.length === 3 && !c.targetWeek.includes(o.date)) continue;
      if (!canGo(path[path.length - 1], o)) continue;
      path.push(o);
      if (path.length >= 3 && canGo(o, t)) {
        budget--;
        const ev = evaluateChain(c, [...path]);
        if (ev.ok) found.push({ kind: "cycle", score: 70 + ev.bonus - ev.penalty, ops: ev.ops, merits: ev.merits, warnings: ev.warnings, moves: ev.moves });
      }
      if (path.length < MAX_CHAIN) extend();
      path.pop();
    }
  };
  extend();

  return found.sort((a, b) => b.score - a.score).slice(0, MAX_CYCLE_CANDIDATES);
}
