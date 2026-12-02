"use client";

import { useState } from "react";

/** 학교급별 기본 수업 시간(분). 처음 값일 뿐이고 아래 칸에서 바꿀 수 있다(단축수업 등) */
const LEVEL_MINUTES: Record<string, number> = { high: 50, middle: 45 };

/** "0900" · "900" · "9:00" · "09:00" → "09:00". 알아볼 수 없으면 null */
export function toHHMM(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2}):?(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

/**
 * 칸을 누르면 안의 시각을 통째로 고른다: 이미 "09:00"(5자, 최대 길이)이 차 있으면
 * 커서만 놓고 숫자를 쳐도 아무것도 안 들어가서, 고른 채로 두어 치는 대로 덮어쓰게 한다.
 * (누른 직후 브라우저가 커서를 다시 놓으므로 한 박자 뒤에 고른다)
 */
const selectAll = (e: React.FocusEvent<HTMLInputElement>) => {
  const el = e.currentTarget;
  requestAnimationFrame(() => el.select());
};

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const t = Math.min(23 * 60 + 59, h * 60 + m + minutes);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/**
 * 학교 설정의 학교급 · 수업 시간(분) · 교시 시간.
 * 시작 시각에 "0900"처럼 숫자만 적어도 09:00으로 바꾸고, 끝 시각은 수업 시간(분)만큼 더해 채운다.
 * 끝 시각은 직접 고쳐도 된다(시작 시각을 다시 바꾸기 전까지 그대로).
 */
export default function PeriodTimes(props: { maxP: number; level: string; minutes: number; periods: { number: number; startTime: string; endTime: string }[] }) {
  const [level, setLevel] = useState(props.level);
  const [minutes, setMinutes] = useState(String(props.minutes));
  const init = (p: number, k: "startTime" | "endTime") => props.periods.find((x) => x.number === p)?.[k]?.slice(0, 5) ?? "";
  const [times, setTimes] = useState(() => Array.from({ length: Math.max(10, props.maxP) }, (_, i) => ({ start: init(i + 1, "startTime"), end: init(i + 1, "endTime") })));
  const len = Math.max(1, Math.min(180, Number(minutes) || LEVEL_MINUTES[level] || 50));

  const set = (i: number, patch: Partial<{ start: string; end: string }>) => setTimes((t) => t.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  /** 시작 시각을 다 적었을 때: 09:00 꼴로 맞추고 끝 시각을 채운다 */
  const commitStart = (i: number, raw: string) => {
    const v = toHHMM(raw);
    if (v) set(i, { start: v, end: addMinutes(v, len) });
  };
  const commitEnd = (i: number, raw: string) => {
    const v = toHHMM(raw);
    if (v) set(i, { end: v });
  };

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="schoolLevel">학교급</label>
          <select
            id="schoolLevel"
            name="schoolLevel"
            className="input w-40"
            value={level}
            onChange={(e) => {
              setLevel(e.target.value);
              setMinutes(String(LEVEL_MINUTES[e.target.value] ?? 50));
            }}
          >
            <option value="high">고등학교 (50분)</option>
            <option value="middle">중학교 (45분)</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="lessonMinutes">한 교시 수업 시간(분) · 시작 시각을 적을 때 끝 시각을 채우는 데만 씀(그날만 단축은 아직 없음)</label>
          <input id="lessonMinutes" name="lessonMinutes" type="number" min={1} max={180} className="input w-24" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </div>
      </div>
      <div>
        <label className="label">교시 시간 · 시작 시각에 0900처럼 적으면 끝 시각이 {len}분 뒤로 채워집니다</label>
        <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
          {times.slice(0, props.maxP).map((t, i) => {
            const p = i + 1;
            return (
              <div key={p} className="flex items-center gap-1.5 text-sm">
                <span className="w-12 shrink-0 font-semibold">{p}교시</span>
                <input
                  name={`start${p}`}
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  placeholder="09:00"
                  aria-label={`${p}교시 시작`}
                  className="input mono min-w-0 flex-1 text-center"
                  value={t.start}
                  onChange={(e) => {
                    const raw = e.target.value;
                    set(i, { start: raw });
                    // 숫자 4개를 다 적으면 바로 바꾼다(0900 → 09:00)
                    if (/^\d{4}$/.test(raw)) commitStart(i, raw);
                  }}
                  onFocus={selectAll}
                  onBlur={(e) => commitStart(i, e.target.value)}
                />
                <span>~</span>
                <input
                  name={`end${p}`}
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  placeholder="09:50"
                  aria-label={`${p}교시 끝`}
                  className="input mono min-w-0 flex-1 text-center"
                  value={t.end}
                  onChange={(e) => {
                    const raw = e.target.value;
                    set(i, { end: raw });
                    if (/^\d{4}$/.test(raw)) commitEnd(i, raw);
                  }}
                  onFocus={selectAll}
                  onBlur={(e) => commitEnd(i, e.target.value)}
                />
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
