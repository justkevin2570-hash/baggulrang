/** ISO 날짜 문자열(YYYY-MM-DD) 유틸. 시간대 문제를 피하려고 UTC 기준으로만 계산한다. */

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

function toUTC(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

function fromUTC(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** 실제로 있는 날짜인지(YYYY-MM-DD). "2026-02-31"·"2026-13-45" 같은 것은 아니다 */
export function isDateStr(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 한국 시간 "11/24 09:05" (기록·소식의 시각) */
export function formatStamp(d: Date | null | undefined): string {
  if (!d) return "";
  const k = new Date(d.getTime() + 9 * 3600_000).toISOString();
  return `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))} ${k.slice(11, 16)}`;
}

/** 1=월 … 7=일 */
export function weekdayOf(date: string): number {
  const d = toUTC(date).getUTCDay();
  return d === 0 ? 7 : d;
}

/* ── 요일 바꾸기(그날은 다른 요일 시간표로 운영) ──
 * 학교 전체에 하나뿐인 설정이라 모듈에 둔다. 서버는 getMaster 가, 교체 화면은 받은 자료로 채운다.
 * 시간표 계산(수업·교시 수)은 lessonWeekday 를, 날짜 글자(월·화…)는 weekdayOf 를 쓴다. */
let dayPlans: Record<string, number> = {};

/** 요일 바꾸기 목록을 채운다: { "2026-12-01": 1 } = 12/1은 월요일 시간표 */
export function setDayPlans(plans: Record<string, number>): void {
  dayPlans = plans;
}

/** 그날 바꿔 쓰는 요일(없으면 undefined) */
export function dayPlanOf(date: string): number | undefined {
  return dayPlans[date];
}

/** 그날 수업에 쓰는 요일: 요일 바꾸기가 있으면 그 요일, 없으면 실제 요일 */
export function lessonWeekday(date: string): number {
  return dayPlans[date] ?? weekdayOf(date);
}

export function addDays(date: string, n: number): string {
  const d = toUTC(date);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUTC(d);
}

/** 그 주 월요일 */
export function weekStart(date: string): string {
  return addDays(date, 1 - weekdayOf(date));
}

/** 월~금 날짜 목록 */
export function schoolDaysOfWeek(date: string): string[] {
  const mon = weekStart(date);
  return [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
}

export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function isSchoolDay(date: string): boolean {
  return weekdayOf(date) <= 5;
}

/** "11/17(화)" */
export function formatDateShort(date: string): string {
  const [, m, d] = date.split("-");
  return `${Number(m)}/${Number(d)}(${WEEKDAY_KO[toUTC(date).getUTCDay()]})`;
}

export function weekdayName(weekday: number): string {
  return WEEKDAY_KO[weekday % 7];
}

/** 한국 시간 기준 오늘 날짜 */
export function todayKST(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

/** 한국 시간 기준 "HH:MM" */
export function nowTimeKST(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(11, 16);
}

/** 주말이면 다음 월요일, 아니면 그대로 */
export function nextSchoolDay(date: string): string {
  let d = date;
  while (!isSchoolDay(d)) d = addDays(d, 1);
  return d;
}

/** "11월 17일 화요일" */
export function formatDateLong(date: string): string {
  const [, m, d] = date.split("-");
  return `${Number(m)}월 ${Number(d)}일 ${weekdayName(weekdayOf(date))}요일`;
}

/** from~to 가운데 어느 학기에도 들지 않는 기간들(학기 시작·끝이 비어 있으면 그쪽으로 끝없이 이어진 것으로 본다) */
export function outsideTerms(from: string, to: string, terms: { start: string | null; end: string | null }[]): { from: string; to: string }[] {
  const list = terms.map((t) => ({ start: t.start ?? "0000-01-01", end: t.end ?? "9999-12-31" })).filter((t) => t.start <= t.end).sort((a, b) => a.start.localeCompare(b.start));
  const out: { from: string; to: string }[] = [];
  let cur = from;
  for (const t of list) {
    if (cur > to) break;
    if (t.end < cur) continue;
    if (t.start > cur) out.push({ from: cur, to: t.start > to ? to : addDays(t.start, -1) });
    if (t.end >= cur) cur = t.end >= to ? addDays(to, 1) : addDays(t.end, 1);
  }
  if (cur <= to) out.push({ from: cur, to });
  return out;
}
