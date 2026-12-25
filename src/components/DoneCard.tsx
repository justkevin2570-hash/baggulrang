"use client";

import { useEffect, useRef, useState } from "react";

type Piece = { title: string; sub: string };
const KEY = "swap-done-v1";

/** 확정 단추를 누를 때 적어 둔다: 확정이 끝나 화면이 새로 열리면 DoneCard 가 한 번만 꺼내 쓴다 */
export function rememberDone(moved: boolean, pieces: Piece[]) {
  sessionStorage.setItem(KEY, JSON.stringify({ moved, pieces }));
}

/** 관리자가 확정한 뒤 한 번 뜨는 '교체 완료' 창. 새로고침하거나 주소로 다시 열면 뜨지 않는다 */
export default function DoneCard({ text }: { text: string }) {
  const [done, setDone] = useState<{ moved: boolean; pieces: Piece[] } | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
      sessionStorage.removeItem(KEY);
      if (v?.pieces?.length && text.startsWith("확정했습니다")) setDone(v);
    } catch {
      sessionStorage.removeItem(KEY);
    }
  }, [text]);
  useEffect(() => {
    if (done && !ref.current?.open) ref.current?.showModal();
  }, [done]);
  if (!done) return null;
  const two = done.pieces.length > 1;
  return (
    <dialog
      ref={ref}
      aria-labelledby="done-h"
      onClose={() => setDone(null)}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      className="m-auto w-[min(440px,92vw)] rounded-xl bg-white text-center text-ink shadow-[0_8px_0_var(--color-board-deep)] backdrop:bg-ink/50"
    >
      <div className="px-8 pt-8 pb-7">
        <div aria-hidden className="relative h-20">
          {done.pieces.map((x, i) => (
            <div key={i} className={`absolute inset-x-0 top-1 mx-auto h-[68px] w-28 ${two ? (i ? "swap-left" : "swap-right") : ""}`}>
              <div className={`tile flex flex-col justify-center px-2 pb-1 text-sm leading-tight ${i ? "tile-ok" : "bg-signal text-[#2b0e02]"}`}>
                <b className="truncate">{x.title}</b>
                <span className="truncate">{x.sub}</span>
              </div>
            </div>
          ))}
        </div>
        <h2 id="done-h" className="jua mt-4 text-4xl text-head">
          {done.moved ? "교체 완료" : "반영 완료"}
        </h2>
        <p className="mt-2 text-[15px] break-keep">{text.replace(/^확정했습니다\.\s*/, "")}</p>
        <button type="button" autoFocus className="btn-signal mt-5 min-h-11 min-w-32" onClick={() => ref.current?.close()}>
          확인
        </button>
      </div>
    </dialog>
  );
}
