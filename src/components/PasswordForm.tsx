"use client";

import { useActionState, useEffect, useRef } from "react";
import { safeStateAction } from "@/lib/actionError";
import { useRouter } from "next/navigation";
import { changePasswordAction, type PasswordState } from "@/app/(app)/account/actions";
import SubmitButton from "./SubmitButton";

/** 내 비밀번호 바꾸기 칸. forced: 처음 로그인이라 꼭 바꿔야 할 때(바꾸면 화면을 새로 그린다) */
export default function PasswordForm({ forced = false }: { forced?: boolean }) {
  const [state, action] = useActionState<PasswordState, FormData>(safeStateAction(changePasswordAction), {});
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.saved) return;
    form.current?.reset();
    if (forced) router.refresh();
  }, [state, forced, router]);
  return (
    <form ref={form} action={action} className="card space-y-4 p-6">
      {state.error && (
        <div role="alert" className="box-warn p-3 text-sm">
          {state.error}
        </div>
      )}
      {state.saved && !forced && (
        <div role="status" className="box p-3 text-sm font-semibold">
          비밀번호를 바꿨습니다. 다른 PC·휴대폰에서는 새 비밀번호로 다시 로그인하세요. PC 알림 프로그램을 쓰셨다면 연결이 끊겼으니 내 계정에서 다시 내려받아 주세요.
        </div>
      )}
      <div>
        <label className="label" htmlFor="current">
          {forced ? "지금 비밀번호(관리자가 알려 준 것)" : "지금 비밀번호"}
        </label>
        <input id="current" name="current" type="password" className="input w-full" autoComplete="current-password" required />
      </div>
      <div>
        <label className="label" htmlFor="next">
          새 비밀번호 (8자 이상, 아이디와 다르게)
        </label>
        <input id="next" name="next" type="password" className="input w-full" autoComplete="new-password" minLength={8} required />
      </div>
      <div>
        <label className="label" htmlFor="confirm">
          새 비밀번호 한 번 더
        </label>
        <input id="confirm" name="confirm" type="password" className="input w-full" autoComplete="new-password" minLength={8} required />
      </div>
      <SubmitButton className="btn-primary w-full">바꾸기</SubmitButton>
    </form>
  );
}
