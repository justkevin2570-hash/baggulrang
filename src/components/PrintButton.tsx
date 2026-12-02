"use client";

/** 지금 화면을 인쇄(또는 PDF로 저장)한다. 인쇄물에는 버튼이 나오지 않는다 */
export default function PrintButton({ className = "btn", label = "인쇄" }: { className?: string; label?: string }) {
  return (
    <button type="button" className={`${className} print:hidden`} onClick={() => window.print()}>
      {label}
    </button>
  );
}
