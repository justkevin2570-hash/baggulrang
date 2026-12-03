import "server-only";
import { cache } from "react";
import { and, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { lessonWeekday, nowTimeKST, setDayPlans, todayKST } from "@/lib/timetable/dates";
import type { TeacherBlock } from "@/lib/timetable/blocks";
import { occKey, type Absence, type BaseLesson, type EngineSettings, type Names, type Override } from "@/lib/timetable/types";

export type Master = Awaited<ReturnType<typeof loadMaster>>;

async function loadMaster() {
  const [teachers, classes, subjects, rooms, periods, settingsRows, lessonRows, lcRows, planRows, blockRows, dayBlockRows] = await Promise.all([
    db.select().from(schema.teachers).orderBy(schema.teachers.department, schema.teachers.name),
    db.select().from(schema.classes).orderBy(schema.classes.grade, schema.classes.number),
    db.select().from(schema.subjects).orderBy(schema.subjects.name),
    db.select().from(schema.rooms).orderBy(schema.rooms.name),
    db.select().from(schema.periods).orderBy(schema.periods.number),
    db.select().from(schema.settings).where(eq(schema.settings.id, 1)),
    db.select().from(schema.lessons),
    db.select().from(schema.lessonClasses),
    db.select({ date: schema.dayPlans.date, weekday: schema.dayPlans.weekday }).from(schema.dayPlans),
    db.select({ teacherId: schema.teacherBlocks.teacherId, weekday: schema.teacherBlocks.weekday, period: schema.teacherBlocks.period, label: schema.teacherBlocks.label }).from(schema.teacherBlocks),
    db.select({ teacherId: schema.teacherDayBlocks.teacherId, date: schema.teacherDayBlocks.date, period: schema.teacherDayBlocks.period, label: schema.teacherDayBlocks.label }).from(schema.teacherDayBlocks),
  ]);
  // 요일 바꾸기: 시간표 계산(lessonWeekday)이 이 목록을 쓴다
  const dayPlans = Object.fromEntries(planRows.map((r) => [r.date, r.weekday])) as Record<string, number>;
  setDayPlans(dayPlans);
  const settings = settingsRows[0] ?? {
    id: 1,
    schoolName: "우리고등학교",
    termStart: null,
    termEnd: null,
    pastTerms: [] as { start: string; end: string }[],
    periodsPerDay: [7, 7, 7, 7, 7],
    maxDailyLessons: 5,
    maxConsecutiveLessons: 3,
    schoolLevel: "high",
    lessonMinutes: 50,
    logo: null,
    allowExtraSlots: false,
    showAbsenceType: true,
    approvalLine: ["담당", "교무부장", "교감", "교장"],
    autoApply: true,
    publicKey: null,
    boardShowTeachers: true,
  };
  const classIdsByLesson = new Map<number, number[]>();
  for (const r of lcRows) classIdsByLesson.set(r.lessonId, [...(classIdsByLesson.get(r.lessonId) ?? []), r.classId]);
  const lessons: (BaseLesson & { displayClassId: number | null })[] = lessonRows.map((l) => ({ ...l, classIds: (classIdsByLesson.get(l.id) ?? []).sort((a, b) => a - b) }));

  const teacherById = new Map(teachers.map((t) => [t.id, t]));
  /** 교사별 교과(군): 대강은 과목의 교과와 같은 교과 선생님만 */
  const departments = new Map(teachers.map((t) => [t.id, t.department?.trim() || null]));
  const classById = new Map(classes.map((c) => [c.id, c]));
  const subjectById = new Map(subjects.map((x) => [x.id, x]));
  const roomById = new Map(rooms.map((x) => [x.id, x]));
  const names: Names = {
    teacher: (id) => (id == null ? "(없음)" : (teacherById.get(id)?.name ?? `#${id}`)),
    subject: (id) => subjectById.get(id)?.name ?? `#${id}`,
    classes: (ids) => formatClasses(ids.map((i) => classById.get(i)).filter((c): c is NonNullable<typeof c> => !!c)),
  };
  const engineSettings: EngineSettings = {
    periodsPerDay: settings.periodsPerDay,
    maxDailyLessons: settings.maxDailyLessons,
    maxConsecutiveLessons: settings.maxConsecutiveLessons,
    allowExtraSlots: settings.allowExtraSlots,
  };
  /**
   * 지금 돌아가는 기본 시간표(오늘 있는 수업): 내려받기·시수에 쓴다. lessons 에는 끝난 수업·앞으로 시작할 수업도 들어 있다.
   * 오늘 수업이 하나도 없으면(학기 시작 전에 '○월 ○일부터'로 가져온 경우 등) 가장 새 시간표를 쓴다.
   */
  /** 교체 불가 시간(그 날만). teacherBlocks 는 매주 것만, allBlocks 는 둘 다(경고·빗금에 쓴다) */
  const dayBlocks: TeacherBlock[] = dayBlockRows.map((r) => ({ ...r, weekday: lessonWeekday(r.date) }));
  const today = todayKST();
  const onToday = lessons.filter((l) => (!l.validFrom || l.validFrom <= today) && (!l.validTo || l.validTo >= today));
  const currentLessons = onToday.length ? onToday : lessons.filter((l) => l.validTo == null);
  return { teachers, classes, subjects, rooms, periods, settings, lessons, currentLessons, teacherById, departments, classById, subjectById, roomById, names, engineSettings, dayPlans, teacherBlocks: blockRows as TeacherBlock[], dayBlocks, allBlocks: [...(blockRows as TeacherBlock[]), ...dayBlocks] };
}

/** 요청 1회 안에서만 캐시 */
export const getMaster = cache(loadMaster);

/** "2-1, 2-2, 2-3" → "2-1~3" 처럼 짧게 */
export function formatClasses(list: { grade: number; number: number }[]): string {
  if (list.length === 0) return "";
  const byGrade = new Map<number, number[]>();
  for (const c of list) byGrade.set(c.grade, [...(byGrade.get(c.grade) ?? []), c.number]);
  return [...byGrade.entries()]
    .map(([g, ns]) => {
      ns.sort((a, b) => a - b);
      const contiguous = ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
      if (ns.length === 1) return `${g}-${ns[0]}`;
      return contiguous ? `${g}-${ns[0]}~${ns.at(-1)}` : ns.map((n) => `${g}-${n}`).join(",");
    })
    .join(", ");
}

/** 날짜 범위와 관련된 확정 변경(그 범위에서 출발하거나 그 범위로 들어오는 것) */
/**
 * 수업 1회들(lessonId@원래 날짜)에 지금 걸려 있는 확정된 변경.
 * 이미 바뀐(옮겨진) 수업을 다시 바꿀 때 지금 자리(옮겨 간 날짜)까지 함께 불러오려고 쓴다.
 */
export async function activeOverridesOf(ops: { lessonId: number; date: string }[]) {
  if (!ops.length) return [];
  const o = schema.lessonOverrides;
  const rows = await db
    .select()
    .from(o)
    .where(and(eq(o.active, true), inArray(o.lessonId, [...new Set(ops.map((x) => x.lessonId))]), inArray(o.date, [...new Set(ops.map((x) => x.date))])));
  const keys = new Set(ops.map((x) => occKey(x.lessonId, x.date)));
  return rows.filter((r) => keys.has(occKey(r.lessonId, r.date)));
}

export async function loadOverrides(from: string, to: string): Promise<Override[]> {
  const o = schema.lessonOverrides;
  const rows = await db
    .select()
    .from(o)
    .where(and(eq(o.active, true), or(and(gte(o.date, from), lte(o.date, to)), and(gte(o.targetDate, from), lte(o.targetDate, to)))));
  return rows.map((r) => ({
    id: r.id,
    bundleId: r.bundleId,
    lessonId: r.lessonId,
    date: r.date,
    targetDate: r.targetDate,
    targetPeriod: r.targetPeriod,
    teacherId: r.teacherId,
    status: r.status,
    subjectId: r.subjectId,
    roomId: r.roomId,
    removed: r.removed,
  }));
}

export async function loadAbsences(from: string, to: string) {
  return db
    .select()
    .from(schema.absences)
    .where(and(gte(schema.absences.date, from), lte(schema.absences.date, to)))
    .orderBy(schema.absences.date, schema.absences.periodFrom);
}

export function toEngineAbsences(rows: Awaited<ReturnType<typeof loadAbsences>>): Absence[] {
  return rows.map((a) => ({ id: a.id, teacherId: a.teacherId, date: a.date, periodFrom: a.periodFrom, periodTo: a.periodTo, type: a.type }));
}

/** 이번 달 교사별 대강 횟수 */
export async function substituteCounts(date: string): Promise<Map<number, number>> {
  const monthStart = `${date.slice(0, 7)}-01`;
  const [y, mo] = date.split("-").map(Number);
  const monthEnd = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); // 그 달 마지막 날
  const o = schema.lessonOverrides;
  const rows = await db
    .select({ teacherId: o.teacherId, n: sql<number>`count(*)` })
    .from(o)
    .innerJoin(schema.lessons, eq(schema.lessons.id, o.lessonId))
    .where(and(eq(o.active, true), gte(o.date, monthStart), lte(o.date, monthEnd), sql`${o.teacherId} is not null and ${o.teacherId} <> ${schema.lessons.teacherId}`))
    .groupBy(o.teacherId);
  return new Map(rows.map((r) => [r.teacherId!, r.n]));
}

/** 시간이 제대로 적힌 교시만(가져오기 직후의 00:00~00:00 은 아직 안 적은 것) */
const timed = (periods: { number: number; startTime: string; endTime: string }[]) => periods.filter((p) => p.startTime < p.endTime);

/** 교시 시간이 비어 있는 교시 번호(1~max) */
export function untimedPeriods(periods: { number: number; startTime: string; endTime: string }[], max: number): number[] {
  const ok = new Set(timed(periods).map((p) => p.number));
  return Array.from({ length: max }, (_, i) => i + 1).filter((p) => !ok.has(p));
}

/**
 * '지난 수업'을 가르는 기준: 오늘 날짜와, 오늘 가운데 지난 것으로 볼 교시(period 보다 앞 교시가 지난 것).
 * 오늘 수업은 그 날이 끝날 때까지 지난 것으로 보지 않는다(교시가 이미 시작했어도 그 날 안에는 교체·신청할 수 있게).
 * 그래서 period 는 늘 0: 어제까지만 '지난 수업'이다.
 */
export function currentNow(_periods: { number: number; startTime: string; endTime: string }[], now = new Date()) {
  return { date: todayKST(now), period: 0, time: nowTimeKST(now) };
}

/** 복무 종류 가리기: 설정에서 끄면 본인·관리자 말고는 '복무'로만 보인다 */
export function visibleAbsences<T extends { teacherId: number; type: string }>(list: T[], user: { role: string; teacherId: number | null }, show: boolean): T[] {
  if (show || user.role === "admin") return list;
  return list.map((a) => (a.teacherId === user.teacherId ? a : { ...a, type: "복무" }));
}

/** 지금 진행 중인 교시(없으면 null) */
export function ongoingPeriod(periods: { number: number; startTime: string; endTime: string }[], now = new Date()) {
  const time = nowTimeKST(now);
  return timed(periods).find((p) => p.startTime <= time && time < p.endTime)?.number ?? null;
}
