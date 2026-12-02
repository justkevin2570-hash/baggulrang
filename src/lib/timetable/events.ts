import type { BaseLesson, Op } from "./types";

/**
 * 학교 행사(체육대회·시험·수련회 등).
 * 기본 시간표·교체와 따로 저장하는 표시 층이라, 한 칸에 행사와 수업이 함께 적힌다.
 * cancelsLessons(수업 하지 않음)는 그 시간 수업을 빼는 행사(교체 제외는 엔진에서 따로 처리).
 */
export type EventScope = "all" | "grade" | "class";

export interface SchoolEvent {
  id: number;
  name: string;
  dateFrom: string;
  dateTo: string;
  /** 해당 교시. 빈 배열이면 종일 */
  periods: number[];
  scope: EventScope;
  /** scope "grade" 일 때 학년들 */
  grades: number[];
  /** scope "class" 일 때 학급 id 들 */
  classIds: number[];
  /** 그 시간 수업은 하지 않음(false 면 수업과 함께 적기) */
  cancelsLessons: boolean;
  /** 교체 불가 시간: 이 시간 수업을 바꾸면 경고(관리자만 켠다) */
  locksSwaps?: boolean;
  /** 관리자가 '삭제'로 뺀 칸 */
  skips?: { date: string; period: number }[];
  note: string | null;
  /** 등록한 사람(users.id) */
  createdBy: number | null;
  /** 등록한 사람 이름(표시용) */
  createdByName: string | null;
}

/** 행사 처리 창에서 고르는 값(저장 전) */
export type EventInput = Pick<SchoolEvent, "name" | "dateFrom" | "dateTo" | "periods" | "scope" | "grades" | "classIds" | "cancelsLessons" | "locksSwaps" | "note" | "skips">;

/** 행사를 고치거나 취소할 수 있는 사람: 관리자는 모든 행사, 행사 권한 교사는 본인이 등록한 행사 */
export function canEditEvent(user: { id: number; role: "admin" | "teacher"; canManageEvents: boolean }, ev: { createdBy: number | null }): boolean {
  // id 가 음수인 것은 학기 밖 표시(방학)처럼 저장되지 않은 행사라 고칠 수 없다
  if ("id" in ev && typeof (ev as { id?: number }).id === "number" && (ev as { id: number }).id < 0) return false;
  return user.role === "admin" || (user.canManageEvents && ev.createdBy === user.id);
}

/** 행사에 걸리는 수업(그 날짜·교시에 대상 학급이 듣는 수업) */
export function affectedOccurrences<T extends { date: string; period: number; classIds: number[] }>(
  ev: Pick<SchoolEvent, "dateFrom" | "dateTo" | "periods" | "scope" | "grades" | "classIds">,
  occs: T[],
  gradeOf: (classId: number) => number | undefined,
): T[] {
  const e = ev as SchoolEvent;
  return occs.filter((o) => eventOnSlot(e, o.date, o.period) && o.classIds.some((c) => eventCoversClass(e, c, gradeOf)));
}

/** 행사가 그 날짜·교시에 걸리는지(대상은 따지지 않음) */
export function eventOnSlot(ev: SchoolEvent, date: string, period: number): boolean {
  return date >= ev.dateFrom && date <= ev.dateTo && (ev.periods.length === 0 || ev.periods.includes(period)) && !ev.skips?.some((s) => s.date === date && s.period === period);
}

/** 행사 대상에 그 학급이 들어가는지 */
export function eventCoversClass(ev: SchoolEvent, classId: number, gradeOf: (classId: number) => number | undefined): boolean {
  if (ev.scope === "all") return true;
  if (ev.scope === "class") return ev.classIds.includes(classId);
  const g = gradeOf(classId);
  return g != null && ev.grades.includes(g);
}

/**
 * 시간표 한 칸에 적을 행사.
 *  - 학급 시간표: 그 학급이 대상인 행사
 *  - 선생님 시간표: 전체 행사는 늘, 학년·학급 행사는 그 칸 수업의 반이 대상일 때만
 * @param classIds 학급 칸이면 [그 학급], 선생님 칸이면 그 칸 수업들의 반(없으면 빈 배열)
 */
export function eventsForCell(
  events: SchoolEvent[],
  date: string,
  period: number,
  classIds: number[],
  gradeOf: (classId: number) => number | undefined,
): SchoolEvent[] {
  return events.filter((ev) => eventOnSlot(ev, date, period) && (ev.scope === "all" || classIds.some((c) => eventCoversClass(ev, c, gradeOf))));
}

/** "종일", "5~7교시", "1·3교시" */
export function eventPeriodsLabel(periods: number[]): string {
  if (!periods.length) return "종일";
  const ps = [...new Set(periods)].sort((a, b) => a - b);
  const contiguous = ps.every((p, i) => i === 0 || p === ps[i - 1] + 1);
  return ps.length > 1 && contiguous ? `${ps[0]}~${ps.at(-1)}교시` : `${ps.join("·")}교시`;
}

/** "11.26~11.27" 또는 "11.26" */
export function eventDatesLabel(ev: Pick<SchoolEvent, "dateFrom" | "dateTo">): string {
  const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
  return ev.dateFrom === ev.dateTo ? md(ev.dateFrom) : `${md(ev.dateFrom)}~${md(ev.dateTo)}`;
}

/** 대상 표시: "전체", "1·2학년", "1-3, 2-4" */
export function eventScopeLabel(ev: Pick<SchoolEvent, "scope" | "grades" | "classIds">, classLabel: (ids: number[]) => string): string {
  if (ev.scope === "all") return "전체";
  if (ev.scope === "grade") return `${[...ev.grades].sort((a, b) => a - b).join("·")}학년`;
  return classLabel(ev.classIds);
}

/** 마우스를 올리면 보일 설명: 행사명 · 기간 · 교시 · 대상 · 수업 처리 · 메모 · 등록 */
export function eventTooltip(ev: SchoolEvent, classLabel: (ids: number[]) => string): string {
  return [
    `행사: ${ev.name}`,
    eventDatesLabel(ev),
    eventPeriodsLabel(ev.periods),
    eventScopeLabel(ev, classLabel),
    ev.cancelsLessons ? "수업 하지 않음" : "수업과 함께",
    ev.locksSwaps ? "교체 불가 시간" : null,
    ev.note,
    ev.createdByName ? `등록 ${ev.createdByName}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "'체육대회'를", "'학부모 공개수업'을": 마지막 글자 받침에 맞춘 목적격 조사 */
export function quoteEul(name: string): string {
  const ch = name.replace(/[^가-힣0-9A-Za-z]+$/, "").at(-1) ?? "";
  const code = ch.charCodeAt(0);
  const hasFinal = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : /[013678LMNR]$/i.test(ch);
  return `'${name}'${hasFinal ? "을" : "를"}`;
}

/** 그 시간에 그 반들 중 하나라도 '수업 하지 않음' 행사가 걸려 있으면 그 행사 */
export function cancellingEventAt(
  events: SchoolEvent[] | undefined,
  date: string,
  period: number,
  classIds: number[],
  gradeOf: ((classId: number) => number | undefined) | undefined,
): SchoolEvent | undefined {
  if (!events?.length || !gradeOf) return undefined;
  return events.find((ev) => ev.cancelsLessons && eventOnSlot(ev, date, period) && classIds.some((c) => eventCoversClass(ev, c, gradeOf)));
}

/** 행사로 빠진 수업에 표시(eventOff = 행사 이름). 결원으로 치지 않고, 교체 대상도 아니다 */
export function markEventOff<T extends { date: string; period: number; classIds: number[]; eventOff?: string }>(
  occs: T[],
  events: SchoolEvent[],
  gradeOf: (classId: number) => number | undefined,
): T[] {
  if (!events.some((e) => e.cancelsLessons)) return occs;
  return occs.map((o) => {
    const ev = cancellingEventAt(events, o.date, o.period, o.classIds, gradeOf);
    return ev ? { ...o, eventOff: ev.name } : o;
  });
}

/** 교체 신청(ops)이 행사 시간에 걸리는지: 옮기는 수업의 원래 자리나 옮겨 갈 자리가 그 반 행사 시간이면 */
export function opsHitEvent(
  ops: Op[],
  ev: SchoolEvent,
  lessonById: Map<number, Pick<BaseLesson, "period" | "classIds">>,
  gradeOf: (classId: number) => number | undefined,
): boolean {
  return ops.some((op) => {
    const l = lessonById.get(op.lessonId);
    if (!l) return false;
    const slots = [
      { date: op.date, period: l.period },
      { date: op.targetDate ?? op.date, period: op.targetPeriod ?? l.period },
    ];
    return slots.some((s) => !!cancellingEventAt([{ ...ev, cancelsLessons: true }], s.date, s.period, l.classIds, gradeOf));
  });
}
