"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

type NavLink = { href: string; label: string; badge?: number; exact?: boolean; also?: string[]; clearOnVisit?: boolean };

/**
 * exact: 그 주소일 때만 강조(관리자 '오늘' = /admin), also: 함께 강조할 주소(관리 아래 화면들). '='로 시작하면 그 주소만(아래 주소는 빼고)
 * clearOnVisit: 그 화면을 열면 숫자를 바로 지운다(교사 '신청 내역'은 열면 소식이 읽음이 됨).
 *   위 메뉴(레이아웃)는 화면을 옮겨도 다시 그려지지 않아 숫자가 F5 전까지 남으므로, 여기서 감춘다.
 *   다른 화면으로 옮겨도 서버가 새로 그려 줄 때(sig 바뀜)까지 감춘 채로 둔다. 새 소식이 오면 sig 가 바뀌어 다시 보인다.
 * sig: 지금 위 메뉴를 그릴 때의 소식 상태(LiveNews 와 같은 값)
 */
export default function NavLinks({ links, sig }: { links: NavLink[]; sig: string }) {
  const path = usePathname();
  const isSelf = (l: NavLink) => (l.href === "/" || l.exact ? path === l.href : path.startsWith(l.href));
  // 숫자를 지운 화면을 연 때의 소식 상태
  const [seenSig, setSeenSig] = useState<string | null>(null);
  const visiting = links.some((l) => l.clearOnVisit && isSelf(l));
  if (visiting && seenSig !== sig) setSeenSig(sig);

  return (
    <nav aria-label="주 메뉴" className="order-last -mx-4 flex w-[calc(100%+2rem)] flex-nowrap overflow-x-auto border-t border-head-deep whitespace-nowrap sm:-mx-8 sm:w-[calc(100%+4rem)] sm:px-4 lg:order-none lg:mx-0 lg:w-auto lg:flex-1 lg:border-t-0 lg:px-0">
      {links.map((l) => {
        const self = isSelf(l);
        const active = self || !!l.also?.some((a) => (a.startsWith("=") ? path === a.slice(1) : path.startsWith(a)));
        const hideBadge = l.clearOnVisit && (self || seenSig === sig);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`jua mt-1.5 mb-2.5 flex h-9 shrink-0 items-center gap-2 rounded-md px-4 text-[17px] lg:mx-0.5 lg:mt-2 lg:mb-3 lg:h-10 lg:px-3.5 ${active ? "bg-white text-head shadow-[0_3px_0_#a9c4f0]" : "text-[#e6effc] hover:bg-white/15"}`}
          >
            {l.label}
            {!!l.badge && !hideBadge && <span className="mono min-w-5 rounded-full bg-signal px-1.5 text-center text-xs font-semibold text-ink">{l.badge}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
