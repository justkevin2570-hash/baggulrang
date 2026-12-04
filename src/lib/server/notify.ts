import "server-only";
import { and, inArray, isNotNull, eq, lt } from "drizzle-orm";
import type { Op } from "@/lib/timetable/types";
import { db, schema } from "@/db";

/** 앱 안 알림을 남긴다. */
export async function notifyUsers(userIds: number[], n: { title: string; body: string; url?: string }) {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return;
  await db.insert(schema.notifications).values(ids.map((userId) => ({ userId, title: n.title, body: n.body, url: n.url ?? null })));
  await pruneNotifications();
}

/** 읽은 소식을 남겨 두는 날 수 */
const KEEP_DAYS = 120;
/** 안 읽은 소식도 이 날 수가 지나면 지운다(10차 점검 AE14: 아무도 안 읽는 계정의 소식이 끝없이 쌓이지 않게) */
const KEEP_UNREAD_DAYS = 180;
const PRUNE_EVERY_MS = 60 * 60_000;
const pruned = globalThis as unknown as { __notifyPrunedAt?: number };

/** 오래된 소식 지우기. 한 시간에 한 번만(만든 때 색인으로 오래된 것만 본다) */
export async function pruneNotifications(now = Date.now()) {
  if (pruned.__notifyPrunedAt && now - pruned.__notifyPrunedAt < PRUNE_EVERY_MS) return;
  pruned.__notifyPrunedAt = now;
  const n = schema.notifications;
  await db.delete(n).where(lt(n.createdAt, new Date(now - KEEP_UNREAD_DAYS * 86400_000)));
  await db.delete(n).where(and(isNotNull(n.readAt), lt(n.createdAt, new Date(now - KEEP_DAYS * 86400_000))));
}

/** 신청에 수업이 든 다른 선생님들(상대 수업 선생님, 대강·자습 감독을 맡을 선생님)의 사용자 id. 신청한 사람은 뺀다 */
export async function counterpartUsers(r: { teacherId: number; requestedBy: number; ops: Op[] }, lessonTeacher: Map<number, number>): Promise<number[]> {
  const ids = r.ops.flatMap((op) => [lessonTeacher.get(op.lessonId), op.teacherId]).filter((x): x is number => x != null && x !== r.teacherId);
  return (await usersOfTeachers(ids)).filter((u) => u !== r.requestedBy);
}

/** 상대 선생님께: 선생님 수업이 든 신청이 없던 일이 되었다고 알린다(신청할 때 미리 알렸으므로) */
export async function notifyCounterparts(r: { teacherId: number; requestedBy: number; ops: Op[]; summary: string }, lessonTeacher: Map<number, number>, why: string) {
  await notifyUsers(await counterpartUsers(r, lessonTeacher), { title: "선생님 수업이 든 교체 신청이 없던 일이 되었습니다", body: `${why}: ${r.summary}`, url: "/requests" });
}

/** 교사 id → 사용자 id */
export async function usersOfTeachers(teacherIds: number[]): Promise<number[]> {
  const ids = [...new Set(teacherIds)];
  if (!ids.length) return [];
  const rows = await db.select({ id: schema.users.id }).from(schema.users).where(inArray(schema.users.teacherId, ids));
  return rows.map((r) => r.id);
}

export async function adminUserIds(): Promise<number[]> {
  const rows = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.role, "admin"));
  return rows.map((r) => r.id);
}
