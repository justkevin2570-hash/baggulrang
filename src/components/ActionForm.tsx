"use client";

import { createContext, useContext, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FormResult } from "@/lib/formResult";
import { useToast } from "./Toast";
import { actionErrorMessage } from "@/lib/actionError";

/** 이 양식이 저장 중인지(SubmitButton 이 '처리 중…'으로 바뀌는 데 쓴다) */
export const FormPending = createContext(false);
export const useFormPending = () => useContext(FormPending);

/**
 * 저장해도 화면을 옮기지 않는 양식. 서버 액션이 FormResult 를 돌려주면
 * 결과를 아래쪽 알림으로 보여 주고, 바뀐 자료는 그 자리에서 새로 그린다(스크롤 그대로).
 * - 안 되면 적던 값은 그대로 둔다
 * - reset: 잘 됐을 때 칸을 비운다(새로 추가하는 양식)
 * - blocked: 양식 대신 그 까닭만 보여 준다
 */
export default function ActionForm({
  action,
  reset,
  blocked,
  children,
  ...rest
}: Omit<React.FormHTMLAttributes<HTMLFormElement>, "action" | "onSubmit"> & {
  action: (f: FormData) => Promise<FormResult | void>;
  reset?: boolean;
  /** 이 까닭이 있으면 양식 대신 그 글만 보여 준다(예: 휴대폰에서는 PC에서만 하는 일) */
  blocked?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  if (blocked) return <p className="text-sm text-muted">{blocked}</p>;
  return (
    <form
      {...rest}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const form = e.currentTarget;
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const fd = new FormData(form, submitter);
        start(async () => {
          let r: FormResult | void;
          try {
            r = await action(fd);
          } catch (e) {
            // 오류 화면으로 바꾸지 않는다: 적던 값은 그대로(10차 점검 AE5)
            return toast(false, actionErrorMessage(e));
          }
          if (!r) return;
          if (r.ok) {
            toast(true, r.message ?? "저장했습니다.");
            if (reset) form.reset();
          } else toast(false, r.error);
          if (r.to) router.replace(r.to, { scroll: false });
        });
      }}
    >
      <FormPending.Provider value={pending}>{children}</FormPending.Provider>
    </form>
  );
}
