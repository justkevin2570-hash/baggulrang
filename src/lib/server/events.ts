import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { dateRange, formatDateShort, isDateStr, isSchoolDay, todayKST } from "@/lib/timetable/dates";
import { periodsOn } from "@/lib/timetable/effective";
import { affectedOccurrences, canEditEvent, eventDatesLabel, eventOnSlot, eventPeriodsLabel, opsHitEvent, type EventInput, type SchoolEvent } from "@/lib/timetable/events";
import type { SessionUser } from "./auth";
import { canManageEvents } from "./auth";
import { loadOpenRequests } from "./changes";
import { getMaster } from "./data";
import { adminUserIds, notifyCounterparts, notifyUsers, usersOfTeachers } from "./notify";
import type { Op } from "@/lib/timetable/types";
import { loadDays } from "./views";
import { e } from "./eventRows";
import { ChangeBusyError, withChangeLock } from "./changeLock";
import { josa } from "@/lib/josa";

export { listEvents, loadEvents, type EventTab } from "./eventRows";

/** 한 행사의 최대 기간(일). 학기 전체처럼 너무 긴 행사는 막는다 */
export const MAX_EVENT_DAYS = 100;
/** 관리자가 아닌 행사 권한 선생님의 최대 기간(일)(10차 점검 AE4) */
export const MAX_EVENT_DAYS_TEACHER = 14;
/** 같은 행사를 다시 저장해도 같은 선생님께는 이 시간 안에 소식을 다시 보내지 않는다 */
const NOTIFY_GAP_MS = 10 * 60 * 1000;

const date = z.string().refine(isDateStr, "날짜를 고르세요.");
export const EventInputSchema = z
  .object({
    name: z.string().trim().min(1, "행사명을 입력하세요.").max(30, "행사명은 30자까지입니다."),
    dateFrom: date,
    dateTo: date,
    periods: z.array(z.number().int().min(1).max(12)).max(12),
    scope: z.enum(["all", "grade", "class"]),
    grades: z.array(z.number().int().min(1).max(6)).max(6),
    classIds: z.array(z.number().int()).max(100),
    cancelsLessons: z.boolean(),
    locksSwaps: z.boolean().optional(),
    note: z.string().trim().max(200).nullable(),
    skips: z.array(z.object({ date, period: z.number().int().min(1).max(12) })).max(500).optional(),
  })
  .transform((v) => ({
    ...v,
    periods: [...new Set(v.periods)].sort((a, b) => a - b),
    grades: v.scope === "grade" ? [...new Set(v.grades)].sort((a, b) => a - b) : [],
    classIds: v.scope === "class" ? [...new Set(v.classIds)].sort((a, b) => a - b) : [],
    note: v.note || null,
    // 기간·교시 밖으로 나간 뺀 칸은 버린다
    skips: (v.skips ?? []).filter((s) => s.date >= v.dateFrom && s.date <= v.dateTo && (!v.periods.length || v.periods.includes(s.period))),
  }))
  .superRefine((v, ctx) => {
    if (v.dateFrom > v.dateTo) ctx.addIssue({ code: "custom", message: "종료일이 시작일보다 빠릅니다." });
    else if (dateRange(v.dateFrom, v.dateTo).length > MAX_EVENT_DAYS) ctx.addIssue({ code: "custom", message: `행사 기간은 ${MAX_EVENT_DAYS}일까지입니다.` });
    if (v.scope === "grade" && !v.grades.length) ctx.addIssue({ code: "custom", message: "대상 학년을 고르세요." });
    if (v.scope === "class" && !v.classIds.length) ctx.addIssue({ code: "custom", message: "대상 학급을 고르세요." });
  });

export function parseEventInput(raw: unknown): { ok: true; input: EventInput } | { ok: false; error: string } {
  const r = EventInputSchema.safeParse(raw);
  if (!r.success) return { ok: false, error: r.error.issues[0]?.message ?? "입력이 올바르지 않습니다." };
  return { ok: true, input: r.data };
}

export type EventPreview = {
  days: number;
  lessons: number;
  teachers: number;
  classes: number;
  pending: number;
  /** 이미 확정된 교체로 이 시간에 옮겨 온 수업 수 */
  moved: number;
  /** pending 중 관리자가 승인한 것이라 이 사용자가 등록해도 무효로 하지 않는 신청 수(관리자 확인) */
  kept: number;
};

const asEvent = (v: EventInput, id = 0): SchoolEvent => ({ ...v, id, createdBy: null, createdByName: null });

/** 행사에 걸리는 수업과 진행 중 교체 신청 */
async function impact(v: EventInput) {
  const m = await getMaster();
  const gradeOf = (c: number) => m.classById.get(c)?.grade;
  const days = dateRange(v.dateFrom, v.dateTo).filter(isSchoolDay);
  if (!days.length) return { m, days, hit: [] as Awaited<ReturnType<typeof loadDays>>["occs"], requests: [] as Awaited<ReturnType<typeof loadOpenRequests>> };
  const [{ occs }, open] = await Promise.all([loadDays(days), loadOpenRequests()]);
  const lessonById = new Map(m.lessons.map((l) => [l.id, l]));
  return { m, days, hit: affectedOccurrences(v, occs, gradeOf), requests: open.filter((r) => opsHitEvent(r.ops, asEvent(v), lessonById, gradeOf)) };
}

/** 미리보기: 걸리는 날(학교 가는 날)·수업·교사·학급 수, 그 시간에 걸린 진행 중 교체 신청 수 */
export async function previewEvent(input: EventInput, user?: SessionUser): Promise<EventPreview> {
  const { m, days, hit, requests } = await impact(input);
  const classes =
    input.scope === "all" ? m.classes.length : input.scope === "grade" ? m.classes.filter((c) => input.grades.includes(c.grade)).length : input.classIds.length;
  return {
    days: days.length,
    lessons: hit.length,
    teachers: new Set(hit.map((o) => o.teacherId).filter((t) => t != null)).size,
    classes,
    pending: requests.length,
    moved: hit.filter((o) => o.overrideId != null && o.moved).length,
    kept: user && user.role !== "admin" ? requests.filter((r) => r.status === "approved").length : 0,
  };
}

type Result = { ok: true; id: number; expired: number; kept: number } | { ok: false; error: string };

async function findEvent(id: number) {
  const [row] = await db.select().from(e).where(eq(e.id, id));
  return row;
}

const what = (v: EventInput) => `${eventDatesLabel(v)} ${eventPeriodsLabel(v.periods)}`;

/** '수업 하지 않음' 행사에 걸린 수업의 선생님들에게 알림 */
async function notifyTeachers(v: EventInput, title: string, body: string, throttleEventId?: number) {
  const { hit } = await impact(v);
  const teacherIds = [...new Set(hit.flatMap((o) => [o.teacherId, o.origTeacherId]).filter((t): t is number => t != null))];
  let users = await usersOfTeachers(teacherIds);
  if (throttleEventId) users = recentlyNotified(throttleEventId, users);
  await notifyUsers(users, { title, body, url: "/timetable" });
}

/** 행사 id → 사용자 id → 마지막으로 이 행사 소식을 보낸 때. 서버를 다시 켜면 비워진다 */
const g = globalThis as unknown as { eventNotified?: Map<number, Map<number, number>> };
const notified = (g.eventNotified ??= new Map());

/** 이 행사 소식을 최근 NOTIFY_GAP_MS 안에 받지 않은 사용자만 남기고, 보낸 때로 적어 둔다 */
function recentlyNotified(eventId: number, users: number[], now = Date.now()): number[] {
  const seen = notified.get(eventId) ?? new Map<number, number>();
  notified.set(eventId, seen);
  const out = users.filter((u) => now - (seen.get(u) ?? 0) >= NOTIFY_GAP_MS);
  for (const u of out) seen.set(u, now);
  return out;
}

const sameShape = (a: EventInput, b: EventInput) =>
  a.dateFrom === b.dateFrom && a.cancelsLessons === b.cancelsLessons && a.scope === b.scope && JSON.stringify([a.periods, a.grades, a.classIds]) === JSON.stringify([b.periods, b.grades, b.classIds]);

/**
 * 관리자가 아닌 행사 권한 선생님: 지난 날짜가 들어가는 행사는 만들거나 바꿀 수 없고(이미 있는 행사의 이름·메모·끝나는 날만 고칠 수 있음), 기간은 14일까지(AE4).
 */
function teacherLimit(v: EventInput, before: EventInput | null): string | null {
  if (dateRange(v.dateFrom, v.dateTo).length > MAX_EVENT_DAYS_TEACHER) return `행사 기간은 ${MAX_EVENT_DAYS_TEACHER}일까지입니다(더 긴 행사는 관리자에게 부탁하세요).`;
  const today = todayKST();
  if (v.dateFrom >= today) return null;
  if (before && sameShape(v, before) && v.dateTo >= today) return null;
  return "지난 날짜가 들어가는 행사는 관리자만 등록·수정할 수 있습니다. 오늘 이후로 잡아 주세요.";
}

/**
 * 행사 등록(id 없음)·수정(id 있음).
 * '수업 하지 않음'이면 그 시간에 걸린 진행 중 교체 신청을 무효로 하고(신청자 알림), 걸린 수업 선생님들께 알린다.
 */
export async function saveEvent(user: SessionUser, raw: unknown, id?: number | null): Promise<Result> {
  return locked(() => saveEventRun(user, raw, id));
}

/**
 * 시간표 변경 잠금 안에서(10차 점검 AE14): 걸린 수업·신청을 살펴보고 저장·무효 처리하는 사이에 다른 교체·신청 반영이 끼어들지 않게.
 * 오래 기다리면 다시 해 달라고 알린다
 */
async function locked<T>(fn: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await withChangeLock(fn);
  } catch (err) {
    if (err instanceof ChangeBusyError) return { ok: false, error: err.message };
    throw err;
  }
}

async function saveEventRun(user: SessionUser, raw: unknown, id?: number | null): Promise<Result> {
  if (!canManageEvents(user)) return { ok: false, error: "행사 처리 권한이 없습니다." };
  const parsed = parseEventInput(raw);
  if (!parsed.ok) return parsed;
  // 교체 불가 시간은 관리자만 켜고 끈다(행사 권한 선생님이 고치면 원래 값 그대로)
  const v = { ...parsed.input, locksSwaps: !!parsed.input.locksSwaps };
  if (user.role !== "admin") v.locksSwaps = id ? !!(await findEvent(id))?.locksSwaps : false;
  let before: EventInput | null = null;
  let savedId: number;
  const admin = user.role === "admin";
  if (id) {
    const row = await findEvent(id);
    if (!row || row.cancelledAt) return { ok: false, error: "이미 취소되었거나 없는 행사입니다." };
    if (!canEditEvent(user, row)) return { ok: false, error: "본인이 등록한 행사만 고칠 수 있습니다." };
    before = row;
    const limit = admin ? null : teacherLimit(v, row);
    if (limit) return { ok: false, error: limit };
    await db.update(e).set({ ...v, updatedAt: new Date() }).where(eq(e.id, id));
    savedId = id;
  } else {
    const limit = admin ? null : teacherLimit(v, null);
    if (limit) return { ok: false, error: limit };
    const [row] = await db.insert(e).values({ ...v, createdBy: user.id }).returning({ id: e.id });
    savedId = row.id;
  }

  let keptCount = 0;
  let expired: { requestedBy: number; teacherId: number; ops: Op[]; summary: string }[] = [];
  if (v.cancelsLessons) {
    const { requests } = await impact(v);
    // 관리자가 아니면 관리자가 승인한 신청은 그대로 두고 관리자께 알린다(AE4)
    const kept = admin ? [] : requests.filter((r) => r.status === "approved");
    keptCount = kept.length;
    if (kept.length) {
      await notifyUsers(await adminUserIds(), {
        title: "행사와 겹치는 승인된 신청",
        body: `행사 '${v.name}'(${what(v)})에 승인된 교체 신청 ${kept.length}건이 걸려 있습니다. 확인해 주세요: ${kept.map((r) => r.summary).slice(0, 5).join(" / ")}`,
        url: "/requests",
      });
    }
    const ids = requests.map((r) => r.id);
    if (ids.length) {
      expired = await db
        .update(schema.changeRequests)
        .set({ status: "expired", decidedAt: new Date(), decidedBy: user.id, adminComment: `행사 ${josa(`'${v.name}'`, "으로/로")} 그 시간 수업이 없어졌습니다.` })
        .where(and(inArray(schema.changeRequests.id, ids), inArray(schema.changeRequests.status, admin ? ["pending", "approved"] : ["pending"])))
        .returning({ requestedBy: schema.changeRequests.requestedBy, teacherId: schema.changeRequests.teacherId, ops: schema.changeRequests.ops, summary: schema.changeRequests.summary });
      const lessonTeacher = new Map((await getMaster()).lessons.map((l) => [l.id, l.teacherId]));
      for (const r of expired) {
        await notifyUsers([r.requestedBy], { title: "교체 신청 무효", body: `행사 '${v.name}'(${what(v)})로 그 시간 수업이 없어져 신청이 무효가 되었습니다: ${r.summary}`, url: "/requests" });
        await notifyCounterparts(r, lessonTeacher, `행사 ${josa(`'${v.name}'`, "으로/로")} 그 시간 수업이 없어졌습니다`);
      }
    }
    await notifyTeachers(v, "행사로 수업 없음", `행사 '${v.name}'(${what(v)})로 그 시간 수업은 하지 않습니다.`, savedId);
  }
  // 수업 하지 않음이었다가 바뀐 경우: 원래 걸렸던 수업 선생님들께도
  if (before?.cancelsLessons && (!v.cancelsLessons || what(before) !== what(v) || JSON.stringify([before.scope, before.grades, before.classIds]) !== JSON.stringify([v.scope, v.grades, v.classIds]))) {
    await notifyTeachers(before, "행사 바뀜", `행사 '${before.name}'(${what(before)}) 내용이 바뀌었습니다. 시간표를 확인하세요.`, savedId);
  }
  return { ok: true, id: savedId, expired: expired.length, kept: keptCount };
}

/** 행사 취소: 지우지 않고 취소 기록을 남긴다. 수업은 원래대로 보인다 */
export async function cancelEvent(user: SessionUser, id: number): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  return locked(() => cancelEventRun(user, id));
}

async function cancelEventRun(user: SessionUser, id: number): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  if (!canManageEvents(user)) return { ok: false, error: "행사 처리 권한이 없습니다." };
  const row = await findEvent(id);
  if (!row || row.cancelledAt) return { ok: false, error: "이미 취소되었거나 없는 행사입니다." };
  if (!canEditEvent(user, row)) return { ok: false, error: "본인이 등록한 행사만 취소할 수 있습니다." };
  await db.update(e).set({ cancelledAt: new Date(), cancelledBy: user.id }).where(and(eq(e.id, id), isNull(e.cancelledAt)));
  if (row.cancelsLessons) await notifyTeachers(row, "행사 취소", `행사 '${row.name}'(${what(row)})가 취소되어 그 시간 수업은 원래대로 합니다.`);
  return { ok: true, name: row.name };
}

/**
 * 관리자 '삭제': 행사에서 그 날짜·교시만 뺀다. 남는 칸이 없으면 행사를 취소한다.
 * @returns cancelled: 행사 전체가 취소됐는지
 */
/** 그 칸을 뺄 수 있는 행사인지(지우기 전에 미리 확인) */
export async function checkEventSlot(id: number, date: string, period: number): Promise<string | null> {
  const row = await findEvent(id);
  if (!row || row.cancelledAt) return "이미 취소되었거나 없는 행사입니다.";
  return eventOnSlot({ ...row, createdByName: null }, date, period) ? null : `행사 ${josa(`'${row.name}'`, "은/는")} 그 칸에 걸려 있지 않습니다(이미 뺐을 수 있습니다).`;
}

export async function skipEventSlot(user: SessionUser, id: number, date: string, period: number): Promise<{ ok: true; name: string; cancelled: boolean } | { ok: false; error: string }> {
  if (user.role !== "admin") return { ok: false, error: "삭제는 관리자만 할 수 있습니다." };
  const row = await findEvent(id);
  if (!row || row.cancelledAt) return { ok: false, error: "이미 취소되었거나 없는 행사입니다." };
  const m = await getMaster();
  const skips = [...row.skips.filter((s) => !(s.date === date && s.period === period)), { date, period }];
  const ev: SchoolEvent = { ...row, skips, createdByName: null };
  // 남은 칸: 학교 가는 날마다 행사 교시(종일이면 그날 교시 전부)
  const left = dateRange(row.dateFrom, row.dateTo)
    .filter(isSchoolDay)
    .some((d) => {
      const n = periodsOn(m.engineSettings, d);
      const ps = row.periods.length ? row.periods : Array.from({ length: n }, (_, i) => i + 1);
      return ps.some((p) => eventOnSlot(ev, d, p));
    });
  if (!left) {
    const res = await cancelEvent(user, id);
    return res.ok ? { ok: true, name: res.name, cancelled: true } : res;
  }
  await db.update(e).set({ skips, updatedAt: new Date() }).where(and(eq(e.id, id), isNull(e.cancelledAt)));
  if (row.cancelsLessons) {
    const one = { ...row, dateFrom: date, dateTo: date, periods: [period], skips: [] };
    await notifyTeachers(one, "행사 바뀜", `행사 '${row.name}'에서 ${formatDateShort(date)} ${period}교시가 빠져 그 시간 수업은 원래대로 합니다.`);
  }
  return { ok: true, name: row.name, cancelled: false };
}
