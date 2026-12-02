"use client";

import { useRouter } from "next/navigation";

/**
 * 날짜로 바로 가기(작은 버튼 모양): 누르면 기기의 날짜 고르기가 뜨고, 고르면 그 날짜 주소로 간다.
 * 휴대폰 시간표처럼 날짜 칸을 따로 둘 자리가 없는 곳에 쓴다.
 * @param href 고른 날짜를 넣어 갈 주소를 만든다
 */
export default function DateJump({ date, hrefBase, className = "" }: { date: string; hrefBase: string; className?: string }) {
  const router = useRouter();
  return (
    <label className={`relative inline-flex min-h-9 shrink-0 items-center rounded-md border whitespace-nowrap border-edge bg-white px-2.5 text-[13px] font-medium ${className}`}>
      날짜 ▾
      {/* 보이지 않는 날짜 칸을 버튼 위에 겹쳐, 누르면 날짜 고르기가 바로 뜨게 한다 */}
      <input type="date" aria-label="날짜로 바로 가기" value={date} onChange={(e) => e.target.value && router.push(`${hrefBase}${e.target.value}`)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </label>
  );
}
