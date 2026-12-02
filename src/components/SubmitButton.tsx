"use client";

import { useFormStatus } from "react-dom";

export default function SubmitButton({ children, className = "btn-primary", confirm: confirmText, onClick, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { confirm?: string }) {
  const { pending } = useFormStatus();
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
