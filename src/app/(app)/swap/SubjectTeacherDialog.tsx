"use client";

import { useState } from "react";
import type { TeacherGroup } from "@/components/TeacherPicker";
import { josa } from "@/lib/josa";

export type EditKind = "substitute" | "self_study";

/** '자습' 과목(실제 과목이 아니라 자습으로 처리한다는 뜻) */
const STUDY = "study" as const;
/** 선생님 없이(자습만) */
const NOBODY = "nobody" as const;

/**
 * 과목/교사 수정(선생님) · 수업 편집(관리자): 수업 1회(그날만)의 과목과 선생님을 고른다.
 * 고른 과목의 교과와 고른 선생님의 교과가 같으면 대강, 아니면 자습(시간표에는 '자습'으로 나온다).
 * 관리자는 더해서
 *  - 교과가 달라도 '대강으로 넣기'를 고를 수 있다(기본은 자습 감독)
 *  - 그날 특별실을 바꾼다
 *  - 지금 선생님 그대로 두고 특별실만 바꿀 수 있다
 *  - 이미 확정된 변경을 원래 수업으로 되돌린다
 */
export default function SubjectTeacherDialog({
  label,
  subjects,
  currentSubjectId,
  groups,
  free,
  blocked,
  kindOf,
  isAdmin,
  canRestore,
  canRevert,
  currentTeacherId,
  currentSelfStudy,
  origTeacherId,
  origSubjectId,
  rooms,
  currentRoomId,
  origRoomId,
  onApply,
  onRestore,
  onRevert,
  onClose,
}: {
  label: string;
  /** 고를 수 있는 과목(그 학년 과목) */
  subjects: { id: number; name: string }[];
  currentSubjectId: number;
  /** 선생님 목록(교과별) */
  groups: TeacherGroup[];
  /** 그 시간에 들어갈 수 있는 선생님 */
  free: Set<number>;
  /** 그 시간이 교체 불가 시간인 선생님 → 이유(고를 수는 있고, 표시만 한다) */
  blocked?: Map<number, string>;
  /** 과목(null 이면 '자습')과 선생님으로 대강인지 자습인지 */
  kindOf: (subjectId: number | null, teacherId: number) => EditKind;
  isAdmin: boolean;
  /** 이미 넣은 대강·자습을 되돌릴 수 있는지 */
  canRestore: boolean;
  /** 관리자: 확정된 변경이 있는 수업(원래 수업으로 되돌리기) */
  canRevert?: boolean;
  /** 지금 이 수업 선생님(관리자 목록 맨 위에 '지금'으로) */
  currentTeacherId?: number | null;
  /** 지금 자습인지 */
  currentSelfStudy?: boolean;
  /** 기본 시간표의 선생님·과목·특별실 */
  origTeacherId?: number;
  origSubjectId?: number;
  /** 관리자만: 고를 수 있는 특별실(없으면 특별실 칸을 보이지 않음) */
  rooms?: { id: number; name: string }[];
  currentRoomId?: number | null;
  origRoomId?: number | null;
  onApply: (kind: EditKind, subjectId: number | null, teacherId: number | null, roomId?: number | null) => void;
  onRestore: () => void;
  onRevert?: () => void;
  onClose: () => void;
}) {
  // 지금 과목이 골라진 채로 시작한다(목록 맨 위)
  const [subject, setSubject] = useState<number | typeof STUDY | null>(currentSubjectId);
  // 관리자: 지금 선생님이 골라진 채로 시작(특별실만 바꿀 때 바로 적용)
  const [teacher, setTeacher] = useState<number | typeof NOBODY | null>(!isAdmin ? null : currentTeacherId != null ? currentTeacherId : currentSelfStudy ? NOBODY : null);
  const [room, setRoom] = useState<number | null>(currentRoomId ?? null);
  /** 관리자: 교과가 다른 선생님을 대강으로 넣을지(기본은 자습 감독. 이미 그렇게 넣은 대강이면 대강) */
  const [force, setForce] = useState(!!isAdmin && !currentSelfStudy && currentTeacherId != null && currentTeacherId !== origTeacherId);
  const [q, setQ] = useState("");
  const text = q.trim();
  // 그 시간에 들어갈 수 없는 선생님(수업·복무)은 목록에서 뺀다. 지금 이 수업 선생님은 관리자 목록에 남긴다
  const canPick = (id: number) => free.has(id) || (isAdmin && id === currentTeacherId);
  const shown = groups.map((g) => ({ ...g, list: g.list.filter((t) => canPick(t.id) && (!text || t.name.includes(text))) })).filter((g) => g.list.length);
  // 맨 위 지금 과목, 그다음 자습, 나머지 그 학년 과목
  const currentName = subjects.find((x) => x.id === currentSubjectId)?.name;
  const subjectList: { id: number | typeof STUDY; name: string }[] = [
    ...(currentName ? [{ id: currentSubjectId, name: currentName }] : []),
    { id: STUDY, name: "자습" },
    ...subjects.filter((x) => x.id !== currentSubjectId),
  ];
  const subjectName = (id: number | typeof STUDY) => (id === STUDY ? "자습" : (subjects.find((s) => s.id === id)?.name ?? ""));
  const teacherName = (id: number) => groups.flatMap((g) => g.list).find((t) => t.id === id)?.name ?? "";

  // 원래 선생님이 원래 과목을 그대로 하면(특별실만 바꾸거나 되돌림) 교과와 상관없이 보통 수업
  const plain = typeof teacher === "number" && teacher === origTeacherId && subject === (origSubjectId ?? currentSubjectId);
  const natural: EditKind | null = subject == null || teacher == null ? null : teacher === NOBODY ? "self_study" : plain ? "substitute" : kindOf(subject === STUDY ? null : subject, teacher);
  // 교과가 달라 자습이 되는 경우: 관리자는 대강으로 넣을 수 있다
  const crossDept = isAdmin && natural === "self_study" && typeof teacher === "number" && subject !== STUDY && subject != null;
  const kind: EditKind | null = crossDept && force ? "substitute" : natural;
  const roomChanged = !!rooms && room !== (currentRoomId ?? null);
  const action = plain
    ? teacher === currentTeacherId && subject === currentSubjectId
      ? "특별실 바꾸기"
      : "원래 선생님으로"
    : kind === "substitute"
      ? isAdmin
        ? "대강 넣기"
        : "대강 신청"
      : kind === "self_study"
        ? isAdmin
          ? "자습 넣기"
          : "자습 신청"
        : "과목과 선생님을 고르세요";
  // 아무것도 바뀌지 않으면 누를 수 없다(지금 선생님·과목·특별실 그대로)
  const sameTeacher = teacher === NOBODY ? currentTeacherId == null : teacher === currentTeacherId;
  const unchanged = sameTeacher && subject === currentSubjectId && !roomChanged && kind === (currentSelfStudy ? "self_study" : "substitute");
  const explain =
    kind === "substitute" && typeof teacher === "number" && subject != null && !plain
      ? `${teacherName(teacher)} 선생님이 ${josa(subjectName(subject), "을/를")} 가르칩니다(대강).${crossDept ? ` 교과가 달라도 관리자 판단으로 대강으로 넣습니다.` : ""}`
      : kind === "self_study" && subject != null && teacher != null
        ? `시간표에 '자습'으로 나옵니다${teacher === NOBODY ? "(선생님 없음)" : ` · ${teacherName(teacher)} 선생님 감독`}.${subject !== STUDY && teacher !== NOBODY ? ` ${teacherName(teacher)} 선생님은 ${subjectName(subject)} 교과가 아니어서 자습이 됩니다.` : ""}`
        : "";

  // 지금 과목: 꼬리표 없이 점선 테두리·밑줄로만 구분, 고른 것은 검은 칸
  const tone = (picked: boolean, current: boolean) =>
    picked ? `bg-ink font-semibold text-white ${current ? "underline decoration-dotted underline-offset-4" : ""}` : `hover:bg-paper ${current ? "outline outline-1 -outline-offset-2 outline-dashed outline-ink underline decoration-dotted underline-offset-4" : ""}`;

  return (
    <div className="fixed inset-0 z-50 !m-0 flex items-start justify-center bg-black/30 p-4 pt-12" onClick={onClose}>
      <div
        role="dialog"
        aria-label={isAdmin ? "수업 편집" : "과목/교사 수정"}
        className="card max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div>
          <div className="h2">
            {isAdmin ? "수업 편집" : "과목/교사 수정"} <span className="text-sm font-normal text-muted">이 날만</span>
          </div>
          <p className="mt-1 text-sm">
            <b>{label}</b>
          </p>
          <p className="text-xs text-muted">
            맨 위 지금 과목이 골라져 있습니다(다른 과목·자습으로 바꿔도 됩니다). 선생님을 고르세요. 그 시간에 들어갈 수 있는 선생님만 나옵니다.
            {isAdmin && " 지금 선생님도 골라져 있어 특별실만 바꿀 수도 있습니다. 매주 바꾸려면 관리 › 기본 시간표에서 고치세요."}
          </p>
        </div>

        {/* 왼쪽 과목, 오른쪽 선생님(그 시간에 들어갈 수 있는 선생님만). 각각 세로 목록 */}
        <div className="grid grid-cols-2 gap-4">
          <section aria-label="과목" className="min-w-0">
            <div className="mb-1 border-b border-line pb-1 text-[13px] font-bold">과목</div>
            <div className="max-h-[50vh] overflow-y-auto pr-1">
              {subjectList.map((s) => (
                <button
                  key={String(s.id)}
                  type="button"
                  aria-pressed={subject === s.id}
                  className={`block min-h-9 w-full px-2 text-left text-[15px] ${tone(subject === s.id, s.id === currentSubjectId)}`}
                  onClick={() => setSubject(s.id)}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </section>

          <section aria-label="선생님" className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2 border-b border-line pb-1">
              <span className="text-[13px] font-bold">선생님</span>
              <input type="search" value={q} aria-label="선생님 이름 찾기" placeholder="이름 찾기" autoComplete="off" className="input min-h-8 w-28 text-sm" onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="max-h-[50vh] overflow-y-auto pr-1">
              <button type="button" aria-pressed={teacher === NOBODY} className={`block min-h-9 w-full px-2 text-left text-[15px] ${tone(teacher === NOBODY, false)}`} onClick={() => setTeacher(NOBODY)}>
                선생님 없음
              </button>
              {shown.map((g) => (
                <div key={g.dept} role="group" aria-label={g.dept}>
                  <div className="mt-2 px-2 text-[12px] font-bold text-muted">{g.dept}</div>
                  {g.list.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={teacher === t.id}
                      className={`block min-h-9 w-full px-2 text-left text-[15px] ${tone(teacher === t.id, false)}`}
                      onClick={() => setTeacher(t.id)}
                    >
                      {t.name}
                      {isAdmin && t.id === currentTeacherId && <span className={`ml-1 text-xs ${teacher === t.id ? "text-white/80" : "text-muted"}`}>(지금)</span>}
                      {t.sub && <span className={`ml-1 text-xs ${teacher === t.id ? "text-white/80" : "text-muted"}`}>{t.sub}</span>}
                      {blocked?.has(t.id) && (
                        <span className={`ml-2 text-xs ${teacher === t.id ? "text-white/85" : "text-[#92400e]"}`} title="교체 불가 시간: 고르면 경고가 나옵니다">
                          교체 불가{blocked.get(t.id) ? `(${blocked.get(t.id)})` : ""}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ))}
              {!shown.length && <p className="px-2 py-2 text-sm text-muted">{text ? "맞는 이름이 없습니다." : "그 시간에 들어갈 수 있는 선생님이 없습니다."}</p>}
            </div>
          </section>
        </div>

        {rooms && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <label htmlFor="cover-room" className="text-[13px] font-bold">
              특별실
            </label>
            <select id="cover-room" className="input min-h-9 text-sm" value={room ?? ""} onChange={(e) => setRoom(e.target.value ? Number(e.target.value) : null)}>
              <option value="">교실{origRoomId == null ? " (원래)" : ""}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.id === origRoomId ? " (원래)" : ""}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-2 border-t border-line pt-3">
          {crossDept && (
            <div role="radiogroup" aria-label="교과가 다른 선생님" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="text-[13px] font-bold">교과가 다른 선생님:</span>
              <label className="flex items-center gap-1.5">
                <input type="radio" name="cover-force" checked={!force} onChange={() => setForce(false)} /> 자습 감독으로
              </label>
              <label className="flex items-center gap-1.5">
                <input type="radio" name="cover-force" checked={force} onChange={() => setForce(true)} /> 대강으로 넣기
              </label>
            </div>
          )}
          {explain && <p className="text-sm">{explain}</p>}
          <div className="flex flex-wrap gap-2">
            {canRestore && (
              <button type="button" className="btn" onClick={onRestore}>
                대강·자습 취소
              </button>
            )}
            {!canRestore && canRevert && onRevert && (
              <button type="button" className="btn" onClick={onRevert} title="교체·대강·자습·특별실 변경을 모두 없애고 기본 시간표대로">
                원래 수업으로 되돌리기
              </button>
            )}
            <button type="button" className="btn ml-auto" onClick={onClose}>
              닫기
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!kind || unchanged}
              onClick={() => kind && onApply(kind, subject === STUDY || subject == null ? null : subject, typeof teacher === "number" ? teacher : null, rooms ? room : undefined)}
            >
              {action}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
