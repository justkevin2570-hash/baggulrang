import ActionForm from "@/components/ActionForm";
import Link from "next/link";
import { IconChevronLeft } from "@tabler/icons-react";
import { requireEventManager } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { listEvents, type EventTab } from "@/lib/server/events";
import { loadDays } from "@/lib/server/views";
import { dateRange, isSchoolDay } from "@/lib/timetable/dates";
import { affectedOccurrences, canEditEvent, eventPeriodsLabel, eventScopeLabel, quoteEul, type EventInput } from "@/lib/timetable/events";
import SubmitButton from "@/components/SubmitButton";
import { EventButton } from "./EventButtons";
import { cancelEventForm, dayPlanForm } from "./actions";
import { listDayPlans } from "@/lib/server/dayPlans";
import { weekdayName } from "@/lib/timetable/dates";
import { readFlash } from "@/lib/server/flash";

export const metadata = { title: "행사" };

const TABS: { key: EventTab; label: string }[] = [
  { key: "upcoming", label: "예정" },
  { key: "past", label: "지난 행사" },
  { key: "cancelled", label: "취소됨" },
];
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}(${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
const when = (d: Date | null) => (d ? d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" }) : "");

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ tab?: string; done?: string; error?: string }> }) {
  const user = await requireEventManager();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const tab: EventTab = sp.tab === "past" || sp.tab === "cancelled" ? sp.tab : "upcoming";
  const m = await getMaster();
  const rows = await listEvents(tab);
  const plans = user.role === "admin" ? await listDayPlans() : [];
  const classes = m.classes.map((c) => ({ id: c.id, grade: c.grade, number: c.number }));
  const maxPeriod = Math.max(...m.engineSettings.periodsPerDay);
  const gradeOf = (c: number) => m.classById.get(c)?.grade;

  // 걸린 수업 수: 목록에 나온 행사 날짜를 한 번에 불러와 센다(너무 많으면 생략)
  const days = [...new Set(rows.flatMap((r) => dateRange(r.dateFrom, r.dateTo).filter(isSchoolDay)))].sort();
  const occs = days.length && days.length <= 200 ? (await loadDays(days)).occs : null;
  const count = (r: (typeof rows)[number]) => (occs ? affectedOccurrences(r, occs, gradeOf).length : null);

  return (
    <div className="mx-auto max-w-[1080px] space-y-5">
      <div className="border-b border-line pb-5">
        {user.role === "admin" && (
          <Link href="/admin/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
            <IconChevronLeft size={16} stroke={1.75} aria-hidden />
            관리
          </Link>
        )}
        <h1 className="h1">{user.role === "admin" ? "학사 일정" : "행사"}</h1>
        <p className="mt-1 text-sm text-muted">{user.role === "admin" ? "시간표에 함께 적을 행사와, 그날을 다른 요일 시간표로 운영하는 요일 바꾸기를 정합니다." : "체육대회·시험·수련회처럼 시간표에 함께 적을 행사를 등록하고 취소합니다."}</p>
      </div>
      {fl.done && <div role="status" className="box p-4 text-[15px] font-semibold">{fl.done}</div>}
      {fl.error && <div role="alert" className="box-warn p-4 text-sm whitespace-pre-line">{fl.error}</div>}

      {/* 행사: 요일 바꾸기와 같은 모양의 칸 */}
      <section aria-labelledby="events-h" className="card space-y-3">
        <h2 id="events-h" className="h2">
          행사
        </h2>
        <p className="text-sm text-muted">체육대회·시험·수련회처럼 시간표에 함께 적을 행사를 등록하고 취소합니다. 교체 화면에서 칸을 오른쪽 클릭해도 됩니다.</p>
        {/* 등록 단추는 예정·지난 행사·취소됨 바로 오른쪽 */}
        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="보기" className="flex w-fit overflow-hidden rounded-md border border-edge bg-white">
            {TABS.map((t, i) => (
              <Link key={t.key} href={t.key === "upcoming" ? "/events" : `/events?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={`flex min-h-11 items-center px-5 text-[15px] ${i > 0 ? "border-l border-edge" : ""} ${tab === t.key ? "bg-ink font-semibold text-white" : "hover:bg-paper"}`}>
                {t.label}
              </Link>
            ))}
          </nav>
          <EventButton classes={classes} maxPeriod={maxPeriod} canLock={user.role === "admin"} label="+ 행사 등록" className="btn-signal min-h-11" />
        </div>

        <div className="overflow-x-auto border border-line">
          {rows.length === 0 ? (
            <p className="p-5 text-muted">{tab === "upcoming" ? "예정된 행사가 없습니다. [+ 행사 등록]을 눌러 추가하세요." : tab === "past" ? "지난 행사가 없습니다." : "취소한 행사가 없습니다."}</p>
          ) : (
            <table className="table">
              <thead>
                <tr className="whitespace-nowrap">
                  <th>행사명</th>
                  <th>기간</th>
                  <th>교시</th>
                  <th>대상</th>
                  <th>그 시간 수업</th>
                  <th>등록</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const n = count(r);
                  const editable = !r.cancelledAt && canEditEvent(user, r);
                  const input: EventInput = { name: r.name, dateFrom: r.dateFrom, dateTo: r.dateTo, periods: r.periods, scope: r.scope, grades: r.grades, classIds: r.classIds, cancelsLessons: r.cancelsLessons, locksSwaps: r.locksSwaps, note: r.note, skips: r.skips ?? [] };
                  return (
                    <tr key={r.id} className={r.cancelledAt ? "text-muted" : ""}>
                      <td>
                        <b className={r.cancelledAt ? "line-through" : ""}>{r.name}</b>
                        {r.note && <div className="text-xs text-muted">{r.note}</div>}
                      </td>
                      <td className="mono whitespace-nowrap">{r.dateFrom === r.dateTo ? md(r.dateFrom) : `${md(r.dateFrom)}~${md(r.dateTo)}`}</td>
                      <td className="whitespace-nowrap">
                        {eventPeriodsLabel(r.periods)}
                        {r.skips?.length ? <span className="block text-xs text-muted" title={r.skips.map((s) => `${md(s.date)} ${s.period}교시`).join(", ")}>일부 칸 뺌({r.skips.length})</span> : null}
                      </td>
                      <td>{eventScopeLabel(r, m.names.classes)}</td>
                      <td className="whitespace-nowrap">
                        {r.cancelsLessons ? <span className="badge bg-teal-700 text-white">수업 하지 않음</span> : <span className="badge border border-teal-700 text-teal-800">함께 적기</span>}
                        {r.locksSwaps && <span className="badge ml-1 border border-[#b45309] text-[#92400e]">교체 불가</span>}
                        {n != null && !r.cancelledAt && <span className="ml-1.5 text-xs text-muted">수업 {n}개</span>}
                      </td>
                      <td className="text-xs whitespace-nowrap text-muted">
                        {r.createdByName ?? "-"}
                        {r.cancelledAt && <div>취소 {when(r.cancelledAt)}</div>}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        {editable && (
                          <div className="flex justify-end gap-1.5">
                            <EventButton classes={classes} maxPeriod={maxPeriod} canLock={user.role === "admin"} label="고치기" className="btn text-xs" initial={input} editId={r.id} />
                            <ActionForm action={cancelEventForm}>
                              <input type="hidden" name="id" value={r.id} />
                              <input type="hidden" name="back" value={tab === "upcoming" ? "/events" : `/events?tab=${tab}`} />
                              <SubmitButton className="btn-danger text-xs" confirm={`행사 ${quoteEul(r.name)} 취소할까요?${n ? ` 수업 ${n}개가 원래대로 표시됩니다.` : ""}`}>
                                취소
                              </SubmitButton>
                            </ActionForm>
                          </div>
                        )}
                        {!editable && !r.cancelledAt && <span className="text-xs text-muted">다른 분이 등록</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <p className="text-xs text-muted">취소한 행사는 지우지 않고 &lsquo;취소됨&rsquo;에 남습니다. {user.role === "admin" ? "관리자는 모든 행사를 고치거나 취소할 수 있습니다." : "본인이 등록한 행사만 고치거나 취소할 수 있습니다."}</p>
      </section>
      {user.role === "admin" && (
        <section id="dayplans" className="card space-y-3">
          <div>
            <div className="h2">요일 바꾸기</div>
            <p className="text-sm text-muted">
              그날을 다른 요일 시간표로 운영합니다(예: 화요일을 월요일 시간표로). 1·2·3학년 모두 바뀌고, 교시 수도 그 요일을 따릅니다. 복무·행사는 날짜 그대로입니다. 그날 교체나 진행 중 신청이 걸려 있으면 먼저 정리해야 합니다.
            </p>
          </div>
          {plans.length > 0 ? (
            <ul className="divide-y divide-line border border-line">
              {plans.map((p) => (
                <li key={p.date} className="flex flex-wrap items-center gap-3 px-3 py-2 text-[15px]">
                  <span className="mono font-semibold">{md(p.date)}</span>
                  <span>
                    → <b>{weekdayName(p.weekday)}요일</b> 시간표
                  </span>
                  <ActionForm action={dayPlanForm} className="ml-auto flex items-center gap-2">
                    <input type="hidden" name="date" value={p.date} />
                    <input type="hidden" name="remove" value="1" />
                    <input type="hidden" name="notifyField" value="1" />
                    <label className="flex items-center gap-1 text-xs text-muted">
                      <input type="checkbox" name="notify" value="1" className="size-4 accent-teal-700" />
                      전체 선생님께 알리기
                    </label>
                    <SubmitButton className="btn-danger text-xs" confirm={`${md(p.date)} 요일 바꾸기를 지울까요? 원래 요일 시간표로 돌아갑니다.`}>
                      지우기
                    </SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">앞으로 정해 둔 요일 바꾸기가 없습니다.</p>
          )}
          <ActionForm action={dayPlanForm} className="flex flex-wrap items-end gap-3">
            <label>
              <span className="label">날짜</span>
              <input type="date" name="date" required className="input" />
            </label>
            <label>
              <span className="label">이날은</span>
              <select name="weekday" required defaultValue="" className="input">
                <option value="" disabled>
                  요일 고르기
                </option>
                {[1, 2, 3, 4, 5].map((d) => (
                  <option key={d} value={d}>
                    {weekdayName(d)}요일 시간표로
                  </option>
                ))}
              </select>
            </label>
            <input type="hidden" name="notifyField" value="1" />
            <label className="flex min-h-11 items-center gap-1.5 text-sm">
              <input type="checkbox" name="notify" value="1" className="size-4 accent-teal-700" />
              전체 선생님께 알리기
            </label>
            <SubmitButton confirm="이날 시간표를 통째로 바꿉니다. 정할까요?">정하기</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
