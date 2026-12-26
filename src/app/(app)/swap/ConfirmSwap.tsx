"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type SwapMove = { key: string; n: number; what: string; from: string; to: string };

type Rect = { x: number; y: number; w: number; h: number };
const GAP = 14;

/**
 * 창을 놓을 자리(화면 기준): 마지막에 누른 칸의 둘레 가운데 번호 칸과 화살표를 가장 덜 가리는 곳.
 * top 은 위에 붙어 있는 메뉴 줄의 아래쪽 끝
 */
function spot(last: Rect, cells: Rect[], w: number, h: number, top: number): { x: number; y: number } {
  const [W, H] = [document.documentElement.clientWidth, window.innerHeight];
  const mid = (r: Rect) => [r.x + r.w / 2, r.y + r.h / 2];
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(v, Math.max(a, b)));
  const cx = last.x + last.w / 2 - w / 2;
  const cy = last.y + last.h / 2 - h / 2;
  const tries = [
    { x: cx, y: last.y + last.h + GAP },
    { x: cx, y: last.y - h - GAP },
    { x: last.x + last.w + GAP, y: cy },
    { x: last.x - w - GAP, y: cy },
    // 비스듬한 옆자리: 칸과 윗변 또는 아랫변을 맞춘다
    ...[last.y, last.y + last.h - h].flatMap((y) => [{ x: last.x - w - GAP, y }, { x: last.x + last.w + GAP, y }]),
  ].map((t) => ({ x: clamp(t.x, 12, W - w - 12), y: clamp(t.y, top + 8, H - h - 12) }));
  const cost = (t: { x: number; y: number }) => {
    const hit = (x: number, y: number) => x > t.x - 6 && x < t.x + w + 6 && y > t.y - 6 && y < t.y + h + 6;
    let c = 0;
    for (const r of cells) if (t.x < r.x + r.w && t.x + w > r.x && t.y < r.y + r.h && t.y + h > r.y) c += 100;
    cells.forEach((r, i) => {
      const [[x1, y1], [x2, y2]] = [mid(r), mid(cells[(i + 1) % cells.length])];
      for (let k = 1; k < 40; k++) if (hit(x1 + ((x2 - x1) * k) / 40, y1 + ((y2 - y1) * k) / 40)) c++;
    });
    return c;
  };
  return tries.reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

/**
 * 마지막 칸을 고르면 뜨는 확인 창. 번호 칸과 화살표를 보면서 정할 수 있게 뒤를 어둡게 하지 않고 칸 옆에 띄운다.
 * '예'를 누르면(대강·자습은 넣자마자) 같은 자리에서 다음에 할 일(next)을 묻는다: 복무 설정하기 / 수업 더 바꾸기
 */
export default function ConfirmSwap({ slots, moves, next, onYes, onNo }: {
  /** 번호 칸들(①부터). 마지막이 방금 누른 칸 */
  slots: string[];
  moves: SwapMove[];
  /** 바꾸는 내용에 넣은 뒤: 제목과 첫 단추 글자. 없으면 "이대로 교체하시겠어요?" */
  next?: { title: string; go: string } | null;
  onYes: () => void;
  onNo: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const key = slots.join();
  useLayoutEffect(() => {
    const put = () => {
      const box = ref.current;
      if (!box) return;
      // 같은 칸이 선생님·학급 시간표에 모두 있으면 화면에 보이는 쪽
      const cell = (k: string): Rect | null => {
        const all = [...document.querySelectorAll<HTMLElement>(`[data-slot="${k}"]`)].map((e) => e.getBoundingClientRect());
        const r = all.find((x) => x.bottom > 0 && x.top < window.innerHeight) ?? all[0];
        return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
      };
      const cells = key.split(",").map(cell).filter((x): x is Rect => !!x);
      const last = cells.at(-1);
      if (!last) return setAt({ left: 12, top: window.scrollY + 120 });
      const p = spot(last, cells, box.offsetWidth, box.offsetHeight, document.querySelector("body header")?.getBoundingClientRect().bottom ?? 0);
      // 화면을 내려도 칸 옆에 붙어 있게 문서 기준 자리로 둔다
      setAt({ left: p.x + window.scrollX, top: p.y + window.scrollY });
    };
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, [key]);
  const asking = !next;
  useLayoutEffect(() => yes.current?.focus({ preventScroll: true }), [key, asking]);
  return createPortal(
    <>
      {/* 창이 떠 있는 동안 다른 칸이 잘못 눌리지 않게 */}
      <div className="fixed inset-0 z-[35]" onContextMenu={(e) => e.preventDefault()} />
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="swap-ask"
        aria-describedby={asking ? "swap-ask-list" : undefined}
        className="confirm-swap absolute z-[36] w-[370px] rounded-xl border-2 border-ink bg-white p-4 text-ink shadow-[0_6px_0_var(--color-ink),0_18px_28px_rgb(20_40_70/.3)]"
        style={at ?? { left: 0, top: 0, opacity: 0 }}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          // 두 단추 사이만 오간다
          e.preventDefault();
          const b = [...ref.current!.querySelectorAll("button")];
          b[(b.indexOf(document.activeElement as HTMLButtonElement) + 1) % b.length].focus();
        }}
      >
        <h2 id="swap-ask" className="jua text-[22px] leading-tight">{next?.title ?? "이대로 교체하시겠어요?"}</h2>
        {asking && <ul id="swap-ask-list" className="mt-2 space-y-1 text-sm">
          {moves.map((m) => (
            <li key={m.key} className="flex items-start gap-2">
              <span aria-hidden className="jua mt-px flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full bg-ink text-xs leading-none text-white">{m.n}</span>
              <span>
                <b>{m.what}</b>
                <span className="block text-[13px] text-muted">
                  {m.from} → {m.to}
                </span>
              </span>
            </li>
          ))}
        </ul>}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button ref={yes} type="button" className="btn-primary min-h-11 text-base" onClick={(e) => (asking || e.detail < 2) && onYes()}>
            {next?.go ?? "예"}
          </button>
          <button type="button" className="btn min-h-11 text-base" onClick={onNo}>
            {next ? "수업 더 바꾸기" : "아니오"}
          </button>
        </div>
        {asking && <p className="mt-2.5 text-xs text-muted">아니오를 누르면 마지막 칸을 다시 고릅니다.</p>}
      </div>
    </>,
    document.body,
  );
}
