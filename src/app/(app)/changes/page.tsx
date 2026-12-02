import Link from "next/link";
import { requireUser } from "@/lib/server/auth";
import { loadDays } from "@/lib/server/views";
import { dayChanges } from "@/lib/server/dayChanges";
import PrintButton from "@/components/PrintButton";
import { formatDateLong, isDateStr, nextSchoolDay, schoolDaysOfWeek, todayKST } from "@/lib/timetable/dates";
import { eventDatesLabel, eventPeriodsLabel, eventScopeLabel } from "@/lib/timetable/events";
import WeekNav from "@/components/WeekNav";
import AutoRefresh from "@/components/AutoRefresh";

export const metadata = { title: "오늘 바뀐 수업" };

/** 하루치 바뀐 수업 모아 보기(반별): 담임이 학생에게 알리거나 교무실에 붙일 때 */
export default async function ChangesPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const today = todayKST();
  const date = isDateStr(sp.date) ? sp.date : nextSchoolDay(today);
  const d = await loadDays([date]);
  const { m } = d;
  const byClass = dayChanges(d, date);
  const classes = m.classes.filter((c) => byClass.has(c.id));
  const events = d.events.filter((ev) => ev.dateFrom <= date && ev.dateTo >= date);
  const total = new Set([...byClass.values()].flat().map((l) => `${l.period}${l.tag}${l.text}`)).size;

  return (
    <div className="mx-auto flex max-w-[820px] flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
        <div>
          <p className="eyebrow text-[12px]">바뀐 수업 · 반별</p>
          <h1 className="text-2xl leading-tight font-bold tracking-[-0.02em]">{formatDateLong(date)}</h1>
        </div>
        {/* 좁은 화면에서는 날짜 띠가 한 줄을 다 쓰고 인쇄 단추는 아래로 */}
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <WeekNav week={schoolDaysOfWeek(date)} selected={date} today={today} hrefBase="/changes?date=" />
          <PrintButton className="btn whitespace-nowrap" label="인쇄" />
        </div>
      </div>
      <p className="text-sm text-muted print:hidden">
        이 날 시간표가 평소와 다른 반만 나옵니다. <Link href={`/timetable?view=class&id=all&date=${date}`} className="underline underline-offset-4">전체 학급 시간표 보기</Link>
      </p>

      {events.length > 0 && (
        <section className="box p-4 text-[15px]">
          <h2 className="h2 mb-1 text-base">행사</h2>
          <ul>
            {events.map((ev) => (
              <li key={ev.id}>
                <b>{ev.name}</b> · {eventDatesLabel(ev)} {eventPeriodsLabel(ev.periods)} · {eventScopeLabel(ev, m.names.classes)}
                {ev.cancelsLessons ? " · 수업 하지 않음" : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      {classes.length === 0 ? (
        <p className="box p-4 text-muted">이 날은 바뀐 수업이 없습니다.</p>
      ) : (
        <>
          <p className="text-sm text-muted">바뀐 수업 {total}건 · {classes.length}개 반</p>
          <table className="w-full grid-table bg-white text-[15px]">
            <thead>
              <tr>
                <th className="w-20 border border-line border-b-edge print:border-b-ink bg-paper px-2 py-1.5 text-left">반</th>
                <th className="w-16 border border-line border-b-edge print:border-b-ink bg-paper px-2 py-1.5">교시</th>
                <th className="w-20 border border-line border-b-edge print:border-b-ink bg-paper px-2 py-1.5">구분</th>
                <th className="border border-line border-b-edge print:border-b-ink bg-paper px-2 py-1.5 text-left">내용</th>
              </tr>
            </thead>
            <tbody>
              {classes.flatMap((c) => {
                const lines = byClass.get(c.id)!;
                return lines.map((l, i) => (
                  <tr key={`${c.id}-${i}`}>
                    {i === 0 && (
                      <th scope="rowgroup" rowSpan={lines.length} className="border border-line px-2 py-1.5 text-left align-top font-bold">
                        {c.grade}-{c.number}
                      </th>
                    )}
                    <td className="mono border border-line px-2 py-1.5 text-center">{l.period}</td>
                    <td className="border border-line px-2 py-1.5 text-center text-sm font-semibold">{l.tag}</td>
                    <td className="border border-line px-2 py-1.5">{l.text}</td>
                  </tr>
                ));
              })}
            </tbody>
          </table>
        </>
      )}
      <AutoRefresh />
    </div>
  );
}
