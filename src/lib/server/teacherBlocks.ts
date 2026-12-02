import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatBlocks } from "@/lib/timetable/blocks";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Slot = { weekday: number; period: number };

/** 그 선생님의 교체 불가 시간을 통째로 바꾼다(빈 목록이면 모두 지움) */
export async function replaceTeacherBlocks(teacherId: number, slots: Slot[], label: string | null, tx: Tx | typeof db = db) {
  await tx.delete(schema.teacherBlocks).where(eq(schema.teacherBlocks.teacherId, teacherId));
  if (slots.length) await tx.insert(schema.teacherBlocks).values(slots.map((s) => ({ teacherId, weekday: s.weekday, period: s.period, label: label?.trim().slice(0, 30) || null })));
}

/**
 * 그 선생님 기본 수업이 교체 불가 시간에 들어 있으면 알려 줄 말(막지는 않는다).
 * @param lessons 지금 돌아가는 기본 수업
 */
export function blockLessonClash(slots: Slot[], lessons: { teacherId: number; weekday: number; period: number }[], teacherId: number, name: string): string | null {
  const hit = slots.filter((s) => lessons.some((l) => l.teacherId === teacherId && l.weekday === s.weekday && l.period === s.period));
  return hit.length ? `${name} 선생님은 교체 불가 시간 ${formatBlocks(hit)}에 기본 수업이 있습니다. 시간이 맞는지 확인해 주세요.` : null;
}
