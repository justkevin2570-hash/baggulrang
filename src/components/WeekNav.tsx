import Link from "next/link";
import { addDays, weekdayName, weekdayOf } from "@/lib/timetable/dates";

/** 한 주의 날짜를 정사각형 칸으로 보여 주는 날짜 선택. marked 날짜에는 대강이 필요한 수업 표시(분홍 점)가 붙는다. */
export default function WeekNav({ week, selected, today, hrefBase, marked = new Set<string>() }: { week: string[]; selected: string; today: string; hrefBase: string; marked?: Set<string> }) {
  const href = (d: string) => `${hrefBase}${d}`;
  const cell = "relative flex h-16 w-[52px] flex-col items-center justify-center border border-l-0 border-edge sm:w-16"; // 375px 폭에서도 한 줄에 들어가게
  return (
    <nav aria-label="날짜 선택" className="flex items-stretch">
      <Link href={href(addDays(week[0], -7))} aria-label="지난주" className="flex rounded-l-md h-16 w-9 items-center sm:w-11 justify-center border border-edge text-lg">
        ‹
      </Link>
      {week.map((d) => {
        const on = d === selected;
        return (
          <Link key={d} href={href(d)} aria-current={on ? "date" : undefined} className={`${cell} ${on ? "bg-ink text-white" : "bg-white hover:bg-paper"}`}>
            <span className={`text-xs ${on ? "" : "text-muted"}`}>
              {weekdayName(weekdayOf(d))}
              {d === today && " · 오늘"}
            </span>
            <span className="mono text-xl font-semibold">{Number(d.slice(8))}</span>
            {marked.has(d) && <span aria-label="대강이 필요한 수업 있음" className="absolute top-1.5 right-1.5 h-2 w-2 bg-pink-400" />}
          </Link>
        );
      })}
      <Link href={href(addDays(week[0], 7))} aria-label="다음 주" className="flex rounded-r-md h-16 w-9 items-center sm:w-11 justify-center border border-l-0 border-edge text-lg">
        ›
      </Link>
    </nav>
  );
}
