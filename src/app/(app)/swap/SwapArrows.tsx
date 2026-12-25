"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** 칸(data-slot)에서 칸으로 가는 화살표. two 면 서로 자리를 바꾸는 것(양쪽 화살촉 하나) */
export type BoardArrow = { from: string; to: string; two: boolean };

const HEAD = 12;
/** 화살표 몸통 두께와, 둘레의 아주 얇은 흰 테두리(양쪽 합) */
const LINE = 3;
const RIM = 1.6;

type Box = { x: number; y: number; w: number; h: number };

/**
 * 곧은 화살표 하나를 그림(svg)으로. 칸 테두리 바로 앞에서 출발하고 멈춘다.
 * 다른 번호 칸(others) 위를 지나가면 옆으로 비켜 가고, 아니면 여러 화살표가 겹치지 않게 바깥쪽으로 조금 벌린다.
 */
function shape(a: Box, b: Box, others: Box[], two: boolean, animate: boolean, delay: number): { html: string; span: number } {
  const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / L;
  const uy = (b.y - a.y) / L;
  let off = 0;
  if (!two && others.length) {
    const side = (o: Box) => (o.x - a.x) * -uy + (o.y - a.y) * ux;
    const along = (o: Box) => (o.x - a.x) * ux + (o.y - a.y) * uy;
    const over = others.find((o) => along(o) > 20 && along(o) < L - 20 && Math.abs(side(o)) < 34);
    const s = over ? side(over) : others.reduce((t, o) => t + side(o), 0);
    off = over ? (s > 1 ? -28 : 28) : s > 2 ? -9 : 9;
  }
  const ox = -uy * off;
  const oy = ux * off;
  // 가운데에서 테두리까지의 거리
  const edge = (r: Box, vx: number, vy: number) =>
    Math.max(0, Math.min(vx ? ((vx > 0 ? r.w : -r.w) - ox) / vx : Infinity, vy ? ((vy > 0 ? r.h : -r.h) - oy) / vy : Infinity));
  let s = edge(a, ux, uy) + 4;
  let e = L - edge(b, -ux, -uy) - 4;
  // 바로 옆 칸: 사이가 좁으니 가장 짧은 모양으로
  const min = two ? 25 : 26;
  if (e - s < min) {
    const m = (s + e) / 2;
    s = m - min / 2;
    e = m + min / 2;
  }
  const n = (v: number) => v.toFixed(1);
  const at = (t: number, w = 0) => [a.x + ox + ux * t - uy * w, a.y + oy + uy * t + ux * w];
  const pt = (t: number, w = 0) => at(t, w).map(n).join();
  const span = animate ? Math.min(700, 260 + (e - s) * 0.45) : 0;
  const l0 = s + (two ? HEAD - 2 : 1.5);
  const l1 = e - HEAD + 2;
  const [x1, y1] = at(l0);
  const [x2, y2] = at(l1);
  const cls = (c: string) => (animate ? ` class="${c}"` : "");
  const head = (tip: number, back: number, color: string, w: number) =>
    `<polygon${cls("arrow-head")} style="--d:${Math.round(delay + span)}ms" points="${pt(tip)} ${pt(back, HEAD * 0.42)} ${pt(back, -HEAD * 0.42)}" fill="${color}" stroke-width="${w}" stroke-linejoin="round"/>`;
  const draw = (color: string, more: number) =>
    (l1 > l0
      ? `<line${cls("arrow-line")} pathLength="1" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke-width="${LINE + more}" stroke-linecap="round" style="--d:${Math.round(delay)}ms;--s:${Math.round(span)}ms"/>`
      : "") +
    head(e - 1.5, e - HEAD + 1.5, color, LINE + more) +
    (two ? head(s + 1.5, s + HEAD - 1.5, color, LINE + more) : "");
  const ink = "var(--color-ink)";
  return { html: `<g stroke="#fff" opacity=".7">${draw("#fff", RIM)}</g><g stroke="${ink}">${draw(ink, 0)}</g>`, span };
}

/**
 * 시간표 표 위에 교체 화살표를 그린다. 옮길 수 있는 칸(data-can)에 마우스를 올리면 그 칸으로 보낼 때의 화살표를 미리 보여 주고,
 * 바뀌는 수업만 또렷하게 남긴다(나머지 칸은 흐리게). 마우스를 따라 표 전체를 다시 그리지 않도록 이 부품만 다시 그린다.
 * Windows 에서 애니메이션을 끈 PC 에서는 움직이지 않고 화살표만 바로 나온다.
 */
export default function SwapArrows({ arrowsFor, children }: { arrowsFor: (hov: string | null) => { list: BoardArrow[]; lit: string[] | null }; children: ReactNode }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [hov, setHov] = useState<string | null>(null);
  /** 이미 그려진 화살표: 다시 그릴 때 움직이지 않는다 */
  const drawn = useRef<{ ids: Set<string>; html: string }>({ ids: new Set(), html: "" });

  useLayoutEffect(() => {
    const box = boxRef.current;
    const svg = svgRef.current;
    if (!box || !svg) return;
    const { list, lit } = arrowsFor(hov);
    const tiles = new Map([...box.querySelectorAll<HTMLElement>("[data-slot]")].map((t) => [t.dataset.slot!, t]));
    box.toggleAttribute("data-focus", !!lit);
    for (const [k, t] of tiles) t.toggleAttribute("data-lit", !!lit?.includes(k));

    const boxOf = (k: string): Box | null => {
      const td = tiles.get(k)?.closest("td");
      return td ? { x: td.offsetLeft + td.offsetWidth / 2, y: td.offsetTop + td.offsetHeight / 2 - 3, w: td.offsetWidth / 2 - 1, h: td.offsetHeight / 2 - 1 } : null;
    };
    const slots = [...new Set(list.flatMap((a) => [a.from, a.to]))];
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ids = new Set<string>();
    let html = "";
    let key = "";
    let delay = 0;
    for (const a of list) {
      const [f, t] = [boxOf(a.from), boxOf(a.to)];
      if (!f || !t) continue;
      const id = `${a.from}>${a.to}${a.two ? "<" : ""}`;
      ids.add(id);
      const others = slots.filter((k) => k !== a.from && k !== a.to).map(boxOf).filter((x): x is Box => !!x);
      const fresh = !calm && !drawn.current.ids.has(id);
      const r = shape(f, t, others, a.two, fresh, delay);
      if (fresh) delay += r.span * 0.85;
      html += r.html;
      key += id + JSON.stringify([f, t, others]);
    }
    // 화살표도 자리도 그대로면 두어서 뻗어 나가던 움직임이 끊기지 않게
    if (drawn.current.html !== key) svg.innerHTML = html;
    drawn.current = { ids, html: key };
  });

  const track = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const k = (e.target as Element).closest?.("td")?.querySelector<HTMLElement>("[data-can]")?.dataset.slot ?? null;
    if (k !== hov) setHov(k);
  };
  return (
    <div ref={boxRef} className="swap-focus relative w-fit" onPointerOver={track} onPointerMove={track} onPointerLeave={() => setHov(null)}>
      {children}
      <svg ref={svgRef} aria-hidden className="pointer-events-none absolute inset-0 z-[8] h-full w-full print:hidden" />
    </div>
  );
}
