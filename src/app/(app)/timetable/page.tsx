import Link from "next/link";
import DayPlanMark from "@/components/DayPlanMark";
import { requireUser, type SessionUser } from "@/lib/server/auth";
import { loadOpenRequests } from "@/lib/server/changes";
import { currentNow, ongoingPeriod, visibleAbsences } from "@/lib/server/data";
import { loadDays, loadWeek } from "@/lib/server/views";
import { addDays, formatDateShort, isDateStr, nextSchoolDay, schoolDaysOfWeek, todayKST, weekStart, weekdayName, weekdayOf, lessonWeekday } from "@/lib/timetable/dates";
import { redirect } from "next/navigation";
import { getMaster } from "@/lib/server/data";
import PrintButton from "@/components/PrintButton";
import DateJump from "@/components/DateJump";
import { absenceAt } from "@/lib/timetable/effective";
import { blockAt, formatBlocks } from "@/lib/timetable/blocks";
import { eventsForCell } from "@/lib/timetable/events";
import { describeSet, groupBySet, isFixedSet, setMembersOf, teacherClassLabel } from "@/lib/timetable/sets";
import { occKey, type Occurrence } from "@/lib/timetable/types";
import { showsChanges, toneOf } from "@/lib/tone";
import { groupTeachersByDept } from "@/lib/timetable/teacherGroups";
import LessonChip, { BlockTag, Legend, type ChipTone } from "@/components/LessonChip";
import SetFrame, { setLetter } from "@/components/SetFrame";
import WeekNav from "@/components/WeekNav";
import ViewSwitch from "@/components/ViewSwitch";
import { isPhone } from "@/lib/server/device";
import { PC_ONLY_MESSAGE } from "@/lib/device";
import EventBand from "@/components/EventBand";
import NewsBand from "@/components/NewsBand";
import TimetablePicker from "./TimetablePicker";

export const metadata = { title: "시간표" };

type View = "teacher" | "class";

/** 눌러서 교체 화면으로 갈 수 있는 수업인가: 관리자는 모든 수업, 교사는 본인 수업. 지난·자습·결강·신청 중 수업은 제외(이미 바뀐 수업도 다시 바꿀 수 있다) */
function swapHref(o: Occurrence, user: SessionUser, now: { date: string; period: number }, pending: Set<string>, phone: boolean): string | undefined {
  // 수업 교체는 PC에서만(휴대폰에서는 시간표를 보기만)
  if (phone) return undefined;
  if (user.role !== "admin" && o.teacherId !== user.teacherId) return undefined;
  if (o.status !== "normal" || o.eventOff || pending.has(o.key)) return undefined;
  if (o.date < now.date || (o.date === now.date && o.period < now.period)) return undefined;
  return `/swap?pick=${encodeURIComponent(o.key)}`;
}

/** 내 수업(관리자는 모든 수업)인데 누를 수 없을 때 그 까닭: 누르면 잠깐 보여 준다 */
function swapWhy(o: Occurrence, user: SessionUser, now: { date: string; period: number }, pending: Set<string>, phone: boolean): string | undefined {
  if (user.role !== "admin" && o.teacherId !== user.teacherId) return undefined;
  if (swapHref(o, user, now, pending, phone)) return undefined;
  if (phone && swapHref(o, user, now, pending, false)) return PC_ONLY_MESSAGE;
  if (o.date < now.date || (o.date === now.date && o.period < now.period)) return "지난 수업은 바꿀 수 없습니다";
  if (pending.has(o.key)) return "신청 중인 수업입니다(신청 내역에서 확인)";
  if (o.eventOff) return "행사로 수업이 없는 시간입니다";
  if (o.status !== "normal") return "자습·결강으로 바뀐 수업입니다. 다시 바꾸려면 관리자에게 문의하세요";
  return undefined;
}

export default async function TimetablePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const phone = await isPhone();
  const sp = await searchParams;
  // 주소의 날짜가 잘못됐으면 오늘로
  const date = isDateStr(sp.date) ? sp.date : nextSchoolDay(todayKST());
  const view: View = sp.view === "class" ? "class" : "teacher";
  // 교사는 내 시간표, 관리자(교사 아님)는 전체 선생님 하루 보기로 시작
  const idParam = sp.id ?? (view === "teacher" && user.teacherId ? String(user.teacherId) : "all");
  const open = await loadOpenRequests();
  const pending = new Set(open.flatMap((r) => r.ops.map((op) => occKey(op.lessonId, op.date))));

  if (idParam === "all") return <DailyMatrix view={view} date={date} user={user} pending={pending} />;
  // 없는 선생님·학급 번호(잘못된 주소, 지워진 사람)는 전체 보기로 돌린다
  const m0 = await getMaster();
  if (!(view === "teacher" ? m0.teacherById : m0.classById).has(Number(idParam))) redirect(`/timetable?view=${view}&id=all&date=${date}`);

  const w0 = await loadWeek(date);
  const w = { ...w0, absences: visibleAbsences(w0.absences, user, w0.m.settings.showAbsenceType) };
  const { m } = w;
  const id = Number(idParam);
  const now = currentNow(m.periods);
  const today = todayKST();
  const maxPeriods = Math.max(...m.engineSettings.periodsPerDay);
  const gradeOf = (c: number) => m.classById.get(c)?.grade;

  const match = (o: Occurrence) => (view === "teacher" ? o.teacherId === id : o.classIds.includes(id));
  // '수업 하지 않음' 행사로 빠진 수업은 칸에서 지운다(행사 띠만 남음)
  const occs = w.occs.filter((o) => match(o) && !o.eventOff);
  // 교체 표시는 관리자와 내 시간표에서만. 남의 시간표에서는 옮겨진 수업을 평소 수업처럼(빠져나간 자리도 빈칸)
  const changesShown = showsChanges(user, view, id);
  // 원래 자리에서 빠진 수업(이동) + 다른 교사에게 넘어간 수업(대강)
  const ghosts = [
    ...w.ghosts.filter((g) => (view === "teacher" ? g.origTeacherId === id : match(g))),
    ...(view === "teacher" ? w.occs.filter((o) => o.origTeacherId === id && o.teacherId !== id && !o.moved) : []),
  ].filter((g) => changesShown || !g.moved);
  const tones = new Set<ChipTone>([...occs.map((o) => toneOf(o, w.vacantKeys, changesShown)), ...(ghosts.length ? (["ghost"] as ChipTone[]) : [])]);

  const mine = view === "teacher" && id === user.teacherId;
  const title = view === "teacher" ? `${m.names.teacher(id)} 선생님` : `${m.names.classes([id])} 학급`;
  const thisWeek = weekStart(date);
  const nowPeriod = w.dates.includes(today) ? ongoingPeriod(m.periods) : null;
  const canSwapAny = occs.some((o) => swapHref(o, user, now, pending, phone));
  const day = w.dates.includes(date) ? date : w.dates[0];
  const q = (d: string) => ({ query: { view, id: idParam, date: d } });

  /** 흔적 칸 아래 줄: 어디로 갔는지·누가 맡았는지 */
  const traceText = (g: Occurrence) => {
    const who = view === "teacher" ? classLabel(m, g) : m.names.teacher(g.origTeacherId);
    if (g.moved) {
      const live = w.occs.find((o) => o.key === g.key);
      const at = !live ? "다른 시간" : w.dates.includes(live.date) ? `${weekdayName(weekdayOf(live.date))} ${live.period}교시` : `${formatDateShort(live.date)} ${live.period}교시`;
      // "7교시로" / "다른 시간으로"(받침 있는 '간' 뒤는 '으로')
      return `${who} · → ${at}${live ? "로" : "으로"}`;
    }
    if (g.status === "self_study") return `${who} · → 자습${g.teacherId ? `(${m.names.teacher(g.teacherId)})` : ""}`;
    return `${who} · → ${m.names.teacher(g.teacherId)} 대강`;
  };
  /** 학급 시간표 선생님 줄: 대강·자습이면 그 사실을 */
  const coverText = (o: Occurrence) =>
    // "대강"·"자습" 표시는 칸 오른쪽 위에 따로 붙으므로 여기서는 누구 대신인지만
    o.status === "self_study" ? (o.teacherId ? m.names.teacher(o.teacherId) : "") : o.substituted ? `${m.names.teacher(o.teacherId)} (원래 ${m.names.teacher(o.origTeacherId)})` : m.names.teacher(o.teacherId);

  /** 한 칸(날짜·교시)의 내용: 주간 표와 휴대폰 하루 보기가 같이 쓴다 */
  const cell = (d: string, p: number) => {
    const here = occs.filter((o) => o.date === d && o.period === p);
    const ghostHere = ghosts.filter((o) => o.date === d && o.period === p);
    // 복무(출장 등)는 그 선생님 수업이 있던 칸에만 적는다(공강 시간에는 적지 않음)
    const abs = view === "teacher" && (here.length > 0 || ghostHere.length > 0) ? absenceAt(w.absences, id, d, p) : undefined;
    // 행사: 학급은 그 반이 대상인 것, 선생님은 전체 행사 + 그 칸 수업 반이 대상인 것
    const evs = eventsForCell(w.events, d, p, view === "teacher" ? [...new Set(here.flatMap((o) => o.classIds))] : [id], gradeOf);
    return {
      abs,
      // 흔적만 있는 칸(수업이 빠져나간 원래 자리): 칸 전체를 연한 분홍으로, 글자 없이
      traceOnly: !here.length && ghostHere.length > 0,
      traceTip: !here.length && ghostHere.length ? ghostHere.map((g) => `원래 ${subjectLabel(m, g)} ${traceText(g)}`).join(" / ") : undefined,
      empty: !here.length && !ghostHere.length && !evs.length,
      // 행사만 있고 수업은 없는 칸: 수업 블록처럼 보이지 않게 빈칸 위에 행사 이름만
      eventOnly: !here.length && !ghostHere.length && evs.length > 0,
      body: (
        <div className="flex h-full flex-col">
          <EventBand events={evs} classLabel={m.names.classes} />
          <div className="flex flex-1 flex-col justify-center divide-y divide-line">
            {/* 복무(출장 등): 과목 이름과 같은 글자(14px·600) */}
            {abs && <div className="px-2.5 pt-1.5 text-center text-sm leading-tight font-semibold text-red-700">{abs.type}</div>}
            {groupBySet(here).map((g) => {
              const chips = g.items.map((o) => (
                <LessonChip
                  key={o.key}
                  tone={toneOf(o, w.vacantKeys, changesShown)}
                  tag={o.eventOff ? "행사" : pending.has(o.key) ? "신청 중" : changesShown && o.edited && o.status === "normal" && !o.moved && !o.substituted ? "변경" : undefined}
                  title={subjectLabel(m, o)}
                  sub={`${view === "teacher" ? `${classLabel(m, o)}${o.substituted && o.origTeacherId !== id ? ` · ${m.names.teacher(o.origTeacherId)} 대신` : ""}` : coverText(o)}${o.roomId && m.roomById.get(o.roomId) ? ` · ${m.roomById.get(o.roomId)!.name}` : ""}`}
                  showExtra
                  badge={g.set && !isFixedSet(o) ? "코" : view === "teacher" && g.set && isFixedSet(o) ? setLetter(g.set) : undefined}
                  badgeSquare={!!g.set && !isFixedSet(o)}
                  extra={[g.set ? `${g.set} ${isFixedSet(o) ? "세트수업" : "코티칭"}` : null, changesShown && o.moved ? `원래 ${formatDateShort(o.origDate)} ${o.origPeriod}교시` : null, o.substituted ? `원래 ${m.names.teacher(o.origTeacherId)} 선생님` : null]
                    .filter(Boolean)
                    .join(" · ")}
                  href={swapHref(o, user, now, pending, phone)}
                  why={swapWhy(o, user, now, pending, phone)}
                />
              ));
              // 코티칭(한 반을 여러 선생님이 함께): 묶음 틀 없이 네모 "코" 표시. 학급 시간표에서는 한 칸으로 합친다
              if (g.set && !isFixedSet(g.items[0])) return view === "class" ? coChip(m, g.set, g.items, toneOf(g.items[0], w.vacantKeys, changesShown), swapHref(g.items[0], user, now, pending, phone)) : chips;
              // 선생님 시간표의 세트수업은 본인 반·과목이 분명하니 일반 수업처럼(묶음 틀 없이)
              return g.set && !(view === "teacher" && isFixedSet(g.items[0])) ? (
                <SetFrame key={`set-${g.set}`} name={g.set} fixed={isFixedSet(g.items[0])} collapsed={view === "class" && isFixedSet(g.items[0])} info={describeSet(setMembersOf(w.occs, g.items[0]), m.names)}>
                  {chips}
                </SetFrame>
              ) : (
                chips
              );
            })}
            {/* 흔적(수업이 빠져나간 자리)은 칸 색으로만 보여 준다(글자 없음) */}
          </div>
        </div>
      ),
    };
  };

  return (
    <div className="mx-auto flex w-full max-w-[900px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {user.role === "admin" && !phone && <ViewSwitch current="view" hint={false} teacherId={view === "teacher" ? id : null} classId={view === "class" ? id : null} />}
        {/* 휴대폰에서는 표가 화면 위쪽에서 시작하도록 제목을 한 줄로 줄인다 */}
        <div className="flex w-full items-baseline gap-2 sm:block sm:w-auto">
          <p className="eyebrow order-2 text-[12px]">
            <span className="hidden sm:inline print:inline">{mine ? "내 시간표" : view === "teacher" ? "선생님 시간표" : "학급 시간표"} · </span>
            {formatDateShort(w.dates[0])} – {formatDateShort(w.dates[4])}
          </p>
          <h1 className="text-xl leading-tight font-bold tracking-[-0.02em] sm:text-2xl">{title}</h1>
          {/* 휴대폰: 날짜 칸 대신 작은 '날짜' 버튼(멀리 있는 주로 바로 가기) */}
          <DateJump className="order-3 ml-auto shrink-0 sm:hidden print:hidden" date={date} hrefBase={`/timetable?view=${view}&id=${idParam}&date=`} />
        </div>
        <div className="ml-auto hidden gap-2 sm:flex print:hidden">
          <PrintButton className="btn" label="인쇄" />
          <Link className="btn" href={`/changes?date=${day}`}>
            바뀐 수업
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 print:hidden">
        <TimetablePicker
          view={view}
          id={idParam}
          date={date}
          teachers={pickerTeachers(m)}
          classes={pickerClasses(m)}
          myTeacherId={user.teacherId}
        />
        <nav aria-label="주 이동" className="flex items-center">
          <Link className="btn mr-2 sm:hidden" href={`/changes?date=${day}`}>
            바뀐 수업
          </Link>
          <Link className="btn rounded-r-none border-r-0" href={q(addDays(thisWeek, -7))}>
            ‹ 지난주
          </Link>
          <Link className="btn rounded-none" href={q(nextSchoolDay(today))}>
            이번 주
          </Link>
          <Link className="btn rounded-l-none border-l-0" href={q(addDays(thisWeek, 7))}>
            다음 주 ›
          </Link>
        </nav>
      </div>

      <NewsBand user={user} />
      {(canSwapAny || tones.size > 0) && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 print:hidden">
          {canSwapAny && <p className="hidden text-[13px] text-muted sm:block">› 표시가 있는 수업을 누르면 교체 화면으로 넘어갑니다.</p>}
          <Legend tones={tones} />
        </div>
      )}

      {/* 휴대폰: 하루씩 */}
      <div className="sm:hidden print:hidden">
        <nav aria-label="요일" className="mb-3 seg grid grid-cols-5 overflow-hidden border border-edge">
          {w.dates.map((d, i) => (
            <Link key={d} href={q(d)} aria-current={d === day ? "date" : undefined} className={`flex min-h-10 flex-col items-center justify-center ${i > 0 ? "border-l border-edge" : ""} ${d === day ? "bg-ink text-white" : "bg-white"}`}>
              <span className="text-sm font-bold">{weekdayName(weekdayOf(d))}</span>
              <span className="mono text-[11px]">{d === today ? "오늘" : d.slice(5).replace("-", ".")}</span>
              <DayPlanMark date={d} className="text-[11px] leading-none font-semibold" />
            </Link>
          ))}
        </nav>
        <ol className="box overflow-hidden">
          {Array.from({ length: Math.max(m.engineSettings.periodsPerDay[w.dates.indexOf(day)] ?? 0, ...occs.filter((o) => o.date === day).map((o) => o.period)) }, (_, i) => i + 1).map((p) => {
            const c = cell(day, p);
            const block = view === "teacher" ? blockAt(m.allBlocks, id, day, p) : undefined;
            return (
              <li key={p} title={c.traceTip} className={`flex border-b border-line last:border-b-0 ${c.abs ? "bg-pink-50" : c.traceOnly ? "bg-red-100" : block && c.empty ? "hatch-block" : ""}`}>
                <div className={`flex w-12 shrink-0 flex-col justify-center px-2 py-1 ${day === today && nowPeriod === p ? "bg-ink text-white" : "bg-paper"}`}>
                  <span className="mono text-lg leading-none font-semibold">{p}</span>
                  <span className="mono mt-1 text-[11px]">{m.periods.find((x) => x.number === p)?.startTime}</span>
                </div>
                <div className="min-h-12 min-w-0 flex-1">
                  {c.empty ? <div className="px-3 py-3 text-sm text-muted">{block ? `수업 없음 · 교체 불가 시간${block.label ? `(${block.label})` : ""}` : "수업 없음"}</div> : c.body}
                  {/* 수업이 빠져나간 자리: 휴대폰에서는 어디로 갔는지 글로 적는다 */}
                  {c.traceTip && <div className="px-3 py-2 text-xs text-[#7a260c]">{c.traceTip}</div>}
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {canSwapAny && <p className="text-[13px] text-muted sm:hidden">› 표시가 있는 수업을 누르면 교체 화면으로 넘어갑니다.</p>}

      {/* 넓은 화면: 주간 표(인쇄할 때도 이 표) */}
      <div className="hidden overflow-x-auto pb-2 sm:block print:block print:pb-0">
        {/* 요일 칸은 화면에 맞춰 128~169px: 작은 화면에서도 9자 과목명이 들어가고, 큰 모니터에서는 너무 벌어지지 않게 */}
        <table className="w-full min-w-[696px] max-w-[900px] table-fixed grid-table board bg-white">
          <thead>
            <tr>
              <th className="w-14 border border-line border-r-edge print:border-r-ink border-b-edge print:border-b-ink bg-paper" />
              {w.dates.map((d) => (
                <th key={d} className={`border border-line border-b-edge print:border-b-ink px-2.5 py-1.5 text-center ${d === today ? "bg-ink text-white" : "bg-paper"}`}>
                  <span className="text-[15px] font-bold">{weekdayName(weekdayOf(d))}</span>
                  <span className="mono ml-2 text-[13px] font-normal">{d.slice(5).replace("-", ".")}</span>
                  {d === today && <span className="ml-2 text-xs font-normal">오늘</span>}
                  <DayPlanMark date={d} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: maxPeriods }, (_, i) => i + 1).map((p) => (
              <tr key={p}>
                <th scope="row" className={`border border-line border-r-edge print:border-r-ink px-1.5 py-1 text-center align-middle font-normal ${nowPeriod === p ? "bg-ink text-white" : "bg-paper"}`}>
                  <div className="mono text-lg leading-none font-semibold">{p}</div>
                  <div className="mono mt-0.5 text-[11px] leading-none">{m.periods.find((x) => x.number === p)?.startTime}</div>
                </th>
                {w.dates.map((d, di) => {
                  if (p > (m.engineSettings.periodsPerDay[di] ?? 0) && !occs.some((o) => o.date === d && o.period === p)) return <td key={d} className="border border-line print:bg-faint" />;
                  const c = cell(d, p);
                  // 교체 불가 시간(겸임 등): 빈 칸이면 빗금 + 가운데 사유
                  const block = view === "teacher" ? blockAt(m.allBlocks, id, d, p) : undefined;
                  return (
                    <td
                      key={d}
                      title={[c.traceTip, block ? `교체 불가 시간${block.label ? `(${block.label})` : ""}` : ""].filter(Boolean).join(" · ") || undefined}
                      className="h-[56px] border border-line p-[3px] align-middle print:h-[52px] print:p-0"
                    >
                      <div className={`tile ${c.abs ? "bg-pink-50" : c.traceOnly ? "tile-trace" : block ? "hatch-block" : c.empty || c.eventOnly ? "tile-well" : ""}`}>
                      {block && c.empty ? (
                        <div className="flex h-full items-center justify-center px-1">
                          <BlockTag label={block.label} />
                        </div>
                      ) : (
                        c.body
                      )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view === "teacher" && m.teacherBlocks.some((b) => b.teacherId === id) && (
        <p className="flex items-center gap-2 text-[13px] text-muted">
          <span aria-hidden className="hatch-block inline-block h-3.5 w-6 border border-line" />
          교체 불가 시간: {formatBlocks(m.teacherBlocks.filter((b) => b.teacherId === id))}
          {(() => {
            const labels = [...new Set(m.teacherBlocks.filter((b) => b.teacherId === id && b.label).map((b) => b.label))];
            return labels.length ? `(${labels.join(", ")})` : "";
          })()}{" "}
          · 바꿀 수는 있지만 경고가 나옵니다.
        </p>
      )}
    </div>
  );
}

/** 하루 전체 보기: 선생님×교시 또는 학급×교시 */
async function DailyMatrix({ view, date, user, pending }: { view: View; date: string; user: SessionUser; pending: Set<string> }) {
  const d0 = await loadDays([date]);
  const d = { ...d0, absences: visibleAbsences(d0.absences, user, d0.m.settings.showAbsenceType) };
  const { m } = d;
  const now = currentNow(m.periods);
  const phone = await isPhone();
  // 그날 교시 수보다 늦은 시간에 옮겨 온 수업(예외 수업)이 있으면 그 교시까지
  const n = Math.max(m.engineSettings.periodsPerDay[lessonWeekday(date) - 1] ?? 0, ...d.occs.map((o) => o.period));
  const periods = Array.from({ length: n }, (_, i) => i + 1);
  const rows =
    view === "teacher"
      ? m.teachers.filter((t) => t.active).map((t) => ({ id: t.id, label: t.name, sub: t.department ?? "" }))
      : m.classes.map((c) => ({ id: c.id, label: `${c.grade}-${c.number}`, sub: "" }));
  const week = schoolDaysOfWeek(date);
  // 교체 표시: 관리자는 모든 줄, 선생님은 내 줄(전체 선생님 보기)에서만
  const shownFor = (o: Occurrence) => (view === "teacher" ? showsChanges(user, "teacher", o.teacherId ?? -1) : showsChanges(user, "class", 0));
  const tones = new Set<ChipTone>(d.occs.filter((o) => !o.eventOff).map((o) => toneOf(o, d.vacantKeys, shownFor(o))));
  const canSwapAny = d.occs.some((o) => swapHref(o, user, now, pending, phone));

  return (
    <div className="mx-auto flex w-full flex-col gap-3" style={{ maxWidth: Math.max(820, 128 + n * 170) }}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {user.role === "admin" && !phone && <ViewSwitch current="view" hint={false} />}
        <div>
          <p className="eyebrow text-[12px]">전체 시간표 · {formatDateShort(date)}<DayPlanMark date={date} className="ml-2 font-semibold" /></p>
          <h1 className="text-2xl leading-tight font-bold tracking-[-0.02em]">{view === "teacher" ? "전체 선생님" : "전체 학급"}</h1>
        </div>
        <div className="ml-auto hidden gap-2 sm:flex print:hidden">
          <PrintButton className="btn" label="인쇄" />
          <Link className="btn" href={`/changes?date=${date}`}>
            바뀐 수업
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 print:hidden">
        <TimetablePicker
          view={view}
          id="all"
          date={date}
          teachers={pickerTeachers(m)}
          classes={pickerClasses(m)}
          myTeacherId={user.teacherId}
        />
        {/* 휴대폰: 버튼이 눌려 글자가 세로로 서지 않게 줄을 넘긴다 */}
        <div className="ml-auto flex flex-wrap items-center gap-2 sm:ml-0">
          <DateJump className="sm:hidden" date={date} hrefBase={`/timetable?view=${view}&id=all&date=`} />
          <Link className="btn shrink-0 whitespace-nowrap sm:hidden" href={`/changes?date=${date}`}>
            바뀐 수업
          </Link>
          <WeekNav week={week} selected={date} today={todayKST()} hrefBase={`/timetable?view=${view}&id=all&date=`} />
        </div>
      </div>
      {/* 관리자: 앞으로 대강이 필요한 수업 */}
      <NewsBand user={user} />
      {(canSwapAny || tones.size > 0) && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 print:hidden">
          {canSwapAny && <p className="text-[13px] text-muted">› 표시가 있는 수업을 누르면 교체 화면, 이름을 누르면 그 {view === "teacher" ? "선생님" : "학급"}의 한 주 시간표로 넘어갑니다.</p>}
          <Legend tones={tones} />
        </div>
      )}
      {n === 0 ? (
        <p className="text-muted">수업이 없는 날입니다.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] table-fixed grid-table board bg-white" style={{ maxWidth: 128 + n * 170 }}>
            <thead>
              <tr>
                <th className="w-32 border border-line border-r-edge print:border-r-ink border-b-edge print:border-b-ink bg-paper" />
                {periods.map((p) => (
                  <th key={p} className="border border-line border-b-edge print:border-b-ink bg-paper py-1 text-sm font-semibold">
                    <span className="mono">{p}</span>교시
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th scope="row" className="border border-line border-r-edge print:border-r-ink px-2.5 py-2 text-left text-sm font-normal">
                    <Link className="font-semibold underline-offset-4 hover:underline" href={{ query: { view, id: r.id, date } }}>
                      {r.label}
                    </Link>
                    <span className="ml-1.5 text-xs text-muted">{r.sub}</span>
                  </th>
                  {periods.map((p) => {
                    // 이 줄에 교체 표시를 할지: 관리자는 모든 줄, 선생님은 전체 선생님 보기의 내 줄만
                    const rowShown = showsChanges(user, view, r.id);
                    const here = d.occs.filter((o) => o.period === p && !o.eventOff && (view === "teacher" ? o.teacherId === r.id : o.classIds.includes(r.id)));
                    // 복무는 그 선생님 수업이 있던 칸에만(공강 시간에는 적지 않음)
                    const hadLesson = here.length > 0 || d.occs.some((o) => o.origTeacherId === r.id && o.origDate === date && o.origPeriod === p);
                    const abs = view === "teacher" && hadLesson ? absenceAt(d.absences, r.id, date, p) : undefined;
                    const block = view === "teacher" ? blockAt(m.allBlocks, r.id, date, p) : undefined;
                    const evs = eventsForCell(d.events, date, p, view === "teacher" ? [...new Set(here.flatMap((o) => o.classIds))] : [r.id], (c) => m.classById.get(c)?.grade);
                    return (
                      // 행사 띠는 칸 맨 위에 붙이고(줄 높이가 커져도 가운데로 내려오지 않게), 수업은 그 아래 가운데
                      <td
                        key={p}
                        title={block ? `교체 불가 시간${block.label ? `(${block.label})` : ""}` : undefined}
                        className="h-11 border border-line p-[2px] align-middle print:relative print:h-auto print:p-0"
                      >
                        <div className={`tile flex flex-col justify-center print:static ${evs.length ? "pt-4" : ""} ${abs ? "bg-pink-50" : block ? "hatch-block" : here.length ? "" : "tile-well"}`}>
                        <EventBand events={evs} classLabel={m.names.classes} className="absolute inset-x-0 top-0" />
                        {abs && <div className="px-2 pt-1 text-center text-sm leading-tight font-semibold text-red-700">{abs.type}</div>}
                        {block && !abs && !here.length && !evs.length && (
                          <div className="flex items-center justify-center px-1 py-1">
                            <BlockTag label={block.label} />
                          </div>
                        )}
                        {groupBySet(here).map((g) => {
                          const chips = g.items.map((o) => (
                            <LessonChip
                              key={o.key}
                              tone={toneOf(o, d.vacantKeys, rowShown)}
                              tag={o.eventOff ? "행사" : pending.has(o.key) ? "신청 중" : rowShown && o.edited && o.status === "normal" && !o.moved && !o.substituted ? "변경" : undefined}
                              title={view === "teacher" ? classLabel(m, o) : subjectLabel(m, o)}
                              badge={g.set && !isFixedSet(o) ? "코" : view === "teacher" && g.set && isFixedSet(o) ? setLetter(g.set) : undefined}
                              badgeSquare={!!g.set && !isFixedSet(o)}
                              sub={view === "teacher" ? subjectLabel(m, o) : m.names.teacher(o.teacherId)}
                              href={swapHref(o, user, now, pending, phone)}
                              why={swapWhy(o, user, now, pending, phone)}
                            />
                          ));
                          if (g.set && !isFixedSet(g.items[0])) return view === "class" ? coChip(m, g.set, g.items, toneOf(g.items[0], d.vacantKeys, rowShown), swapHref(g.items[0], user, now, pending, phone)) : chips;
                          return g.set && !(view === "teacher" && isFixedSet(g.items[0])) ? (
                            <SetFrame key={`set-${g.set}`} name={g.set} fixed={isFixedSet(g.items[0])} collapsed={view === "class" && isFixedSet(g.items[0])} info={describeSet(setMembersOf(d.occs, g.items[0]), m.names)}>
                              {chips}
                            </SetFrame>
                          ) : (
                            chips
                          );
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
      )}
    </div>
  );
}

/** 고르는 목록: 선생님은 교과별로 묶어 이름순(교체 화면과 같은 순서), 학급은 학년별 */
/** 선생님 고르기 창: 정해진 교과 순서(국어·수학·영어 … 교양)로 묶는다 */
function pickerTeachers(m: { teachers: { id: number; name: string; department: string | null; active: boolean }[] }) {
  return groupTeachersByDept(m.teachers.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name, dept: t.department })));
}
function pickerClasses(m: { classes: { id: number; grade: number; number: number }[] }) {
  return m.classes.map((c) => ({ id: c.id, label: `${c.grade}-${c.number}`, group: `${c.grade}학년` }));
}

/** 선생님 시간표에 적을 반: 세트수업(여러 반)은 그 선생님의 반(표시 반)만, 없으면 세트 이름 */
function classLabel(m: { lessons: { id: number; displayClassId: number | null }[]; names: { classes: (ids: number[]) => string } }, o: Occurrence): string {
  return teacherClassLabel(o, m.lessons.find((l) => l.id === o.lessonId)?.displayClassId, m.names.classes);
}

/** 학급 시간표의 코티칭: 함께 하는 선생님들을 한 칸에(과목 / 선생님1·선생님2) */
function coChip(
  m: { names: { subject: (id: number) => string; teacher: (id: number | null) => string } },
  group: string,
  items: Occurrence[],
  tone: ChipTone,
  href: string | undefined,
) {
  // 과목 이름이 "코티칭"인 수업은 함께 하는 실제 과목이 있으면 빼고 적는다(네모 "코"로 이미 표시)
  const all = [...new Set(items.map((o) => m.names.subject(o.subjectId)))];
  const real = all.filter((x) => x !== "코티칭");
  const subjects = (real.length ? real : all).join("·");
  const teachers = items.map((o) => m.names.teacher(o.teacherId)).join("·");
  return <LessonChip key={`co-${group}-${items[0].key}`} tone={tone} title={subjects} sub={teachers} badge="코" badgeSquare extra={`${group} 코티칭`} href={href} />;
}

/** 과목 이름. "코티칭"이라고만 적힌 수업은 같은 시간에 함께 하는 실제 과목 이름으로 */
function subjectLabel(
  m: { lessons: { id: number; groupName: string | null; weekday: number; period: number; subjectId: number }[]; names: { subject: (id: number) => string } },
  o: Occurrence,
): string {
  // 자습은 하나의 과목처럼 '자습'으로
  if (o.status === "self_study") return "자습";
  const name = m.names.subject(o.subjectId);
  if (name !== "코티칭" || !o.groupName) return name;
  const l = m.lessons.find((x) => x.id === o.lessonId);
  const partner = l && m.lessons.find((x) => x.id !== l.id && x.groupName === l.groupName && x.weekday === l.weekday && x.period === l.period && m.names.subject(x.subjectId) !== "코티칭");
  return partner ? m.names.subject(partner.subjectId) : name;
}
