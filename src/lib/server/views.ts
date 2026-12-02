import "server-only";
import { schoolDaysOfWeek } from "@/lib/timetable/dates";
import { absenceAt, buildOccurrences, findVacancies } from "@/lib/timetable/effective";
import type { Occurrence } from "@/lib/timetable/types";
import { markEventOff } from "@/lib/timetable/events";
import { getMaster, loadAbsences, loadOverrides, toEngineAbsences } from "./data";
import { loadEvents } from "./eventRows";

/** 날짜 목록에 대한 실제 시간표·복무·결원·행사 */
export async function loadDays(dates: string[]) {
  const m = await getMaster();
  const from = dates[0];
  const to = dates.at(-1)!;
  const [overrides, absenceRows, events] = await Promise.all([loadOverrides(from, to), loadAbsences(from, to), loadEvents(from, to)]);
  const absences = toEngineAbsences(absenceRows);
  // '수업 하지 않음' 행사 시간 수업은 eventOff 로 표시(결원 아님)
  // 관리자가 '삭제'했거나 결강으로 정한 수업은 화면에 아무것도 적지 않는다(칸이 빈다. 기록은 바뀐 기록·결재용 표에 남음)
  const occs = markEventOff(buildOccurrences(m.lessons, overrides, dates), events, (c) => m.classById.get(c)?.grade).filter((o) => !o.removed && o.status !== "cancel");
  const vacancies = findVacancies(occs, absences);
  const vacantKeys = new Set(vacancies.map((v) => v.key));

  // 원래 자리에서 빠져나간 수업(이동됨/대강 넘김) - 화면에 흐리게 표시
  const ghosts: Occurrence[] = [];
  const dateSet = new Set(dates);
  const allOverrides = overrides.filter((o) => dateSet.has(o.date));
  const lessonById = new Map(m.lessons.map((l) => [l.id, l]));
  for (const ov of allOverrides) {
    const l = lessonById.get(ov.lessonId);
    if (!l) continue;
    if (ov.targetDate || ov.targetPeriod) {
      ghosts.push({
        key: `${l.id}@${ov.date}`,
        lessonId: l.id,
        origDate: ov.date,
        origPeriod: l.period,
        origTeacherId: l.teacherId,
        date: ov.date,
        period: l.period,
        teacherId: l.teacherId,
        subjectId: l.subjectId,
        roomId: l.roomId,
        groupName: l.groupName,
        classIds: l.classIds,
        status: "normal",
        moved: true,
        substituted: false,
        bundleId: ov.bundleId,
      });
    }
  }
  return { m, occs, absences, absenceRows, vacancies, vacantKeys, ghosts, overrides, events };
}

export async function loadWeek(date: string) {
  const dates = schoolDaysOfWeek(date);
  return { dates, ...(await loadDays(dates)) };
}

export type Days = Awaited<ReturnType<typeof loadDays>>;

export function isAbsent(d: Days, teacherId: number, date: string, period: number) {
  return absenceAt(d.absences, teacherId, date, period);
}
