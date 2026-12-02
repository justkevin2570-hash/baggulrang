import { dayPlanOf, weekdayName } from "@/lib/timetable/dates";

/** 요일 바꾸기 표시: 그날 다른 요일 시간표로 운영하면 "월요일 시간표" */
export default function DayPlanMark({ date, className = "block text-xs font-semibold" }: { date: string; className?: string }) {
  const wd = dayPlanOf(date);
  if (!wd) return null;
  return (
    <span className={className} title={`이날은 ${weekdayName(wd)}요일 시간표로 운영합니다(요일 바꾸기)`}>
      {weekdayName(wd)}요일 시간표
    </span>
  );
}
