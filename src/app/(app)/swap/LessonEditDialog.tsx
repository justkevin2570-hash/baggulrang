"use client";

import { useEffect, useState, useTransition } from "react";
import type { Occurrence } from "@/lib/timetable/types";
import { adminEditAction } from "./actions";
import NotifyCheck from "@/components/NotifyCheck";

type Opt = { id: number; name: string };
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}(${DAYS[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;

/**
 * 관리자 수업 편집(이 날만): 과목·선생님·특별실·날짜·교시·상태를 마음대로 바꾼다.
 * 저장하면 서버가 겹침·복무·행사 등을 검사해 경고를 돌려주고, "경고 무시하고 저장"으로 그대로 저장할 수 있다.
 */
export default function LessonEditDialog({
  occ,
  base,
  label,
  teachers,
  subjects,
  rooms,
  dates,
  maxPeriod,
  initialStatus,
  weeklyHref,
  onClose,
  onSaved,
}: {
  occ: Occurrence;
  /** 기본 시간표의 원래 값 */
  base: { teacherId: number; subjectId: number; roomId: number | null; period: number };
  label: string;
  teachers: Opt[];
  subjects: Opt[];
  rooms: Opt[];
  /** 고를 수 있는 날짜(펼친 주) */
  dates: string[];
  maxPeriod: number;
  initialStatus?: "cancel";
  /** 매주(기본 시간표) 바꾸기 화면 */
  weeklyHref: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [teacherId, setTeacherId] = useState<number | null>(occ.teacherId);
  const [subjectId, setSubjectId] = useState(occ.subjectId);
  const [roomId, setRoomId] = useState<number | null>(occ.roomId);
  const [date, setDate] = useState(occ.date);
  const [period, setPeriod] = useState(occ.period);
  const [status, setStatus] = useState<"normal" | "self_study" | "cancel">(initialStatus ?? occ.status);
  const [note, setNote] = useState("");
  /** 관련 선생님께 알리기(기본 켬). 기록만 고칠 때 끈다 */
  const [notify, setNotify] = useState(true);
  /** 경고가 나온 저장 요청(고치기 또는 되돌리기): 경고 무시하고 저장할 때 같은 요청을 다시 보낸다 */
  const [warnings, setWarnings] = useState<{ list: string[]; revert: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const changedBefore = occ.overrideId != null && occ.overrideId > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // 무엇이든 바꾸면 이전 경고는 다시 검사해야 한다
  useEffect(() => setWarnings(null), [teacherId, subjectId, roomId, date, period, status]);

  function save(revert: boolean, force: boolean) {
    setError(null);
    start(async () => {
      const res = await adminEditAction({
        lessonId: occ.lessonId,
        date: occ.origDate,
        edit: revert ? null : { targetDate: date, targetPeriod: period, teacherId, subjectId, roomId, status },
        force,
        note: note || null,
        notify,
      });
      if (res.ok) return onSaved(`저장했습니다: ${res.summary}`);
      if (res.needsForce) return setWarnings({ list: res.errors, revert });
      setError(res.errors.join("\n"));
    });
  }

  const seg = (on: boolean) => `flex min-h-10 items-center px-4 text-sm ${on ? "bg-ink font-semibold text-white" : "bg-white hover:bg-paper"}`;
  const dateList = dates.includes(occ.date) ? dates : [occ.date, ...dates].sort();

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-16" onClick={onClose}>
      <div role="dialog" aria-label="수업 편집" className="card w-full max-w-2xl space-y-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="h2">수업 편집 <span className="text-sm font-normal text-muted">이 날만</span></div>
            <p className="mt-0.5 text-sm text-muted">{label}</p>
          </div>
          <button type="button" aria-label="닫기" className="min-h-10 px-2 text-lg text-muted hover:text-ink" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="le-subject">과목</label>
            <select id="le-subject" className="input w-full" value={subjectId} onChange={(e) => setSubjectId(Number(e.target.value))}>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.id === base.subjectId ? " (원래)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="le-teacher">선생님</label>
            <select id="le-teacher" className="input w-full" value={teacherId ?? ""} onChange={(e) => setTeacherId(e.target.value ? Number(e.target.value) : null)}>
              {status === "self_study" && <option value="">선생님 없음</option>}
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.id === base.teacherId ? " (원래)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="le-room">특별실</label>
            <select id="le-room" className="input w-full" value={roomId ?? ""} onChange={(e) => setRoomId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">{base.roomId ? "원래 특별실" : "없음(교실)"}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="label" htmlFor="le-date">날짜</label>
              <select id="le-date" className="input mono w-full" value={date} onChange={(e) => setDate(e.target.value)}>
                {dateList.map((d) => (
                  <option key={d} value={d}>
                    {md(d)}
                    {d === occ.origDate ? " 원래" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="w-24">
              <label className="label" htmlFor="le-period">교시</label>
              <select id="le-period" className="input w-full" value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
                {Array.from({ length: maxPeriod }, (_, i) => i + 1).map((p) => (
                  <option key={p} value={p}>
                    {p}교시
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div>
          <div className="label">상태</div>
          <div className="flex w-fit overflow-hidden rounded-md border border-edge">
            {(
              [
                ["normal", "수업"],
                ["self_study", "자습"],
              ] as const
            ).map(([k, t], i) => (
              <button key={k} type="button" aria-pressed={status === k} className={`${seg(status === k)} ${i > 0 ? "border-l border-edge" : ""}`} onClick={() => setStatus(k)}>
                {t}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="le-note">메모 (선택)</label>
          <input id="le-note" className="input w-full" maxLength={200} placeholder="예: 교육청 회의로 급히 변경" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        <NotifyCheck
          checked={notify}
          onChange={setNotify}
          names={[...new Set([base.teacherId, occ.teacherId, teacherId].filter((x): x is number => x != null))].map((id) => teachers.find((t) => t.id === id)?.name.replace(/\s*\(.*\)$/, "")).filter((x): x is string => !!x)}
        />

        {changedBefore && <p className="text-xs text-muted">· 이미 바뀐 수업입니다. 저장하면 이전 변경은 &lsquo;다시 바뀜&rsquo;으로 기록에 남고(같이 바꾼 다른 수업은 그대로), 이 편집을 취소하면 이전 변경으로 돌아갑니다.</p>}

        {warnings && (
          <div role="alert" className="box-warn px-3 py-2.5 text-sm">
            <b>{warnings.revert ? "되돌리면 " : ""}확인이 필요한 점 {warnings.list.length}개</b> — 관리자는 그래도 저장할 수 있습니다.
            <ul className="mt-1 list-disc pl-5 text-[13px]">
              {warnings.list.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm font-semibold whitespace-pre-line text-[#b42318]">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            {changedBefore && (
              <button type="button" className="btn" disabled={saving} onClick={() => save(true, false)}>
                원래 수업으로 되돌리기
              </button>
            )}
            <a className="btn" href={weeklyHref} title="기본 시간표 편집 화면: 앞으로의 모든 주에 반영">
              매주 바꾸기 ↗
            </a>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn" onClick={onClose}>
              닫기
            </button>
            {warnings ? (
              <button type="button" className="btn-signal" disabled={saving} onClick={() => save(warnings.revert, true)}>
                {saving ? "저장 중…" : warnings.revert ? "경고 무시하고 되돌리기" : "경고 무시하고 저장"}
              </button>
            ) : (
              <button type="button" className="btn-signal" disabled={saving} onClick={() => save(false, false)}>
                {saving ? "저장 중…" : "저장"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
