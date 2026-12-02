import { lessonWeekday, weekdayOf } from "./dates";
import { cancellingEventAt, type SchoolEvent } from "./events";
import {
  type Absence,
  type BaseLesson,
  type EngineSettings,
  type Names,
  type Occurrence,
  type Op,
  type Override,
  occKey,
  slotKey,
} from "./types";

/** 기본 수업 + 덮어쓰기(변경) 1건으로 실제 수업 1회를 만든다. */
function makeOccurrence(lesson: BaseLesson, origDate: string, ov?: Pick<Override, "targetDate" | "targetPeriod" | "teacherId" | "status" | "subjectId" | "roomId" | "removed"> & { id?: number; bundleId?: number }): Occurrence {
  const moved = !!ov && (ov.targetDate != null || ov.targetPeriod != null);
  const status = ov?.status ?? "normal";
  const substituted = !!ov && status === "normal" && ov.teacherId != null && ov.teacherId !== lesson.teacherId;
  let teacherId: number | null = lesson.teacherId;
  if (ov) {
    if (status === "self_study") teacherId = ov.teacherId ?? null;
    else if (ov.teacherId != null) teacherId = ov.teacherId;
  }
  return {
    key: occKey(lesson.id, origDate),
    lessonId: lesson.id,
    origDate,
    origPeriod: lesson.period,
    origTeacherId: lesson.teacherId,
    date: moved ? (ov!.targetDate ?? origDate) : origDate,
    period: moved ? (ov!.targetPeriod ?? lesson.period) : lesson.period,
    teacherId,
    subjectId: ov?.subjectId ?? lesson.subjectId,
    roomId: ov?.roomId ?? lesson.roomId,
    groupName: lesson.groupName,
    classIds: lesson.classIds,
    status,
    moved,
    substituted,
    overrideId: ov?.id,
    bundleId: ov?.bundleId,
    ...((ov?.subjectId != null && ov.subjectId !== lesson.subjectId) || (ov?.roomId != null && ov.roomId !== lesson.roomId) ? { edited: true } : {}),
    ...(ov?.removed && status === "cancel" ? { removed: true } : {}),
  };
}

/** 그 날짜에 있는 수업인가(시간표가 바뀌어 끝났거나 아직 시작 전이면 아님) */
export function lessonOn(l: Pick<BaseLesson, "validFrom" | "validTo">, date: string): boolean {
  return (!l.validFrom || date >= l.validFrom) && (!l.validTo || date <= l.validTo);
}

/**
 * 주어진 날짜들에 실제로 진행되는 수업 목록.
 * 다른 날짜에서 옮겨 온 수업도 포함하고, 다른 날짜로 옮겨 간 수업은 뺀다.
 */
export function buildOccurrences(lessons: BaseLesson[], overrides: Override[], dates: string[]): Occurrence[] {
  const dateSet = new Set(dates);
  const lessonById = new Map(lessons.map((l) => [l.id, l]));
  const ovByKey = new Map(overrides.map((o) => [occKey(o.lessonId, o.date), o]));
  const byWeekday = new Map<number, BaseLesson[]>();
  for (const l of lessons) {
    const arr = byWeekday.get(l.weekday) ?? [];
    arr.push(l);
    byWeekday.set(l.weekday, arr);
  }

  const out: Occurrence[] = [];
  for (const date of dates) {
    for (const l of byWeekday.get(lessonWeekday(date)) ?? []) {
      if (!lessonOn(l, date)) continue;
      const occ = makeOccurrence(l, date, ovByKey.get(occKey(l.id, date)));
      if (dateSet.has(occ.date)) out.push(occ);
    }
  }
  // 범위 밖 날짜에서 범위 안으로 옮겨 온 수업
  for (const ov of overrides) {
    if (dateSet.has(ov.date) || !ov.targetDate || !dateSet.has(ov.targetDate)) continue;
    const l = lessonById.get(ov.lessonId);
    if (l && lessonWeekday(ov.date) === l.weekday && lessonOn(l, ov.date)) out.push(makeOccurrence(l, ov.date, ov));
  }
  return out;
}

/** 아직 저장되지 않은 변경(ops)을 적용한 결과. 해당 수업 1회가 occs 안에 있어야 한다. */
export function applyOps(occs: Occurrence[], ops: Op[], lessons: Map<number, BaseLesson>): { occs: Occurrence[]; changed: Occurrence[]; missing: Op[] } {
  const opByKey = new Map(ops.map((op) => [occKey(op.lessonId, op.date), op]));
  const changed: Occurrence[] = [];
  const found = new Set<string>();
  const result = occs.map((o) => {
    const op = opByKey.get(o.key);
    if (!op) return o;
    found.add(o.key);
    const lesson = lessons.get(o.lessonId)!;
    const n = makeOccurrence(lesson, o.origDate, {
      targetDate: op.targetDate ?? null,
      targetPeriod: op.targetPeriod ?? null,
      teacherId: op.teacherId ?? null,
      status: op.status ?? "normal",
      subjectId: op.subjectId ?? null,
      roomId: op.roomId ?? null,
      removed: op.removed,
    });
    if ((o.overrideId != null && o.overrideId > 0) || o.hadOverride) n.hadOverride = true;
    changed.push(n);
    return n;
  });
  return { occs: result, changed, missing: ops.filter((op) => !found.has(occKey(op.lessonId, op.date))) };
}

export function indexBySlot(occs: Occurrence[]): Map<string, Occurrence[]> {
  const m = new Map<string, Occurrence[]>();
  for (const o of occs) {
    if (o.status === "cancel") continue;
    const k = slotKey(o.date, o.period);
    const arr = m.get(k) ?? [];
    arr.push(o);
    m.set(k, arr);
  }
  return m;
}

export function absenceAt(absences: Absence[], teacherId: number, date: string, period: number): Absence | undefined {
  return absences.find((a) => a.teacherId === teacherId && a.date === date && period >= a.periodFrom && period <= a.periodTo);
}

/** 복무로 수업할 교사가 없는(처리되지 않은) 수업 */
export function findVacancies(occs: Occurrence[], absences: Absence[]): Occurrence[] {
  return occs
    // 행사로 빠진 수업은 처리할 필요가 없다
    .filter((o) => o.status === "normal" && !o.eventOff && o.teacherId != null && absenceAt(absences, o.teacherId, o.date, o.period))
    .sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
}

/** 한 시간(slot)에 있는 수업끼리의 충돌: 교사·학급·특별실 중복 */
export function slotConflicts(slotOccs: Occurrence[], names: Names): string[] {
  const errors: string[] = [];
  const live = slotOccs.filter((o) => o.status !== "cancel");

  const byTeacher = new Map<number, number>();
  for (const o of live) if (o.teacherId != null) byTeacher.set(o.teacherId, (byTeacher.get(o.teacherId) ?? 0) + 1);
  for (const [t, n] of byTeacher) if (n > 1) errors.push(`${names.teacher(t)} 선생님이 같은 시간에 수업 ${n}개`);

  const byClass = new Map<number, Occurrence[]>();
  for (const o of live) for (const c of o.classIds) byClass.set(c, [...(byClass.get(c) ?? []), o]);
  for (const [c, list] of byClass) {
    if (list.length < 2) continue;
    const g = list[0].groupName;
    const sameGroup = g != null && list.every((o) => o.groupName === g);
    if (!sameGroup) errors.push(`${names.classes([c])} 학급에 같은 시간 수업 ${list.length}개`);
  }

  // 같은 묶음(코티칭·세트)이 한 특별실을 함께 쓰는 것은 겹침이 아니다
  const byRoom = new Map<number, Occurrence[]>();
  for (const o of live) if (o.roomId != null) byRoom.set(o.roomId, [...(byRoom.get(o.roomId) ?? []), o]);
  for (const [, list] of byRoom) {
    if (list.length < 2) continue;
    const g = list[0].groupName;
    if (!(g != null && list.every((o) => o.groupName === g))) errors.push(`특별실이 같은 시간에 ${list.length}개 수업에 배정됨`);
  }
  return errors;
}

/** 한 주에서 가장 많은 교시 수: 관리자가 허용하면 그날 교시가 없는 시간(예: 금요일 7교시)에도 옮길 수 있다 */
export function maxPeriods(settings: EngineSettings): number {
  return Math.max(0, ...settings.periodsPerDay);
}

export function periodsOn(settings: EngineSettings, date: string): number {
  const wd = lessonWeekday(date);
  return wd >= 1 && wd <= 5 ? (settings.periodsPerDay[wd - 1] ?? 0) : 0;
}

/** 교체로 수업을 넣을 수 있는 그날의 마지막 교시(허용하면 한 주 최대 교시까지) */
export function lastMovablePeriod(settings: EngineSettings, date: string): number {
  return settings.allowExtraSlots ? maxPeriods(settings) : periodsOn(settings, date);
}

const ALLOW_HINT = "필요하면 관리자에게 요청하세요.";

/** 교사의 하루 수업 수와 최대 연속 수업 수 */
export function teacherDayStats(occs: Occurrence[], teacherId: number, date: string): { count: number; maxRun: number } {
  const periods = new Set(occs.filter((o) => o.teacherId === teacherId && o.date === date && o.status !== "cancel").map((o) => o.period));
  let maxRun = 0;
  let run = 0;
  const max = periods.size ? Math.max(...periods) : 0;
  for (let p = 1; p <= max; p++) {
    run = periods.has(p) ? run + 1 : 0;
    maxRun = Math.max(maxRun, run);
  }
  return { count: periods.size, maxRun };
}

export interface ValidationContext {
  lessons: BaseLesson[];
  overrides: Override[];
  absences: Absence[];
  settings: EngineSettings;
  names: Names;
  /** 이 날짜·교시 이전으로는 옮길 수 없다 */
  now?: { date: string; period: number };
  /** 행사('수업 하지 않음'인 것만 검사에 쓰임)와 학급 → 학년 */
  events?: SchoolEvent[];
  gradeOf?: (classId: number) => number | undefined;
}

/**
 * 변경안(ops)이 반드시 지켜야 할 조건을 만족하는지 검사한다.
 * 저장하기 직전과 추천 후보를 만들 때 모두 사용한다.
 */
export function validateOps(ctx: ValidationContext, ops: Op[], baseOccs?: Occurrence[]): string[] {
  const errors: string[] = [];
  if (ops.length === 0) return ["변경 내용이 없습니다."];
  const lessonMap = new Map(ctx.lessons.map((l) => [l.id, l]));
  // 이미 바뀐 수업도 다시 바꿀 수 있다(확정하면 이전 변경을 끄고 '다시 바뀜'으로 기록). 지금 자리는 그 변경을 따른다
  const existing = new Map(ctx.overrides.map((o) => [occKey(o.lessonId, o.date), o]));
  const seen = new Set<string>();
  const curDates = new Set<string>();

  for (const op of ops) {
    const k = occKey(op.lessonId, op.date);
    const lesson = lessonMap.get(op.lessonId);
    if (!lesson) {
      errors.push("존재하지 않는 수업입니다.");
      continue;
    }
    if (lessonWeekday(op.date) !== lesson.weekday) errors.push("수업 날짜의 요일이 기본 시간표와 다릅니다(요일 바꾸기가 바뀌었을 수 있습니다). 새로고침해 주세요.");
    else if (!lessonOn(lesson, op.date)) errors.push("그 날짜에는 없는 수업입니다(기본 시간표가 바뀌었습니다). 새로고침해 주세요.");
    if (seen.has(k)) errors.push("같은 수업을 두 번 변경할 수 없습니다.");
    seen.add(k);
    const ov = existing.get(k);
    const curDate = ov?.targetDate ?? op.date;
    const curPeriod = ov?.targetPeriod ?? lesson.period;
    if (ov?.targetDate) curDates.add(ov.targetDate);
    // 이미 지난 수업은 바꿀 수 없다(관리자 수업 편집은 now 없이 검사해 지난 수업도 고친다). 옮겨 둔 수업은 지금 자리로 본다
    if (ctx.now && (curDate < ctx.now.date || (curDate === ctx.now.date && curPeriod < ctx.now.period))) errors.push("이미 지난 수업은 바꿀 수 없습니다.");
    if (op.targetDate || op.targetPeriod) {
      const td = op.targetDate ?? op.date;
      const tp = op.targetPeriod ?? lesson.period;
      // 그날 없는 교시(예: 금요일 7교시)는 관리자가 허용했을 때만, 한 주 최대 교시까지
      if (tp < 1 || tp > maxPeriods(ctx.settings) || weekdayOf(td) < 1 || weekdayOf(td) > 5) errors.push("옮길 교시가 교시 범위를 벗어납니다.");
      else if (tp > lastMovablePeriod(ctx.settings, td)) errors.push(`그 시간은 수업이 없는 교시입니다. ${ALLOW_HINT}`);
      if (ctx.now && (td < ctx.now.date || (td === ctx.now.date && tp < ctx.now.period))) errors.push("이미 지난 시간으로는 옮길 수 없습니다.");
    }
  }
  if (errors.length) return [...new Set(errors)];

  const dates = new Set<string>(curDates);
  for (const op of ops) {
    dates.add(op.date);
    if (op.targetDate) dates.add(op.targetDate);
  }
  const occs = baseOccs ?? buildOccurrences(ctx.lessons, ctx.overrides, [...dates]);
  const applied = applyOps(occs, ops, lessonMap);
  if (applied.missing.length) return ["변경하려는 수업을 찾을 수 없습니다(이미 다른 시간으로 옮겨졌을 수 있음)."];

  // '수업 하지 않음' 행사: 그 시간 수업은 바꿀 수 없고, 그 시간으로 옮겨 올 수도 없다
  if (ctx.events?.some((e) => e.cancelsLessons)) {
    const byKey = new Map(occs.map((o) => [o.key, o]));
    for (const op of ops) {
      const o = byKey.get(occKey(op.lessonId, op.date));
      const ev = o && cancellingEventAt(ctx.events, o.date, o.period, o.classIds, ctx.gradeOf);
      if (ev) errors.push(`'${ev.name}' 행사로 수업이 없는 시간의 수업은 바꿀 수 없습니다.`);
    }
    for (const o of applied.changed) {
      const ev = o.status !== "cancel" ? cancellingEventAt(ctx.events, o.date, o.period, o.classIds, ctx.gradeOf) : undefined;
      if (ev) errors.push(`그 시간은 '${ev.name}' 행사로 수업이 없습니다.`);
    }
  }

  const bySlot = indexBySlot(applied.occs);
  const checked = new Set<string>();
  for (const o of applied.changed) {
    const sk = slotKey(o.date, o.period);
    if (!checked.has(sk)) {
      checked.add(sk);
      errors.push(...slotConflicts(bySlot.get(sk) ?? [], ctx.names));
    }
    if (o.teacherId != null && o.status !== "cancel") {
      const a = absenceAt(ctx.absences, o.teacherId, o.date, o.period);
      if (a) errors.push(`${ctx.names.teacher(o.teacherId)} 선생님은 그 시간에 ${a.type} 중입니다.`);
    }
  }
  return [...new Set(errors)];
}
