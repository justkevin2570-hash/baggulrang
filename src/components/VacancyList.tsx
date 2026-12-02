import Link from "next/link";
import { IconCircleCheck } from "@tabler/icons-react";
import { currentNow } from "@/lib/server/data";
import { loadDays } from "@/lib/server/views";
import { addDays, formatDateShort, isSchoolDay, nextSchoolDay, todayKST } from "@/lib/timetable/dates";
import { absenceAt } from "@/lib/timetable/effective";

/** 대강이 필요한 수업을 찾아볼 날 수(오늘부터 학교 가는 날) */
const SCHOOL_DAYS = 10;
/** 목록에 보이는 줄 수(넘으면 '외 n건') */
const MAX_ROWS = 12;

/**
 * 관리자: 앞으로 대강이 필요한 수업(복무인 선생님 수업) 목록.
 * 줄을 누르면 교체 화면에서 그 수업의 과목/교사 수정 창이 열린다.
 */
export default async function VacancyList({ pending }: { pending: Set<string> }) {
  const today = todayKST();
  const dates: string[] = [];
  for (let d = nextSchoolDay(today); dates.length < SCHOOL_DAYS; d = addDays(d, 1)) if (isSchoolDay(d)) dates.push(d);
  const w = await loadDays(dates);
  const now = currentNow(w.m.periods);
  // 이미 지난 교시는 뺀다
  const list = w.vacancies.filter((o) => o.date > now.date || (o.date === now.date && o.period >= now.period));
  const todayN = list.filter((o) => o.date === today).length;
  if (!list.length) {
    return <p className="box flex items-center gap-2 px-4 py-2.5 text-sm text-muted print:hidden"><IconCircleCheck size={17} stroke={1.75} className="text-green-700" aria-hidden />앞으로 {SCHOOL_DAYS}일 동안 대강이 필요한 수업이 없습니다.</p>;
  }
  return (
    <section aria-labelledby="vac-h" className="box-pink p-4 print:hidden">
      <h2 id="vac-h" className="text-base font-bold">
        대강이 필요한 수업 {list.length}건{todayN ? <span className="text-[#b42318]"> · 오늘 {todayN}건</span> : null}
      </h2>
      <p className="mb-2 text-xs text-muted">복무(출장·병가 등)인 선생님의 수업입니다. 누르면 교체 화면에서 과목/교사 수정 창이 열립니다.</p>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {list.slice(0, MAX_ROWS).map((o) => {
          const abs = o.teacherId != null ? absenceAt(w.absences, o.teacherId, o.date, o.period) : undefined;
          const asked = pending.has(o.key);
          return (
            <li key={o.key}>
              <Link
                href={`/swap?pick=${encodeURIComponent(o.key)}&cover=1`}
                className="flex min-h-11 items-center gap-2 rounded-md border border-edge bg-white px-3 py-1.5 text-sm hover:bg-paper"
              >
                <span className={`mono shrink-0 font-semibold ${o.date === today ? "text-[#b42318]" : ""}`}>
                  {o.date === today ? "오늘" : formatDateShort(o.date)} {o.period}교시
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {w.m.names.classes(o.classIds)} {w.m.names.subject(o.subjectId)} · {w.m.names.teacher(o.teacherId)}
                  {abs ? <span className="text-muted"> ({abs.type})</span> : null}
                </span>
                {asked ? <span className="tag shrink-0">신청 중</span> : <span className="shrink-0 text-xs font-semibold underline underline-offset-4">대강 넣기</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      {list.length > MAX_ROWS && <p className="mt-2 text-xs text-muted">외 {list.length - MAX_ROWS}건은 날짜를 넘기며 시간표에서 확인하세요.</p>}
    </section>
  );
}
