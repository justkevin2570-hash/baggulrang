import Link from "next/link";
import { ExplainTap, LinkPending } from "./ChipExtras";

export type ChipTone = "normal" | "vacant" | "swap" | "substitute" | "self_study" | "cancel" | "ghost";

/** 색만이 아니라 모양(채움·테두리·빗금·취소선)으로도 구분되게 */
export const TONE_CLASS: Record<ChipTone, string> = {
  normal: "bg-white text-ink",
  // 대강이 필요한 수업(복무인 선생님 수업): 글자 없이 분홍 칸으로
  vacant: "bg-pink-300 text-ink",
  swap: "rounded-md bg-white text-ink shadow-[inset_0_0_0_2px_var(--color-ink)]",
  substitute: "bg-ink text-white",
  self_study: "bg-quiet text-ink",
  cancel: "bg-white text-[#6b6b64] line-through",
  // 흔적(옮겨 간·대강 넘긴 자리): 연한 회색 + 점선 테두리, 과목은 취소선
  ghost: "rounded-md bg-[#F4F4F1] text-[#8a8a84] outline outline-[1.5px] outline-dashed -outline-offset-2 outline-[#9A9A93]",
};

export const TAGS: Partial<Record<ChipTone, string>> = {
  swap: "교체",
  substitute: "대강",
  self_study: "자습",
  cancel: "결강",
};

/** 세트 글자별 표시 색 [바탕(연한 파스텔), 테두리·글자(같은 계열 진한 색)]. 비슷한 계열은 알파벳에서 떨어뜨림. L 이후는 색 없음 */
export const SET_COLORS: Record<string, [string, string]> = {
  A: ["#DBEAFE", "#1E40AF"], // 파랑
  B: ["#DCFCE7", "#166534"], // 초록
  C: ["#FEF3C7", "#92400E"], // 노랑
  D: ["#FCE7F3", "#9D174D"], // 분홍
  E: ["#EDE9FE", "#5B21B6"], // 보라
  F: ["#CCFBF1", "#115E59"], // 청록
  G: ["#FFEDD5", "#9A3412"], // 주황
  H: ["#E0F2FE", "#075985"], // 하늘
  I: ["#ECFCCB", "#3F6212"], // 연두
  J: ["#FFE4E6", "#9F1239"], // 장미
  K: ["#E0E7FF", "#3730A3"], // 남색
};

export default function LessonChip({ tone, title, sub, extra, href, why, tag, badge, badgeSquare, showExtra }: { tone: ChipTone; title: string; sub?: string; extra?: string; href?: string; /** 누를 수 없는 까닭(누르면 잠깐 보여 준다) */ why?: string; tag?: string; badge?: string; badgeSquare?: boolean; /** 덧붙임을 좁은 화면(하루 보기)에서는 칸에 적는다 */ showExtra?: boolean }) {
  // 자습은 과목 자리에 이미 '자습'이라 적히므로 꼬리표를 겹쳐 붙이지 않는다
  const label = tag ?? (tone === "self_study" && (title === "자습" || sub === "자습") ? undefined : TAGS[tone]);
  // 원래 시간 등 덧붙임은 넓은 표에서는 칸에 적지 않고 마우스를 올리면 보이게(칸을 작게). 휴대폰 하루 보기에서는 적는다
  const body = (
    <div
      title={[title, sub, extra].filter(Boolean).join(" · ")}
      className={`relative flex h-full flex-col items-center justify-center gap-0 px-2 py-1 text-center text-sm leading-tight ${TONE_CLASS[tone]} ${href ? "hover:outline hover:outline-2 hover:-outline-offset-2 hover:outline-ink" : ""}`}
    >
      <div className="relative flex w-full items-center justify-center gap-1.5">
        {/* 세트수업은 칸 왼쪽, 첫 줄(과목) 높이에 동그라미 글자(Ⓐ), 코티칭은 네모 안 "코". 떠 있게 그려 글자 정렬에는 영향 없음 */}
        {badge && (
          <span
            aria-label={badgeSquare ? "코티칭" : `${badge}세트`}
            className={`absolute top-1/2 -left-1 flex h-[18px] w-[18px] -translate-y-1/2 items-center justify-center border-[1.5px] border-current text-[11px] leading-none font-bold ${badgeSquare ? "rounded-[3px]" : "rounded-full"}`}
            style={!badgeSquare && SET_COLORS[badge] ? { background: SET_COLORS[badge][0], borderColor: SET_COLORS[badge][1], color: SET_COLORS[badge][1] } : undefined}
          >
            {badge}
          </span>
        )}
        <span className={`truncate font-semibold ${tone === "ghost" ? "line-through" : ""}`}>{title}</span>
        {label && <span className="shrink-0 text-xs font-bold no-underline">{label}</span>}
      </div>
      {sub && <div className="max-w-full truncate text-xs opacity-80">{sub}</div>}
      {showExtra && extra && <div className="max-w-full text-[11px] opacity-70 sm:hidden">{extra}</div>}
      {/* 누르면 교체 화면으로 가는 수업: 오른쪽에 작은 화살표 */}
      {href && (
        <span aria-hidden className="absolute top-1/2 right-1 -translate-y-1/2 text-sm leading-none opacity-70 print:hidden">
          ›
        </span>
      )}
    </div>
  );
  if (href)
    return (
      <Link href={href} className="relative block h-full" aria-label={`${title} 바꾸기`}>
        {body}
        <LinkPending />
      </Link>
    );
  return why ? <ExplainTap why={why}>{body}</ExplainTap> : body;
}

/** 수업이 없는 교체 불가(겸임 등) 칸 가운데에 적는 사유: 빗금 위 흰 둥근 바탕. 사유가 없으면 '교체 불가' */
export function BlockTag({ label }: { label?: string | null }) {
  const text = label?.trim() || "교체 불가";
  return (
    <span title={`교체 불가 시간${label ? `(${label})` : ""}`} className="inline-block max-w-[calc(100%-4px)] truncate rounded-full border border-line bg-white px-1.5 py-0.5 align-middle text-[13px] leading-tight font-semibold text-[#6b6b66]">
      {text}
    </span>
  );
}

const LEGEND: { tone: ChipTone; label: string; desc: string }[] = [
  // 대강이 필요한 수업은 글자 없이 색으로만 알린다
  { tone: "vacant", label: "", desc: "처리 필요" },
  { tone: "swap", label: "교체", desc: "다른 시간에서 옮겨 온 수업" },
  { tone: "ghost", label: "흔적", desc: "수업이 옮겨 가거나 대강·자습으로 넘어간 원래 자리" },
  { tone: "substitute", label: "대강", desc: "다른 선생님이 대신 들어감" },
  { tone: "self_study", label: "자습", desc: "수업 대신 자습" },
  { tone: "cancel", label: "결강", desc: "수업 없음" },
];

/** 범례: 지금 화면에 실제로 나온 표시만 보여 준다. 없으면 아무것도 그리지 않는다. */
export function Legend({ tones }: { tones: Iterable<ChipTone> }) {
  const on = new Set(tones);
  const list = LEGEND.filter((x) => on.has(x.tone));
  if (!list.length) return null;
  return (
    <div aria-label="범례" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted">
      {list.map((x) => (
        <span key={x.tone} className="flex items-center gap-2">
          <span aria-hidden={!x.label || undefined} className={`tag tag-${x.tone} ${x.label ? "" : "inline-block h-4 w-7"}`}>{x.label}</span>
          {x.desc}
        </span>
      ))}
    </div>
  );
}
