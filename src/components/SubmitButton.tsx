"use client";

import { useFormStatus } from "react-dom";
import { useFormPending } from "./ActionForm";

export default function SubmitButton({ children, className = "btn-primary", confirm: confirmText, onClick, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { confirm?: string }) {
  // 보통 양식(action=서버 액션)과 ActionForm(화면 이동 없이 저장) 둘 다에서 '처리 중…'을 보여 준다
  const status = useFormStatus();
  const ownPending = useFormPending();
  const pending = status.pending || ownPending;
  return (
    <button
      {...rest}
      type="submit"
      className={className}
      disabled={pending || rest.disabled}
      onClick={(e) => {
        // 넘겨받은 onClick 이 먼저 검사해서 막으면(preventDefault) 확인 창을 띄우지 않는다
        onClick?.(e);
        if (e.defaultPrevented) return;
        if (confirmText && !window.confirm(confirmText)) e.preventDefault();
      }}
    >
      {pending ? "처리 중…" : children}
    </button>
  );
}
