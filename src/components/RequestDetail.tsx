"use client";

import { useEffect, useRef, useState } from "react";
import { IconArrowRight } from "@tabler/icons-react";
import ChainDiagram from "@/components/ChainDiagram";
import type { RequestView } from "@/lib/server/requestView";

/**
 * 교체 신청 내용: 수업마다 한 줄씩(원래 → 옮길 곳) 표와, 교체 화면 추천과 같은 '수업이 옮겨 가는' 그림.
 * 그림은 화면에 처음 보일 때 한 번 저절로 움직이고, 버튼으로 다시 본다.
 * 학교 PC 는 Windows '애니메이션 효과'를 꺼 둔 곳이 많아(그러면 브라우저가 '움직임 줄이기'로 알린다) 그 설정과 상관없이
 * 한 번은 움직인다. 되풀이하지 않고 천천히 한 번이라 어지럽지 않다.
 */
export default function RequestDetail({ view }: { view: RequestView }) {
  const { lines, moves, names } = view;
  const box = useRef<HTMLDivElement>(null);
  const [anim, setAnim] = useState({ after: false, token: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el || !moves.length) return;
    let timer = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        // 화면에 들어오고 잠깐 처음 모습을 보여 준 뒤 움직인다
        timer = window.setTimeout(() => setAnim((a) => (a.after ? a : { after: true, token: a.token + 1 })), 500);
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(timer);
    };
  }, [moves.length]);

  if (!lines.length) return null;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full max-w-[44rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-1.5 pr-4 font-semibold">수업</th>
              <th className="py-1.5 pr-3 font-semibold">원래</th>
              <th aria-label="바뀜" className="w-8" />
              <th className="py-1.5 font-semibold">바뀐 뒤</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className={`border-b border-line last:border-b-0 ${l.other ? "bg-amber-50" : ""}`}>
                <td className="py-2 pr-4 align-middle">
                  <b className="font-semibold">
                    {l.cls} {l.subj}
                  </b>
                  {l.other && <span className="block text-xs text-amber-900">{l.teacher} 선생님 수업</span>}
                </td>
                <td className="mono w-px py-2 pr-3 align-middle whitespace-nowrap">{l.from}</td>
                <td className="py-2 align-middle text-[#D85A30]">
                  <IconArrowRight size={16} stroke={2} aria-hidden />
                </td>
                <td className="py-2 align-middle">
                  {l.to && <b className="mono font-semibold whitespace-nowrap">{l.to}</b>}
                  {l.to && l.change && " · "}
                  {l.change && <span className={l.to ? "" : "font-semibold"}>{l.change}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {moves.length > 0 && (
        <div ref={box}>
          <ChainDiagram
            compact
            plan={{ changes: [], moves, count: moves.length, score: 0 }}
            sourceKeys={new Set()}
            teacher={(id) => names.teachers[String(id)] ?? ""}
            className={(ids) => names.classes[ids.join(",")] ?? ""}
            subj={(o) => names.subjects[String(o.subjectId)] ?? ""}
            after={anim.after}
            token={anim.token}
          />
          <button
            type="button"
            className="btn mt-1 min-h-9 text-sm"
            aria-pressed={anim.after}
            onClick={() => setAnim((a) => ({ after: !a.after, token: a.token + 1 }))}
          >
            {anim.after ? "처음 모습" : "결과 보기"}
          </button>
        </div>
      )}
    </div>
  );
}
