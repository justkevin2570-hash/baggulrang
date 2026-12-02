"use client";

import { useEffect } from "react";

/** 인쇄 버튼(auto 면 열리자마자 인쇄 창도 띄운다). 인쇄물에는 나오지 않음 */
export default function PrintButton({ auto }: { auto?: boolean }) {
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [auto]);
  return (
    <button type="button" className="btn-primary print:hidden" onClick={() => window.print()}>
      인쇄하기
    </button>
  );
}
