"use client";

import { useState } from "react";

/** 복무 적기의 '종일' 체크와 교시 고르기: 종일이면 교시 칸을 꺼서 헷갈리지 않게 한다 */
export default function Periods({ maxP, from = 1, to = maxP }: { maxP: number; from?: number; to?: number }) {
  const [allDay, setAllDay] = useState(from === 1 && to >= maxP);
  const list = Array.from({ length: maxP }, (_, i) => i + 1);
  return (
    <>
      <label className="flex min-h-10 items-center gap-1.5 text-sm">
        <input type="checkbox" name="allDay" value="1" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
        종일
      </label>
      <label className={allDay ? "opacity-50" : ""}>
        <span className="label">교시 {allDay ? "(종일이라 쓰지 않음)" : ""}</span>
        <span className="flex items-center gap-1">
          <select name="periodFrom" className="input" defaultValue={from} aria-label="시작 교시" disabled={allDay}>
            {list.map((p) => (
              <option key={p} value={p}>
                {p}교시
              </option>
            ))}
          </select>
          ~
          <select name="periodTo" className="input" defaultValue={Math.min(to, maxP)} aria-label="끝 교시" disabled={allDay}>
            {list.map((p) => (
              <option key={p} value={p}>
                {p}교시
              </option>
            ))}
          </select>
        </span>
      </label>
    </>
  );
}
