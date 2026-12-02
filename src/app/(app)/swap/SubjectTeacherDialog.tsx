"use client";

import { useState } from "react";
import type { TeacherGroup } from "@/components/TeacherPicker";

export type EditKind = "substitute" | "self_study";

/** '자습' 과목(실제 과목이 아니라 자습으로 처리한다는 뜻) */
const STUDY = "study" as const;
/** 선생님 없이(자습만) */
const NOBODY = "nobody" as const;

/**
 * 과목/교사 수정: 수업 1회의 과목과 선생님을 고른다. 처음에는 아무것도 고르지 않은 상태.
 * 고른 과목의 교과와 고른 선생님의 교과가 같으면 대강, 아니면 자습(시간표에는 '자습'으로 나온다).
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
  onApply,
  onRestore,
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
  onApply: (kind: EditKind, subjectId: number | null, teacherId: number | null) => void;
  onRestore: () => void;
  onClose: () => void;
}) {
  // 지금 과목이 골라진 채로 시작한다(목록 맨 위)
  const [subject, setSubject] = useState<number | typeof STUDY | null>(currentSubjectId);
  const [teacher, setTeacher] = useState<number | typeof NOBODY | null>(null);
  const [q, setQ] = useState("");
  const text = q.trim();
  // 그 시간에 들어갈 수 없는 선생님(수업·복무)은 목록에서 뺀다
  const shown = groups.map((g) => ({ ...g, list: g.list.filter((t) => free.has(t.id) && (!text || t.name.includes(text))) })).filter((g) => g.list.length);
  // 맨 위 지금 과목, 그다음 자습, 나머지 그 학년 과목
  const currentName = subjects.find((x) => x.id === currentSubjectId)?.name;
  const subjectList: { id: number | typeof STUDY; name: string }[] = [
    ...(currentName ? [{ id: currentSubjectId, name: currentName }] : []),
    { id: STUDY, name: "자습" },
    ...subjects.filter((x) => x.id !== currentSubjectId),
  ];
  const subjectName = (id: number | typeof STUDY) => (id === STUDY ? "자습" : (subjects.find((s) => s.id === id)?.name ?? ""));
  const teacherName = (id: number) => groups.flatMap((g) => g.list).find((t) => t.id === id)?.name ?? "";

  const kind: EditKind | null = subject == null || teacher == null ? null : teacher === NOBODY ? "self_study" : kindOf(subject === STUDY ? null : subject, teacher);
  const action = kind === "substitute" ? (isAdmin ? "대강 넣기" : "대강 신청") : kind === "self_study" ? (isAdmin ? "자습 넣기" : "자습 신청") : "과목과 선생님을 고르세요";
  const explain =
    kind === "substitute" && typeof teacher === "number" && subject != null
      ? `${teacherName(teacher)} 선생님이 ${subjectName(subject)}을(를) 가르칩니다.`
      : kind === "self_study" && subject != null && teacher != null
        ? `시간표에 '자습'으로 나옵니다${teacher === NOBODY ? "(선생님 없음)" : ` · ${teacherName(teacher)} 선생님`}.${subject !== STUDY && teacher !== NOBODY ? ` ${teacherName(teacher)} 선생님은 ${subjectName(subject)} 교과가 아니어서 자습이 됩니다.` : ""}`
        : "";

  // 지금 과목: 꼬리표 없이 점선 테두리·밑줄로만 구분, 고른 것은 검은 칸
  const tone = (picked: boolean, current: boolean) =>
    picked ? `bg-ink font-semibold text-white ${current ? "underline decoration-dotted underline-offset-4" : ""}` : `hover:bg-paper ${current ? "outline outline-1 -outline-offset-2 outline-dashed outline-ink underline decoration-dotted underline-offset-4" : ""}`;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-12" onClick={onClose}>
      <div
        role="dialog"
        aria-label="과목/교사 수정"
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
          <div className="h2">과목/교사 수정</div>
          <p className="mt-1 text-sm">
            <b>{label}</b>
          </p>
          <p className="text-xs text-muted">맨 위 지금 과목이 골라져 있습니다(다른 과목·자습으로 바꿔도 됩니다). 선생님을 고르세요. 그 시간에 들어갈 수 있는 선생님만 나옵니다.</p>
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

        <div className="space-y-2 border-t border-line pt-3">
          {explain && <p className="text-sm">{explain}</p>}
          <div className="flex flex-wrap gap-2">
            {canRestore && (
              <button type="button" className="btn" onClick={onRestore}>
                대강·자습 취소
              </button>
            )}
            <button type="button" className="btn ml-auto" onClick={onClose}>
              닫기
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!kind}
              onClick={() => kind && onApply(kind, subject === STUDY || subject == null ? null : subject, typeof teacher === "number" ? teacher : null)}
            >
              {action}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
