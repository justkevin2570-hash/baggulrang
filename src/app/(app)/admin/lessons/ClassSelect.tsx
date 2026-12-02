"use client";

import { useRouter } from "next/navigation";

type Opt = { id: number; label: string; group?: string };

/** 기본 시간표 편집: 학급 / 선생님 가운데 누구 기준으로 볼지, 언제부터 바꿀지 */
export default function LessonsPicker({ mode, value, classes, teachers, from, today }: { mode: "class" | "teacher"; value: number; classes: Opt[]; teachers: Opt[]; from: string; today: string }) {
  const router = useRouter();
  const go = (m: "class" | "teacher", id: number | string, f = from) => router.push(`/admin/lessons?${new URLSearchParams({ [m]: String(id), ...(f !== today ? { from: f } : {}) })}`);
  const opts = mode === "class" ? classes : teachers;
  const groups = [...new Set(opts.map((o) => o.group ?? ""))];
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div role="group" aria-label="보는 기준" className="flex overflow-hidden rounded-md border border-edge bg-white">
        {(["class", "teacher"] as const).map((m, i) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => go(m, (m === "class" ? classes : teachers)[0]?.id ?? "")}
            className={`min-h-10 px-4 text-sm ${i > 0 ? "border-l border-edge" : ""} ${mode === m ? "bg-ink font-semibold text-white" : "hover:bg-paper"}`}
          >
            {m === "class" ? "학급" : "선생님"}
          </button>
        ))}
      </div>
      <label>
        <span className="sr-only">{mode === "class" ? "학급" : "선생님"} 선택</span>
        <select className="input" value={value} onChange={(e) => go(mode, e.target.value)}>
          {groups.map((g) =>
            g ? (
              <optgroup key={g} label={g}>
                {opts.filter((o) => (o.group ?? "") === g).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ) : (
              opts.filter((o) => !o.group).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))
            ),
          )}
        </select>
      </label>
      <label>
        <span className="label">보는 날짜 · 언제부터 바꿀지</span>
        <input type="date" className="input" value={from} onChange={(e) => e.target.value && go(mode, value, e.target.value)} />
      </label>
    </div>
  );
}
