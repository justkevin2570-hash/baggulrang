"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { eventPeriodsLabel, type EventInput, type EventScope } from "@/lib/timetable/events";
import { previewEventAction, saveEventAction } from "@/app/(app)/events/actions";
import { actionErrorMessage } from "@/lib/actionError";

type Cls = { id: number; grade: number; number: number };
type Preview = { days: number; lessons: number; teachers: number; classes: number; pending: number; moved: number; kept: number };
/** 걸리는 수업이 이만큼이면 등록 전에 한 번 더 묻는다(10차 점검 AE4) */
const BIG_EVENT_LESSONS = 100;

const WD = ["일", "월", "화", "수", "목", "금", "토"];
const withDay = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}(${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})` : "");

/** 새 행사의 처음 값: 오른쪽 클릭한 칸의 날짜·교시를 채워 둔다 */
export function newEventInput(date: string, period?: number): EventInput {
  return { name: "", dateFrom: date, dateTo: date, periods: period ? [period] : [], scope: "all", grades: [], classIds: [], cancelsLessons: false, locksSwaps: false, note: null, skips: [] };
}

/**
 * 행사 처리 창(등록·수정). 교체 화면 오른쪽 클릭과 행사 목록 화면이 같이 쓴다.
 * 행사명 · 기간 · 교시 · 대상 · 그 시간 수업 처리 · 메모, 아래에 걸리는 수업 미리보기.
 */
export default function EventDialog({
  classes,
  maxPeriod,
  initial,
  editId,
  onClose,
  onSaved,
  canLock = false,
}: {
  classes: Cls[];
  maxPeriod: number;
  initial: EventInput;
  /** 고치는 행사 id(새 행사면 없음) */
  editId?: number | null;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** 관리자: 교체 불가 시간 체크 칸을 보여 준다 */
  canLock?: boolean;
}) {
  const [v, setV] = useState<EventInput>(initial);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [saving, startSave] = useTransition();
  const set = (patch: Partial<EventInput>) => setV((x) => ({ ...x, ...patch }));
  const grades = useMemo(() => [...new Set(classes.map((c) => c.grade))].sort((a, b) => a - b), [classes]);
  const periods = Array.from({ length: maxPeriod }, (_, i) => i + 1);
  const half = Math.min(4, maxPeriod);
  // 화면에서 고른 교시. 저장할 때는 모두 고르면 종일([])로 보낸다. 하나도 안 고르면 저장할 수 없다
  const [sel, setSelState] = useState<number[]>(() => (editId && !initial.periods.length ? periods : initial.periods));
  const setSel = (list: number[]) => {
    const next = [...new Set(list)].sort((a, b) => a - b);
    setSelState(next);
    set({ periods: next.length === maxPeriod ? [] : next });
  };
  const allDay = sel.length === maxPeriod;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // 고를 때마다 걸리는 수업 수를 다시 센다(잠깐 멈췄을 때)
  useEffect(() => {
    let alive = true;
    if (!sel.length) {
      setPreview(null);
      return;
    }
    const t = setTimeout(async () => {
      const res = await previewEventAction({ ...v, name: v.name.trim() || "행사" }).catch(() => null);
      if (alive) setPreview(res?.ok ? res.preview : null);
    }, 350);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);

  const togglePeriod = (p: number) => setSel(sel.includes(p) ? sel.filter((x) => x !== p) : [...sel, p]);
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const sameRange = (list: number[]) => list.length === sel.length && list.every((p) => sel.includes(p));

  function submit() {
    if (v.cancelsLessons && preview?.moved && !window.confirm(`이미 확정된 교체로 이 시간에 옮겨 온 수업 ${preview.moved}개도 하지 않게 됩니다. 필요하면 등록한 뒤 기록 메뉴에서 그 교체를 취소하세요. 등록할까요?`)) return;
    if (v.cancelsLessons && preview && preview.lessons >= BIG_EVENT_LESSONS && !window.confirm(`수업 ${preview.lessons}개(선생님 ${preview.teachers}명)를 하지 않게 됩니다. 걸린 선생님들께 소식이 갑니다. 정말 등록할까요?`)) return;
    const voided = (preview?.pending ?? 0) - (preview?.kept ?? 0);
    if (v.cancelsLessons && voided > 0 && !window.confirm(`이 시간에 걸린 진행 중 교체 신청 ${voided}건이 무효가 됩니다. 등록할까요?`)) return;
    setError(null);
    startSave(async () => {
      try {
        const res = await saveEventAction(v, editId ?? null);
        if (!res.ok) return setError(res.error);
        onSaved(res.message);
      } catch (e) {
        setError(actionErrorMessage(e));
      }
    });
  }

  const seg = (on: boolean) => `flex min-h-10 items-center px-4 text-sm ${on ? "bg-ink font-semibold text-white" : "bg-white hover:bg-paper"}`;
  const scopeLabel = v.scope === "all" ? "전체" : v.scope === "grade" ? (v.grades.length ? `${v.grades.join("·")}학년` : "학년 고르기") : v.classIds.length ? `${v.classIds.length}개 학급` : "학급 고르기";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-16" onClick={onClose}>
      <div role="dialog" aria-label="행사 처리" className="card w-full max-w-2xl space-y-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="h2">{editId ? "행사 고치기" : "행사 처리"}</div>
          <button type="button" aria-label="닫기" className="min-h-10 px-2 text-lg text-muted hover:text-ink" onClick={onClose}>
            ✕
          </button>
        </div>

        <div>
          <label className="label" htmlFor="ev-name">행사명</label>
          <input id="ev-name" autoFocus className="input w-full" maxLength={30} placeholder="예: 체육대회" value={v.name} onChange={(e) => set({ name: e.target.value })} />
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="label" htmlFor="ev-from">시작일</label>
            <input id="ev-from" type="date" className="input mono" value={v.dateFrom} onChange={(e) => set({ dateFrom: e.target.value, dateTo: v.dateTo < e.target.value ? e.target.value : v.dateTo })} />
          </div>
          <span className="pb-2.5">~</span>
          <div>
            <label className="label" htmlFor="ev-to">종료일</label>
            <input id="ev-to" type="date" className="input mono" min={v.dateFrom} value={v.dateTo} onChange={(e) => set({ dateTo: e.target.value })} />
          </div>
          <button type="button" className="btn" onClick={() => set({ dateTo: v.dateFrom })}>
            하루만
          </button>
          <span className="pb-2.5 text-xs text-muted">{withDay(v.dateFrom)}{v.dateTo !== v.dateFrom ? ` ~ ${withDay(v.dateTo)}` : ""} · 토·일은 건너뜁니다</span>
        </div>

        <div>
          <div className="label">교시</div>
          <div className="flex flex-wrap items-center gap-1.5">
            {periods.map((p) => {
              const on = sel.includes(p);
              return (
                <button key={p} type="button" aria-pressed={on} className={`mono h-10 w-10 rounded-md border text-sm font-bold ${on ? "border-teal-700 bg-teal-700 text-white" : "border-edge bg-white hover:bg-paper"}`} onClick={() => togglePeriod(p)}>
                  {p}
                </button>
              );
            })}
            <span className="mx-1" />
            <button type="button" aria-pressed={allDay} className={`btn ${allDay ? "border-teal-700 bg-teal-700 font-semibold text-white hover:bg-teal-800" : ""}`} onClick={() => setSel(periods)}>
              종일
            </button>
            <button type="button" aria-pressed={sameRange(range(1, half))} className="btn" onClick={() => setSel(range(1, half))}>
              오전(1~{half})
            </button>
            {maxPeriod > half && (
              <button type="button" aria-pressed={sameRange(range(half + 1, maxPeriod))} className="btn" onClick={() => setSel(range(half + 1, maxPeriod))}>
                오후({half + 1}~{maxPeriod})
              </button>
            )}
          </div>
          <p className="mt-1 text-xs text-muted">눌러서 여러 교시를 고릅니다.</p>
        </div>

        {!!v.skips?.length && (
          <div>
            <div className="label">뺀 칸(관리자가 삭제한 칸)</div>
            <div className="flex flex-wrap gap-1.5">
              {v.skips.map((s) => (
                <button
                  key={`${s.date}#${s.period}`}
                  type="button"
                  className="btn min-h-8 px-2 text-xs"
                  title="눌러서 이 칸을 행사에 되살립니다"
                  onClick={() => set({ skips: v.skips!.filter((x) => !(x.date === s.date && x.period === s.period)) })}
                >
                  {withDay(s.date)} {s.period}교시 ✕
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted">✕를 누르면 그 칸이 다시 행사에 들어갑니다(저장해야 반영).</p>
          </div>
        )}

        <div>
          <div className="label">대상</div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex overflow-hidden rounded-md border border-edge">
              {(["all", "grade", "class"] as EventScope[]).map((s, i) => (
                <button key={s} type="button" aria-pressed={v.scope === s} className={`${seg(v.scope === s)} ${i > 0 ? "border-l border-edge" : ""}`} onClick={() => set({ scope: s })}>
                  {s === "all" ? "전체" : s === "grade" ? "학년" : "학급"}
                </button>
              ))}
            </div>
            <span className="text-xs text-muted">학년·학급을 고르면 그 반 시간표와 그 반 수업 선생님 칸에만 적힙니다.</span>
          </div>
          {v.scope === "grade" && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {grades.map((g) => {
                const on = v.grades.includes(g);
                return (
                  <button key={g} type="button" aria-pressed={on} className={`btn ${on ? "border-teal-700 bg-teal-700 font-semibold text-white hover:bg-teal-800" : ""}`} onClick={() => set({ grades: on ? v.grades.filter((x) => x !== g) : [...v.grades, g] })}>
                    {g}학년
                  </button>
                );
              })}
            </div>
          )}
          {v.scope === "class" && (
            <div className="mt-2 space-y-1.5">
              {grades.map((g) => (
                <div key={g} className="flex flex-wrap items-center gap-1">
                  <span className="w-12 text-xs font-semibold text-muted">{g}학년</span>
                  {classes
                    .filter((c) => c.grade === g)
                    .map((c) => {
                      const on = v.classIds.includes(c.id);
                      return (
                        <button key={c.id} type="button" aria-pressed={on} className={`mono h-9 min-w-12 rounded-md border px-2 text-sm ${on ? "border-teal-700 bg-teal-700 font-semibold text-white" : "border-edge bg-white hover:bg-paper"}`} onClick={() => set({ classIds: on ? v.classIds.filter((x) => x !== c.id) : [...v.classIds, c.id] })}>
                          {c.grade}-{c.number}
                        </button>
                      );
                    })}
                </div>
              ))}
            </div>
          )}
        </div>

        <fieldset>
          <legend className="label">그 시간 수업은</legend>
          <div className="overflow-hidden rounded-md border border-edge">
            {[
              { val: false, title: "수업과 함께 적기", desc: "수업은 그대로 두고, 칸에 행사 이름을 같이 적습니다." },
              { val: true, title: "수업 하지 않음", desc: "그 시간 수업은 빠지고(지운 줄), 교체·대강 대상에서도 빠집니다. 걸린 선생님께 알림이 갑니다." },
            ].map((o, i) => (
              <label key={String(o.val)} className={`flex cursor-pointer items-start gap-2.5 px-3 py-2.5 ${i > 0 ? "border-t border-line" : ""} ${v.cancelsLessons === o.val ? "bg-[#e3f2ef]" : "hover:bg-faint"}`}>
                <input type="radio" name="ev-cancels" className="mt-1 accent-teal-700" checked={v.cancelsLessons === o.val} onChange={() => set({ cancelsLessons: o.val })} />
                <span>
                  <b className="text-sm">{o.title}</b>
                  {!o.val && <span className="ml-1 text-xs text-muted">(기본)</span>}
                  <span className="block text-xs text-muted">{o.desc}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {canLock && (
          <label className={`flex cursor-pointer items-start gap-2.5 rounded-md border border-edge px-3 py-2.5 ${v.locksSwaps ? "bg-[#fdf3d8]" : "hover:bg-faint"}`}>
            <input type="checkbox" className="mt-1" checked={!!v.locksSwaps} onChange={(e) => set({ locksSwaps: e.target.checked })} />
            <span>
              <b className="text-sm">교체 불가 시간으로</b> <span className="text-xs text-muted">(관리자)</span>
              <span className="block text-xs text-muted">시험처럼 수업을 바꾸면 안 되는 때. 막지는 않지만, 이 시간 수업을 옮기거나 대강·교체하면 경고가 나오고 신청이면 관리자에게도 보입니다.</span>
            </span>
          </label>
        )}

        <div>
          <label className="label" htmlFor="ev-note">메모 (선택)</label>
          <input id="ev-note" className="input w-full" maxLength={200} placeholder="예: 우천 시 강당" value={v.note ?? ""} onChange={(e) => set({ note: e.target.value || null })} />
        </div>

        <div aria-live="polite" className="border border-line bg-faint px-3 py-2.5 text-sm">
          <b>미리보기</b> · {withDay(v.dateFrom)}
          {v.dateTo !== v.dateFrom ? `~${withDay(v.dateTo)}` : ""} {sel.length ? eventPeriodsLabel(v.periods) : "교시 고르기"} · {scopeLabel}
          {preview && (
            <>
              {" "}
              · 학교 가는 날 {preview.days}일 · 걸리는 수업 <b>{preview.lessons}개</b> (선생님 {preview.teachers}명)
              {preview.pending > 0 &&
                (v.cancelsLessons ? (
                  <span className="block text-xs font-semibold text-[#b42318]">
                    {preview.pending > preview.kept && <>· 이 시간에 걸린 진행 중 교체 신청 {preview.pending - preview.kept}건은 등록하면 무효가 되고, 신청하신 선생님께 알림이 갑니다.</>}
                    {preview.kept > 0 && <span className="block text-amber-800">· 관리자가 승인한 신청 {preview.kept}건은 그대로 두고, 관리자께 확인을 부탁하는 알림이 갑니다.</span>}
                  </span>
                ) : (
                  <span className="block text-xs text-amber-800">· 이 시간에 걸린 진행 중 교체 신청 {preview.pending}건이 있습니다. 수업과 함께 적기라 신청은 그대로 둡니다.</span>
                ))}
              {v.cancelsLessons && preview.lessons > 0 && <span className="block text-xs text-muted">· 걸린 수업 선생님들께 &quot;수업 없음&quot; 알림이 갑니다. 그 시간 수업은 교체·대강 대상에서 빠집니다.</span>}
              {v.cancelsLessons && preview.moved > 0 && (
                <span className="block text-xs font-semibold text-[#b42318]">· 이미 확정된 교체로 이 시간에 옮겨 온 수업 {preview.moved}개도 하지 않게 됩니다. 필요하면 등록한 뒤 기록 메뉴에서 그 교체를 취소하세요.</span>
              )}
              {preview.days === 0 && <span className="block text-xs text-[#b42318]">· 기간 안에 학교 가는 날(월~금)이 없습니다.</span>}
            </>
          )}
        </div>

        {error && (
          <p role="alert" className="text-sm font-semibold text-[#b42318]">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn-signal" disabled={saving || !v.name.trim() || !sel.length} onClick={submit}>
            {saving ? "저장 중…" : editId ? "고친 내용 저장" : "행사 등록"}
          </button>
        </div>
      </div>
    </div>
  );
}
