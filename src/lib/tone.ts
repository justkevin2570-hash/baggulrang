import type { ChipTone } from "@/components/LessonChip";
import type { Occurrence } from "@/lib/timetable/types";

/**
 * 칸 색. showChanges 가 false 면 승인돼 이미 옮겨진 교체(moved)를 평소 수업처럼 그린다
 * (남의 시간표에서는 바뀐 줄 모르게). 대강·자습·결강은 누구에게나 그대로 보인다.
 */
export function toneOf(o: Occurrence, vacantKeys: Set<string>, showChanges = true): ChipTone {
  if (o.eventOff) return "cancel"; // 행사로 수업 없음
  if (vacantKeys.has(o.key)) return "vacant";
  if (o.status === "cancel") return "cancel";
  if (o.status === "self_study") return "self_study";
  if (o.substituted) return "substitute";
  if (o.moved) return showChanges ? "swap" : "normal";
  return "normal";
}

/**
 * 교체 표시(옮겨 온 수업의 '교체'·'원래 ○교시', 빠져나간 자리의 흔적, '변경')를 보여 줄지.
 * 관리자는 언제나, 선생님은 내 시간표(내 줄)에서만.
 */
export function showsChanges(user: { role: string; teacherId: number | null }, view: "teacher" | "class", id: number): boolean {
  return user.role === "admin" || (view === "teacher" && user.teacherId != null && id === user.teacherId);
}
