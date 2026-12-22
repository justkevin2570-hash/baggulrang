"use client";

import { useRouter } from "next/navigation";
import TeacherPicker, { type TeacherGroup } from "@/components/TeacherPicker";

type Opt = { id: number; label: string; group?: string };

/** 누구의 시간표를 볼지: 선생님 / 학급 두 가지만. 목록 맨 위 "전체"는 하루 보기. teachers: 교과 순서대로 묶은 선생님 */
export default function TimetablePicker({ view, id, date, teachers, classes, myTeacherId }: { view: "teacher" | "class"; id: string; date: string; teachers: TeacherGroup[]; classes: Opt[]; myTeacherId: number | null }) {
  const router = useRouter();
  const go = (q: Record<string, string>) => router.push(`/timetable?${new URLSearchParams({ ...q, date })}`);
  const opts = classes;
  const tabs = [
    { v: "teacher" as const, label: "선생님" },
    { v: "class" as const, label: "학급" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-3 print:hidden">
      <div role="group" aria-label="시간표 고르기" className="flex overflow-hidden rounded-md border border-edge bg-white">
        {tabs.map((x, i) => (
          <button
            key={x.v}
            type="button"
            aria-pressed={view === x.v}
            onClick={() => go({ view: x.v, id: x.v === "teacher" && myTeacherId ? String(myTeacherId) : "all" })}
            className={`min-h-11 px-4 text-[15px] sm:px-5 ${i > 0 ? "border-l border-edge" : ""} ${view === x.v ? "bg-ink font-semibold text-white" : "hover:bg-paper"}`}
          >
            {x.label}
          </button>
        ))}
      </div>
      {/* 선생님: 교체 화면과 같은 교과별 고르기 창(맨 위 '전체 선생님'은 하루 보기) */}
      {view === "teacher" && (
        <TeacherPicker
          hideLabel
          allLabel="전체 선생님"
          value={id === "all" ? 0 : Number(id)}
          onChange={(tid) => go({ view: "teacher", id: tid === 0 ? "all" : String(tid) })}
          meId={myTeacherId}
          groups={teachers}
        />
      )}
      {view === "class" && (
      <label className="flex items-center gap-2">
        <span className="sr-only">학급 선택</span>
        <select className="input min-h-11 text-[15px]" value={id} onChange={(e) => go({ view, id: e.target.value })}>
          <option value="all">전체 학급</option>
          {/* 교과(학년)별로 묶어 찾기 쉽게 */}
          {[...new Set(opts.map((o) => o.group ?? ""))].map((g) => (
            <optgroup key={g} label={g || "기타"}>
              {opts
                .filter((o) => (o.group ?? "") === g)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      )}
      {/* 휴대폰에서는 표가 위쪽에서 시작하도록 감춘다(요일 줄과 지난주·다음 주로 옮긴다) */}
      <label className="hidden items-center gap-2 sm:flex">
        <span className="sr-only">날짜로 바로 가기</span>
        <input
          type="date"
          className="input min-h-11 text-[15px]"
          value={date}
          title="날짜로 바로 가기"
          onChange={(e) => e.target.value && router.push(`/timetable?${new URLSearchParams({ view, id, date: e.target.value })}`)}
        />
      </label>
      {myTeacherId != null && !(view === "teacher" && id === String(myTeacherId)) && (
        <button type="button" className="btn min-h-11" onClick={() => go({ view: "teacher", id: String(myTeacherId) })}>
          내 시간표
        </button>
      )}
    </div>
  );
}
