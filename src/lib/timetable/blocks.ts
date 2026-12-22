import { formatDateShort, lessonWeekday } from "./dates";
import { applyOps } from "./effective";
import { eventCoversClass, eventOnSlot, type SchoolEvent } from "./events";
import type { BaseLesson, Occurrence, Op } from "./types";
import { josa } from "../josa";

/*
 * 교체 불가 시간. 막지는 않고, 그 시간에 걸리는 교체를 하면 경고한다(신청이면 관리자도 본다).
 *  - 선생님별: 매주 같은 요일·교시(겸임 등), 또는 그 날 하루만(date 가 있는 것)
 *  - 행사: 학사 행사에 '교체 불가 시간'을 켜면 그 날짜·교시·대상 반의 수업
 */

/** date 가 있으면 그 날 하루만(weekday 는 그 날의 요일), 없으면 매주 */
export type TeacherBlock = { teacherId: number; weekday: number; period: number; label: string | null; date?: string | null };

const DAYS = ["월", "화", "수", "목", "금"];

/** 그 선생님의 그 날짜·교시 교체 불가 시간: 매주 것이 먼저(요일 바꾸기를 따른다), 없으면 그 날만 것 */
export function blockAt(blocks: TeacherBlock[] | undefined, teacherId: number | null, date: string, period: number): TeacherBlock | undefined {
  if (!blocks?.length || teacherId == null) return undefined;
  const wd = lessonWeekday(date);
  return blocks.find((b) => !b.date && b.teacherId === teacherId && b.weekday === wd && b.period === period) ?? blocks.find((b) => b.date === date && b.teacherId === teacherId && b.period === period);
}

/** 그 날짜·교시에 그 반들을 교체 불가로 묶는 행사 */
export function lockEventAt(events: SchoolEvent[] | undefined, classIds: number[], date: string, period: number, gradeOf: (classId: number) => number | undefined): SchoolEvent | undefined {
  return events?.find((e) => e.locksSwaps && eventOnSlot(e, date, period) && classIds.some((c) => eventCoversClass(e, c, gradeOf)));
}

export type BlockContext = {
  blocks?: TeacherBlock[];
  events?: SchoolEvent[];
  gradeOf: (classId: number) => number | undefined;
  teacherName: (id: number) => string;
};

/**
 * 이 교체가 교체 불가 시간에 걸리면 알려 줄 말.
 *  - 선생님이 자기 교체 불가 시간에 새로 수업(옮겨 온 수업·대강·자습)을 맡게 되면
 *  - 교체 불가 행사 시간의 수업을 옮기거나 바꾸면, 또는 그 시간으로 수업을 옮겨 넣으면
 */
export function blockWarnings(before: Occurrence[], ops: Op[], lessons: Map<number, BaseLesson>, ctx: BlockContext): string[] {
  if (!ctx.blocks?.length && !ctx.events?.some((e) => e.locksSwaps)) return [];
  const { changed } = applyOps(before, ops, lessons);
  const out: string[] = [];
  const add = (s: string) => {
    if (!out.includes(s)) out.push(s);
  };
  const beforeByKey = new Map(before.map((o) => [o.key, o]));
  for (const o of changed) {
    if (o.status === "cancel") continue;
    const was = beforeByKey.get(o.key);
    const sameSpot = was && was.teacherId === o.teacherId && was.date === o.date && was.period === o.period;
    const b = sameSpot ? undefined : blockAt(ctx.blocks, o.teacherId, o.date, o.period);
    if (b) add(b.date ? `${ctx.teacherName(b.teacherId)} 선생님은 ${formatDateShort(b.date)} ${b.period}교시가 교체 불가 시간${b.label ? `(${b.label})` : ""}입니다(이 날만).` : `${ctx.teacherName(b.teacherId)} 선생님은 ${DAYS[b.weekday - 1]} ${b.period}교시가 교체 불가 시간${b.label ? `(${b.label})` : ""}입니다(${formatDateShort(o.date)}).`);
  }
  for (const op of ops) {
    const was = before.find((x) => x.lessonId === op.lessonId && x.origDate === op.date);
    if (!was) continue;
    const spots = [{ date: was.date, period: was.period }];
    const to = changed.find((x) => x.key === was.key);
    if (to && (to.date !== was.date || to.period !== was.period)) spots.push({ date: to.date, period: to.period });
    for (const s of spots) {
      const ev = lockEventAt(ctx.events, was.classIds, s.date, s.period, ctx.gradeOf);
      if (ev) add(`${formatDateShort(s.date)} ${s.period}교시는 '${ev.name}' 교체 불가 시간입니다.`);
    }
  }
  return out;
}

/* ───────── 글로 적기: "화5-7, 목5·6" ───────── */

/** "화5-7, 목5·6" "화 5~7 목 5,6" → 요일·교시 목록. 틀리면 error */
export function parseBlockText(text: string, periodsPerDay?: number[]): { slots: { weekday: number; period: number }[]; error?: string } {
  const src = text.trim();
  if (!src) return { slots: [] };
  const slots: { weekday: number; period: number }[] = [];
  const re = /([월화수목금])(?:요일)?\s*([0-9\s,·.~\-–]+)/g;
  let used = "";
  for (const m of src.matchAll(re)) {
    used += m[0];
    const weekday = DAYS.indexOf(m[1]) + 1;
    for (const part of m[2].split(/[,·.\s]+/).filter(Boolean)) {
      const range = part.split(/[~\-–]/).filter(Boolean).map(Number);
      if (!range.length || range.length > 2 || range.some((n) => !Number.isInteger(n))) return { slots: [], error: `${josa(`'${m[0].trim()}'`, "을/를")} 읽지 못했습니다. 예: 화5-7, 목5·6` };
      const [a, b] = range.length === 2 ? range : [range[0], range[0]];
      if (a < 1 || b < a || b > 12) return { slots: [], error: `'${m[0].trim()}'의 교시가 올바르지 않습니다.` };
      const max = periodsPerDay?.[weekday - 1];
      if (max != null && b > max) return { slots: [], error: `${m[1]}요일은 ${max}교시까지입니다('${m[0].trim()}').` };
      for (let p = a; p <= b; p++) if (!slots.some((s) => s.weekday === weekday && s.period === p)) slots.push({ weekday, period: p });
    }
  }
  // 요일·숫자가 아닌 글자가 남으면 잘못 적은 것
  const rest = src.replace(re, "").replace(/[\s,·]+/g, "");
  if (rest || !used) return { slots: [], error: `${josa(`'${src}'`, "을/를")} 읽지 못했습니다. 예: 화5-7, 목5·6` };
  return { slots: slots.sort((x, y) => x.weekday - y.weekday || x.period - y.period) };
}

/** 요일·교시 목록 → "화5-7, 목5·6" */
export function formatBlocks(slots: { weekday: number; period: number }[]): string {
  const parts: string[] = [];
  for (let wd = 1; wd <= 5; wd++) {
    const ps = [...new Set(slots.filter((s) => s.weekday === wd).map((s) => s.period))].sort((a, b) => a - b);
    if (!ps.length) continue;
    const runs: string[] = [];
    for (let i = 0; i < ps.length; ) {
      let j = i;
      while (j + 1 < ps.length && ps[j + 1] === ps[j] + 1) j++;
      runs.push(j - i >= 2 ? `${ps[i]}-${ps[j]}` : ps.slice(i, j + 1).join("·"));
      i = j + 1;
    }
    parts.push(`${DAYS[wd - 1]}${runs.join("·")}`);
  }
  return parts.join(", ");
}
