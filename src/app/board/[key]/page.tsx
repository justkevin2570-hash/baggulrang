import Link from "next/link";
import DayPlanMark from "@/components/DayPlanMark";
import { notFound } from "next/navigation";
import { getMaster, ongoingPeriod } from "@/lib/server/data";
import { dayChanges } from "@/lib/server/dayChanges";
import { loadWeek } from "@/lib/server/views";
import { addDays, formatDateLong, formatDateShort, isDateStr, nextSchoolDay, todayKST, weekStart, weekdayName, weekdayOf } from "@/lib/timetable/dates";
import { eventsForCell } from "@/lib/timetable/events";
import { groupBySet, isFixedSet } from "@/lib/timetable/sets";
import { toneOf } from "@/lib/tone";
import EventBand from "@/components/EventBand";
import LessonChip, { Legend, type ChipTone } from "@/components/LessonChip";
import AutoRefresh from "@/components/AutoRefresh";

export const metadata = { title: "학급 시간표", robots: { index: false, follow: false } };

const NO_VACANCY = new Set<string>();

/**
 * 학생용 보기(로그인 없이): 학급 시간표와 그날 바뀐 수업만 보여 준다.
 * 관리 › 학생용 보기에서 켠 주소(/board/열쇠)로만 열린다. 복무·사유·선생님별 시간표는 보여 주지 않는다.
 */
export default async function BoardPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ class?: string; date?: string }> }) {
  const { key } = await params;
  const sp = await searchParams;
  const m = await getMaster();
  if (!m.settings.publicKey || key !== m.settings.publicKey) notFound();

  const today = todayKST();
  const date = isDateStr(sp.date) ? nextSchoolDay(sp.date) : nextSchoolDay(today);
  const w = await loadWeek(date);
  const classId = m.classById.has(Number(sp.class)) ? Number(sp.class) : null;
  const cls = classId != null ? m.classById.get(classId) : undefined;
  const base = `/board/${key}`;
  const href = (q: { class?: number | null; date?: string }) => {
    const p = new URLSearchParams();
    const c = q.class === undefined ? classId : q.class;
    if (c != null) p.set("class", String(c));
    const d = q.date ?? date;
    if (d !== nextSchoolDay(today)) p.set("date", d);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  // 관리 › 학생용 보기에서 선생님 이름을 가릴 수 있다
  const show = m.settings.boardShowTeachers;
  const teacher = (id: number | null) => (show ? m.names.teacher(id) : "");
  const changes = dayChanges(w, date, show);
  const grades = [...new Set(m.classes.map((c) => c.grade))];
  const gradeOf = (c: number) => m.classById.get(c)?.grade;
  const maxPeriods = Math.max(0, ...m.engineSettings.periodsPerDay);
  const nowPeriod = w.dates.includes(today) ? ongoingPeriod(m.periods) : null;
  // '수업 하지 않음' 행사로 빠진 수업은 칸에서 지운다(행사 띠만 남음)
  const occs = classId != null ? w.occs.filter((o) => o.classIds.includes(classId) && !o.eventOff) : [];
  // 학생용 화면: 승인돼 옮겨진 교체는 평소 수업처럼(그날 바뀐 수업 목록에는 그대로 나온다)
  const tones = new Set<ChipTone>(occs.map((o) => toneOf(o, NO_VACANCY, false)));
  const thisWeek = weekStart(date);
  const dayLines = classId != null ? (changes.get(classId) ?? []) : [];
  const changedClasses = m.classes.filter((c) => changes.has(c.id));

  return (
    <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 px-4 py-5 sm:px-8 sm:py-8">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
        <div>
          <p className="eyebrow text-[12px]">
            {m.settings.schoolName} · {cls ? `${formatDateShort(w.dates[0])} – ${formatDateShort(w.dates[4])}` : formatDateLong(date)}
          </p>
          <h1 className="text-2xl leading-tight font-bold tracking-[-0.02em]">{cls ? `${cls.grade}-${cls.number} 시간표` : "학급 시간표 · 바뀐 수업"}</h1>
        </div>
        {cls && (
          <nav aria-label="주 이동" className="flex items-center print:hidden">
            <Link className="btn rounded-r-none border-r-0" href={href({ date: addDays(thisWeek, -7) })}>
              ‹ 지난주
            </Link>
            <Link className="btn rounded-none" href={href({ date: nextSchoolDay(today) })}>
              이번 주
            </Link>
            <Link className="btn rounded-l-none border-l-0" href={href({ date: addDays(thisWeek, 7) })}>
              다음 주 ›
            </Link>
          </nav>
        )}
      </header>

      {/* 반 고르기 */}
      <nav aria-label="학급" className="space-y-1.5 print:hidden">
        {grades.map((g) => (
          <div key={g} className="flex flex-wrap items-center gap-1.5">
            <span className="w-12 text-sm font-semibold text-muted">{g}학년</span>
            {m.classes
              .filter((c) => c.grade === g)
              .map((c) => (
                <Link
                  key={c.id}
                  href={href({ class: c.id })}
                  aria-current={c.id === classId ? "page" : undefined}
                  className={`mono flex min-h-10 min-w-12 items-center justify-center rounded-md border px-2 text-sm ${c.id === classId ? "border-ink bg-ink font-bold text-white" : "border-line bg-white hover:border-ink"}`}
                >
                  {c.grade}-{c.number}
                  {changes.has(c.id) && c.id !== classId && <span className="ml-1 h-1.5 w-1.5 rounded-full bg-signal" aria-label="바뀐 수업 있음" />}
                </Link>
              ))}
          </div>
        ))}
        {cls && (
          <Link href={href({ class: null })} className="inline-block pt-1 text-sm underline underline-offset-4">
            전체 반의 바뀐 수업 보기
          </Link>
        )}
      </nav>

      {cls ? (
        <>
          <section aria-labelledby="chg-h" className={`rounded-lg border p-4 text-[15px] ${dayLines.length ? "box-warn" : "border-line bg-white"}`}>
            <h2 id="chg-h" className="h2 text-base">
              {date === today ? "오늘" : formatDateShort(date)} 바뀐 수업
            </h2>
            {dayLines.length === 0 ? (
              <p className="text-muted">평소 시간표대로입니다.</p>
            ) : (
              <ul className="mt-1 space-y-0.5">
                {dayLines.map((l, i) => (
                  <li key={i}>
                    <b className="mono">{l.period}교시</b> <span className="tag border border-ink bg-white">{l.tag}</span> {l.text}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <Legend tones={tones} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] table-fixed grid-table bg-white">
              <thead>
                <tr>
                  <th className="w-12 border border-line border-r-edge print:border-r-ink border-b-edge print:border-b-ink bg-paper" />
                  {w.dates.map((d) => (
                    <th key={d} className={`border border-line border-b-edge print:border-b-ink px-1 py-1.5 text-center ${d === today ? "bg-ink text-white" : "bg-paper"}`}>
                      <Link href={href({ date: d })} className="block">
                        <span className="text-[15px] font-bold">{weekdayName(weekdayOf(d))}</span>
                        <span className="mono ml-1.5 text-[12px] font-normal">{d === today ? "오늘" : d.slice(5).replace("-", ".")}</span>
                        <DayPlanMark date={d} />
                      </Link>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: Math.max(maxPeriods, ...occs.map((o) => o.period)) }, (_, i) => i + 1).map((p) => (
                  <tr key={p}>
                    <th scope="row" className={`border border-line border-r-edge print:border-r-ink px-1 py-1 text-center font-normal ${nowPeriod === p ? "bg-ink text-white" : "bg-paper"}`}>
                      <div className="mono text-lg leading-none font-semibold">{p}</div>
                      <div className="mono mt-0.5 text-[11px] leading-none">{m.periods.find((x) => x.number === p)?.startTime}</div>
                    </th>
                    {w.dates.map((d, di) => {
                      const here = occs.filter((o) => o.date === d && o.period === p);
                      if (p > (m.engineSettings.periodsPerDay[di] ?? 0) && !here.length) return <td key={d} className="border border-line bg-faint" />;
                      const evs = eventsForCell(w.events, d, p, [cls.id], gradeOf);
                      return (
                        <td key={d} className="h-[52px] border border-line p-0 align-middle">
                          <EventBand events={evs} classLabel={m.names.classes} brief />
                          <div className="divide-y divide-line">
                            {groupBySet(here).map((g) => {
                              const first = g.items[0];
                              const tone = toneOf(first, NO_VACANCY, false);
                              const tag = first.eventOff ? "행사" : undefined;
                              // 세트수업(여러 반이 나뉘어 듣는 수업)은 한 칸으로: 이름과 과목 수
                              if (g.set && isFixedSet(first)) return <LessonChip key={`s-${g.set}`} tone={tone} tag={tag} title={g.set} sub={g.items.map((o) => m.names.subject(o.subjectId)).join("·")} />;
                              // 코티칭(한 반을 여러 선생님이 함께)
                              if (g.set) return <LessonChip key={`c-${g.set}`} tone={tone} tag={tag} title={[...new Set(g.items.map((o) => m.names.subject(o.subjectId)))].join("·")} sub={show ? g.items.map((o) => m.names.teacher(o.teacherId)).join("·") : undefined} />;
                              return g.items.map((o) => (
                                <LessonChip
                                  key={o.key}
                                  tone={toneOf(o, NO_VACANCY, false)}
                                  tag={o.eventOff ? "행사" : undefined}
                                  title={o.status === "self_study" ? "자습" : m.names.subject(o.subjectId)}
                                  sub={[o.status === "self_study" ? (o.teacherId && show ? teacher(o.teacherId) : "") : teacher(o.teacherId), o.roomId ? m.roomById.get(o.roomId)?.name : ""].filter(Boolean).join(" · ") || undefined}
                                />
                              ));
                            })}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <section aria-labelledby="all-h" className="space-y-2">
          <h2 id="all-h" className="h2">
            {date === today ? "오늘" : formatDateShort(date)} 바뀐 수업
          </h2>
          {changedClasses.length === 0 ? (
            <p className="box p-4 text-muted">바뀐 수업이 없습니다. 위에서 반을 누르면 그 반 시간표가 나옵니다.</p>
          ) : (
            <ul className="box overflow-hidden">
              {changedClasses.map((c) => (
                <li key={c.id} className="flex gap-3 border-b border-line p-3 text-[15px] last:border-b-0">
                  <Link href={href({ class: c.id })} className="mono w-12 shrink-0 font-bold underline underline-offset-4">
                    {c.grade}-{c.number}
                  </Link>
                  <ul className="min-w-0 space-y-0.5">
                    {changes.get(c.id)!.map((l, i) => (
                      <li key={i}>
                        <b className="mono">{l.period}교시</b> <span className="tag border border-ink">{l.tag}</span> {l.text}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted">위에서 반을 누르면 그 반의 한 주 시간표가 나옵니다.</p>
        </section>
      )}
      <AutoRefresh />
    </div>
  );
}
