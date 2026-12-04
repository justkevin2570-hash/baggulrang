/**
 * 백업 파일 이름과 지울 백업 고르기(자료 폴더의 backups, USB 의 '바꿀랑 백업' 폴더 공통).
 *
 * 이름: baggulrang-20270302-081500.db (초까지) · 예전 이름 baggulrang-20270302-0815.db · timetable-… · USB 는 baggulrang-20270302.db(하루 하나)
 *
 * 지우는 규칙(세대별 보관)
 *  - 가장 최근 백업부터 2일 안: 모두 남김
 *  - 백업이 있는 날 가운데 최근 30일: 날마다 마지막 것 하나
 *  - 백업이 있는 달 가운데 최근 24달: 달마다 마지막 것 하나
 *  - 백업이 20개 이하면 아무것도 지우지 않음
 * '지금'이나 달력 날짜가 아니라 '백업이 있는 날·달'로 세므로, 방학처럼 오래 껐다 켜거나 PC 시계가 미래로 튀어도
 * 예전 백업이 한꺼번에 지워지지 않는다.
 */

const NAME = /^(?:baggulrang|timetable)-(\d{4})(\d{2})(\d{2})(?:-(\d{2})(\d{2})(\d{2})?)?\.db$/;

export const BACKUP_KEEP = { recentHours: 48, dailyDays: 30, monthlyMonths: 24, minCount: 20 } as const;

/** 이름에 적힌 때(그 PC 의 벽시계 시각을 UTC 숫자로 그대로). 바꿀랑 백업 이름이 아니면 null */
export function backupTime(name: string): number | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h = "0", mi = "0", s = "0"] = m;
  const t = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  return Number.isNaN(t) ? null : t;
}

/** 지울 백업 이름들(바꿀랑 백업 이름이 아닌 파일은 건드리지 않는다) */
export function backupsToDelete(names: string[], keep: { recentHours: number; dailyDays: number; monthlyMonths: number; minCount: number } = BACKUP_KEEP): string[] {
  const list = names
    .map((name) => ({ name, t: backupTime(name) }))
    .filter((x): x is { name: string; t: number } => x.t != null)
    .sort((a, b) => b.t - a.t || b.name.localeCompare(a.name));
  if (list.length <= keep.minCount) return [];
  const ref = list[0].t;
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const month = (t: number) => new Date(t).toISOString().slice(0, 7);
  // 백업이 있는 날·달(새것부터)
  const days = [...new Set(list.map((x) => day(x.t)))].slice(0, keep.dailyDays);
  const months = [...new Set(list.map((x) => month(x.t)))].slice(0, keep.monthlyMonths);
  const keepDays = new Set(days);
  const keepMonths = new Set(months);
  const seenDay = new Set<string>();
  const seenMonth = new Set<string>();
  const out: string[] = [];
  // 새것부터 보며, 그 날·그 달의 첫 번째(= 마지막으로 만든 것)만 남긴다
  for (const { name, t } of list) {
    const d = day(t);
    const m = month(t);
    const keepIt = ref - t <= keep.recentHours * 3_600_000 || (keepDays.has(d) && !seenDay.has(d)) || (keepMonths.has(m) && !seenMonth.has(m));
    seenDay.add(d);
    seenMonth.add(m);
    if (!keepIt) out.push(name);
  }
  return out;
}

/** 자료 폴더 백업 파일 이름: baggulrang-20270302-081500.db (그 PC 시각) */
export function backupName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `baggulrang-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.db`;
}

/** USB 백업 파일 이름: 하루 하나 baggulrang-20270302.db (그 날 마지막 것으로 덮어씀) */
export function usbBackupName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `baggulrang-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.db`;
}

/** USB(다른 드라이브)에 만드는 백업 폴더 이름. 이 폴더가 있는 드라이브에는 자동 백업 때마다 복사한다 */
export const USB_FOLDER = "바꿀랑 백업";
/** 자료 폴더에 적는 USB 백업 기록(마지막으로 복사한 때·곳) */
export const USB_STATUS_FILE = "usb-backup.json";
export type UsbStatus = { at: string; file: string };
