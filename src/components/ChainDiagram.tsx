"use client";

import { useEffect, useState } from "react";
import { formatDateShort } from "@/lib/timetable/dates";
import { chainRows, type ChainCard, type ChainPlan } from "@/lib/timetable/board";
import type { Occurrence } from "@/lib/timetable/types";

const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩";
/** 소수 둘째 자리까지: 서버와 브라우저의 계산 끝자리가 달라 그림이 어긋났다는 경고가 나지 않게 */
const r2 = (v: number) => Math.round(v * 100) / 100;
/** 추천 그림 화살촉(날렵한 오목 촉): 길이, 뒤쪽 파인 곳까지 거리, 칸 테두리와 띄우는 거리(px) */
const HEAD_LEN = 11;
const HEAD_NOTCH = 7.5;
const HEAD_GAP = 2;
/** 추천 그림 색: 고른 수업의 선생님이 첫 색, 같은 선생님 수업은 같은 색 */
export const CARD_COLORS = [
  { fill: "#E1F5EE", stroke: "#0F6E56", text: "#085041", arrow: "#1D9E75" },
  { fill: "#FAECE7", stroke: "#993C1D", text: "#712B13", arrow: "#D85A30" },
  { fill: "#EEEDFE", stroke: "#534AB7", text: "#3C3489", arrow: "#7F77DD" },
  { fill: "#FBEAF0", stroke: "#993556", text: "#72243E", arrow: "#D4537E" },
  { fill: "#FAEEDA", stroke: "#854F0B", text: "#633806", arrow: "#BA7517" },
];

/**
 * 추천 한 가지를 그림으로: 줄은 반, 칸은 관련된 시간만.
 * 칸마다 수업 하나, 화살표는 그 수업이 옮겨 갈 칸을 가리킨다(나중 시간은 위로, 앞 시간은 아래로 돌아간다).
 */
export default function ChainDiagram(props: {
  plan: ChainPlan;
  sourceKeys: Set<string>;
  teacher: (id: number | null) => string;
  className: (ids: number[]) => string;
  subj: (o: Occurrence) => string;
  /** true 면 바뀐 뒤 모습(바뀔 때 움직이며 보여 준다) */
  after?: boolean;
  /** 값이 바뀌면 처음부터 다시 움직인다 */
  token?: number;
  /** 좁은 자리(신청 카드)용: 칸을 조금 좁게 */
  compact?: boolean;
}) {
  const { rows, cols } = chainRows(props.plan, props.sourceKeys);
  const LABEL_W = 56;
  const COL_W = props.compact ? 116 : 136;
  const HEAD_H = 40;
  const CW = props.compact ? 102 : 118;
  const CH = 60;
  const PAD = 40; // 카드 위·아래 화살표 자리
  const ROW_H = CH + PAD * 2;
  const colIx = new Map(cols.map((c, i) => [`${c.date}#${c.period}`, i]));
  const ix = (s: { date: string; period: number }) => colIx.get(`${s.date}#${s.period}`) ?? 0;
  const cx = (s: { date: string; period: number }) => LABEL_W + ix(s) * COL_W + COL_W / 2;
  const width = LABEL_W + cols.length * COL_W;
  const height = HEAD_H + rows.length * ROW_H;
  const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  // 선생님별 색(고른 수업 선생님 먼저)
  const teacherColor = new Map<number | null, number>();
  for (const r of rows) for (const c of r.cards) for (const o of c.occs) if (!teacherColor.has(o.teacherId)) teacherColor.set(o.teacherId, teacherColor.size % CARD_COLORS.length);
  const colorOf = (o: Occurrence) => CARD_COLORS[teacherColor.get(o.teacherId) ?? 0];

  // 움직임: t 는 0(처음) ~ N(모두 옮김). 카드 n 번은 t 가 n-1 → n 일 때 움직인다
  const N = rows.reduce((a, r) => a + r.cards.length, 0);
  const STEP_MS = 700;
  const [t, setT] = useState(props.after ? N : 0);
  useEffect(() => {
    if (!props.after) {
      setT(0);
      return;
    }
    // 직접 눌러야 움직이므로 '움직임 줄이기' 설정이어도 보여 준다
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const v = Math.min(N, (now - start) / STEP_MS);
      setT(v);
      if (v < N) raf = requestAnimationFrame(step);
    };
    setT(0);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [props.after, props.token, N]);
  const done = t >= N && !!props.after;
  const ease = (e: number) => (e < 0.5 ? 2 * e * e : 1 - (-2 * e + 2) ** 2 / 2);
  const progress = (n: number) => ease(Math.max(0, Math.min(1, t - (n - 1))));
  /** 화살표와 같은 모양의 곡선(카드 가운데 기준) 위 한 점 */
  const along = (c: ChainCard, mid: number, e: number) => {
    const x1 = cx(c.from);
    const x2 = cx(c.to);
    const right = x2 > x1;
    const span = Math.abs(ix(c.to) - ix(c.from));
    const k = Math.min(52, 26 + 8 * (span - 1)) * 1.4;
    const cy = right ? mid - k : mid + k;
    const p1 = { x: x1 + (x2 - x1) * 0.15, y: cy };
    const p2 = { x: x2 - (x2 - x1) * 0.15, y: cy };
    const u = 1 - e;
    return {
      x: u * u * u * x1 + 3 * u * u * e * p1.x + 3 * u * e * e * p2.x + e * e * e * x2,
      y: u * u * u * mid + 3 * u * u * e * p1.y + 3 * u * e * e * p2.y + e * e * e * mid,
    };
  };

  return (
    <div className="mt-1.5 overflow-x-auto">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={done ? "수업이 바뀐 뒤 모습" : "수업이 옮겨 가는 그림"} className="block text-ink">
        {/* 머리: 시간 */}
        {cols.map((c, i) => {
          const x = LABEL_W + i * COL_W;
          return (
            <g key={i}>
              <line x1={x} y1={0} x2={x} y2={height} stroke="#e5e5e0" />
              <text x={x + COL_W / 2} y={15} textAnchor="middle" fontSize="11" fill="#6b6b66">
                {formatDateShort(c.date)}
              </text>
              <text x={x + COL_W / 2} y={31} textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor">
                {c.period}교시
              </text>
            </g>
          );
        })}
        {done && (
          <g>
            <rect x={4} y={9} width={LABEL_W - 8} height={22} rx={4} fill="#1a1a1a" />
            <text x={LABEL_W / 2} y={24} textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">
              바뀐 뒤
            </text>
          </g>
        )}
        <line x1={0} y1={HEAD_H} x2={width} y2={HEAD_H} stroke="#1a1a1a" />
        {rows.map((r, ri) => {
          const y0 = HEAD_H + ri * ROW_H;
          const top = y0 + PAD;
          const bottom = top + CH;
          const mid = top + CH / 2;
          const S = (s: { date: string; period: number }) => `${s.date}#${s.period}`;
          const tos = new Set(r.cards.map((c) => S(c.to)));
          // 비게 되는 자리: 처음엔 옮겨 갈 빈 시간, 다 옮긴 뒤엔 떠나고 아무도 안 온 자리
          const vacated = r.cards.filter((c) => !tos.has(S(c.from))).map((c) => c.from);
          const blanks = done ? vacated : r.empties;
          // 움직이는 카드를 맨 위에 그린다
          const order = [...r.cards].sort((a, b) => {
            const pa = progress(a.n);
            const pb = progress(b.n);
            const mv = (p: number) => (p > 0 && p < 1 ? 1 : 0);
            return mv(pa) - mv(pb);
          });
          return (
            <g key={ri}>
              {ri > 0 && <line x1={0} y1={y0} x2={width} y2={y0} stroke="#e5e5e0" />}
              <text x={LABEL_W / 2} y={mid + 5} textAnchor="middle" fontSize="14" fontWeight="700" fill="currentColor">
                {props.className(r.classIds)}
              </text>
              {blanks.map((e, i) => (
                <g key={`e${i}`}>
                  <rect x={cx(e) - CW / 2} y={top} width={CW} height={CH} rx={6} fill="none" stroke="#888780" strokeWidth={1.5} strokeDasharray="5 4" />
                  <text x={cx(e)} y={mid + 4} textAnchor="middle" fontSize="12" fill="#6b6b66">
                    빈 시간
                  </text>
                </g>
              ))}
              {/* 화살표: 나중 시간은 카드 위로, 앞 시간은 카드 아래로 */}
              <g>
                {r.cards.map((c) => {
                  const col = colorOf(c.occs[0]);
                  const x1 = cx(c.from);
                  const x2 = cx(c.to);
                  const right = x2 > x1;
                  const span = Math.abs(ix(c.to) - ix(c.from));
                  const k = Math.min(52, 26 + 8 * (span - 1));
                  const sx = x1 + (right ? 1 : -1) * CW * 0.22;
                  const ex = x2 - (right ? 1 : -1) * CW * 0.22;
                  const y = right ? top : bottom;
                  const cy = right ? y - k : y + k;
                  const s = right ? 1 : -1;
                  // 화살촉: 곡선 끝 방향에서 이동 칸 수만큼 더 돌린다(1칸 13°, 2칸 22°, 3칸 이상 30°).
                  // 왼→오른쪽은 시계 반대 방향, 오른→왼쪽도 같은 식(각도에서 빼기)으로 바깥쪽으로 눕힌다.
                  const base = (Math.atan2(y - cy, s * 16) * 180) / Math.PI;
                  const turn = span <= 1 ? 13 : span === 2 ? 22 : 30;
                  const ang = base - turn;
                  const dx = Math.cos((ang * Math.PI) / 180);
                  const dy = Math.sin((ang * Math.PI) / 180);
                  // 촉 끝은 칸 테두리 앞에서 멈추고, 선은 촉 뒤쪽 파인 곳에서 끝난다.
                  // 곡선 마지막 부분을 촉 방향에 맞춰 휘게 해 선과 촉이 꺾이지 않고 이어지게 한다.
                  const tipX = ex;
                  const tipY = y + (right ? -HEAD_GAP : HEAD_GAP);
                  const bx = tipX - HEAD_NOTCH * dx;
                  const by = tipY - HEAD_NOTCH * dy;
                  const pull = k * 0.9;
                  const hidden = props.after && progress(c.n) >= 1;
                  return (
                    <g key={`a${c.n}`} opacity={hidden ? 0 : 1}>
                      <path
                        d={`M${r2(sx)},${r2(y)} C${r2(sx + s * 16)},${r2(cy)} ${r2(bx - pull * dx)},${r2(by - pull * dy)} ${r2(bx)},${r2(by)}`}
                        fill="none"
                        stroke={col.arrow}
                        strokeWidth={2.2}
                        strokeLinecap="round"
                      />
                      <path
                        d={`M0,0 L${-HEAD_LEN},${-HEAD_LEN / 2} L${-HEAD_NOTCH},0 L${-HEAD_LEN},${HEAD_LEN / 2} Z`}
                        fill={col.arrow}
                        transform={`translate(${r2(tipX)},${r2(tipY)}) rotate(${r2(ang)})`}
                      />
                    </g>
                  );
                })}
              </g>
              {/* 수업 칸: 처음엔 지금 자리, 움직이면 화살표 길을 따라 옮겨 갈 자리로 */}
              {order.map((c) => {
                const col = colorOf(c.occs[0]);
                const e = progress(c.n);
                const moving = e > 0 && e < 1;
                const at = along(c, mid, e);
                const x = at.x - CW / 2;
                const y = at.y - CH / 2;
                const o = c.occs[0];
                return (
                  <g key={`c${c.n}`}>
                    {moving && <rect x={x + 3} y={y + 4} width={CW} height={CH} rx={6} fill="#000" opacity={0.12} />}
                    <rect x={x} y={y} width={CW} height={CH} rx={6} fill={col.fill} stroke={col.stroke} strokeWidth={c.source || moving ? 2.5 : 1} />
                    <text x={x + 9} y={y + 17} fontSize="11" fill={col.stroke}>
                      {CIRCLED[c.n - 1]} {props.className(o.classIds)}
                      {c.source ? " · 고른 수업" : ""}
                    </text>
                    <text x={x + 9} y={y + 36} fontSize="14" fontWeight="700" fill={col.text}>
                      {cut(props.subj(o), props.compact ? 7 : 8)}
                    </text>
                    <text x={x + 9} y={y + 52} fontSize="11" fill={col.stroke}>
                      {cut(c.occs.map((x) => props.teacher(x.teacherId)).join("·"), 12)}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
