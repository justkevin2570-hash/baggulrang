import { addDays, todayKST } from "./timetable/dates";

/** 그 날 이 시각(한국 시각)이 지나도록 백업이 없으면 밀린 것으로 본다(자동 백업은 9시부터 매시: 9시 · 10시 두 번의 기회 뒤) */
export const BACKUP_DUE_HOUR = 11;

/**
 * 백업이 밀렸는지: 마지막 백업 뒤로 수업하는 날이 하루라도 백업 없이 지나갔거나,
 * 오늘이 수업하는 날인데 11시가 지나도록 오늘 백업이 없으면 true.
 * 주말 · 수업 없는 날은 세지 않아, 연휴나 방학 뒤 아침에 괜히 알리지 않는다.
 * @param lastMs 마지막 백업 시각(없으면 null: 한 번도 백업하지 않음)
 * @param isClassDay 수업하는 날인지(평일 · 학기 안 · 종일 '수업 하지 않음' 행사가 아님)
 */
export function backupOverdue(lastMs: number | null, nowMs: number, isClassDay: (date: string) => boolean): boolean {
  const now = new Date(nowMs);
  const today = todayKST(now);
  const hour = new Date(nowMs + 9 * 3_600_000).getUTCHours();
  const todayDue = isClassDay(today) && hour >= BACKUP_DUE_HOUR;
  if (lastMs == null) return todayDue;
  const lastDay = todayKST(new Date(lastMs));
  if (lastDay >= today) return false;
  // 마지막 백업 다음 날부터 어제까지: 수업하는 날이 있었으면 그날 백업이 빠진 것(너무 오래됐으면 세지 않고 밀린 것으로)
  let d = addDays(lastDay, 1);
  for (let i = 0; d < today; i++, d = addDays(d, 1)) {
    if (i > 400 || isClassDay(d)) return true;
  }
  return todayDue;
}
