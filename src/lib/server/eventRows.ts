import "server-only";
import { and, desc, eq, gte, isNotNull, isNull, lt, lte } from "drizzle-orm";
import { db, schema } from "@/db";
import { todayKST } from "@/lib/timetable/dates";
import type { SchoolEvent } from "@/lib/timetable/events";

/* 행사 읽기(다른 서버 모듈이 순환 없이 쓰도록 따로 둠) */

export const e = schema.events;
const columns = {
  id: e.id,
  name: e.name,
  dateFrom: e.dateFrom,
  dateTo: e.dateTo,
  periods: e.periods,
  scope: e.scope,
  grades: e.grades,
  classIds: e.classIds,
  cancelsLessons: e.cancelsLessons,
  locksSwaps: e.locksSwaps,
  skips: e.skips,
  note: e.note,
  createdBy: e.createdBy,
  createdByName: schema.users.name,
  createdByRole: schema.users.role,
};
type Row = { createdByName: string | null; createdByRole: "admin" | "teacher" | null } & Omit<SchoolEvent, "createdByName">;
// 관리자 계정은 이름 대신 '관리자'로(바뀐 기록과 같은 규칙)
export const toEvent = ({ createdByRole, createdByName, ...r }: Row): SchoolEvent => ({ ...r, createdByName: createdByRole === "admin" ? "관리자" : createdByName });

/** 날짜 범위와 겹치는 행사(취소된 것 제외) */
export async function loadEvents(from: string, to: string): Promise<SchoolEvent[]> {
  const rows = await db
    .select(columns)
    .from(e)
    .leftJoin(schema.users, eq(schema.users.id, e.createdBy))
    .where(and(isNull(e.cancelledAt), lte(e.dateFrom, to), gte(e.dateTo, from)))
    .orderBy(e.dateFrom, e.id);
  return rows.map(toEvent);
}


export type EventTab = "upcoming" | "past" | "cancelled";

/** 행사 목록 화면: 예정(오늘 이후 끝남) · 지난 행사 · 취소됨 */
export async function listEvents(tab: EventTab): Promise<(SchoolEvent & { cancelledAt: Date | null })[]> {
  const today = todayKST();
  const where = tab === "cancelled" ? isNotNull(e.cancelledAt) : tab === "past" ? and(isNull(e.cancelledAt), lt(e.dateTo, today)) : and(isNull(e.cancelledAt), gte(e.dateTo, today));
  const rows = await db
    .select({ ...columns, cancelledAt: e.cancelledAt })
    .from(e)
    .leftJoin(schema.users, eq(schema.users.id, e.createdBy))
    .where(where)
    .orderBy(...(tab === "upcoming" ? [e.dateFrom, e.id] : [desc(e.dateFrom), desc(e.id)]))
    .limit(200);
  return rows.map(({ cancelledAt, ...r }) => ({ ...toEvent(r), cancelledAt }));
}

