import { eventTooltip, type SchoolEvent } from "@/lib/timetable/events";

/**
 * 시간표 칸 맨 위의 행사 띠. 수업과 함께 적힌다.
 *  - 수업과 함께 적기: 연한 청록 + 왼쪽 선
 *  - 수업 하지 않음: 진한 청록 채움
 * 한 칸에 행사가 여럿이면 첫 행사 이름 + "외 n", 마우스를 올리면 모두 보인다.
 */
export default function EventBand({ events, classLabel, className = "", brief }: { events: SchoolEvent[]; classLabel: (ids: number[]) => string; className?: string; /** 학생용 보기: 마우스를 올려도 행사 이름만(메모·등록한 사람은 보이지 않게) */ brief?: boolean }) {
  if (!events.length) return null;
  const first = events.find((e) => e.cancelsLessons) ?? events[0];
  const strong = first.cancelsLessons;
  return (
    <div
      title={events.map((e) => (brief ? e.name : eventTooltip(e, classLabel))).join("\n")}
      className={`truncate px-1.5 text-center text-xs leading-[16px] font-semibold ${strong ? "bg-teal-700 text-white" : "border-l-[3px] border-teal-700 bg-[#e3f2ef] text-[#0b524c]"} ${className}`}
    >
      {first.name}
      {events.length > 1 && <span className="font-normal"> 외 {events.length - 1}</span>}
    </div>
  );
}
