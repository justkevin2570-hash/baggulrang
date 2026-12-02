"use client";

import { useLinkStatus } from "next/link";
import { useEffect, useState } from "react";

/** 수업 칸을 누른 뒤 교체 화면이 뜰 때까지 '여는 중…'(느린 PC에서 여러 번 누르지 않게) */
export function LinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <span className="absolute inset-0 z-10 flex items-center justify-center bg-white/85 text-xs font-semibold text-ink">여는 중…</span>;
}

/** 누를 수 없는 수업: 누르면 까닭을 잠깐 보여 준다(휴대폰에는 마우스 올리기가 없어서) */
export function ExplainTap({ why, children }: { why: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), 3000);
    return () => clearTimeout(t);
  }, [open]);
  return (
    <div className="relative h-full cursor-help" onClick={() => setOpen(true)}>
      {children}
      {open && (
        <span role="status" className="absolute inset-x-0 bottom-0 z-10 bg-ink px-1.5 py-1 text-center text-xs leading-tight text-white">
          {why}
        </span>
      )}
    </div>
  );
}
