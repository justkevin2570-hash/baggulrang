"use client";

import { useActionState } from "react";
import { safeStateAction } from "@/lib/actionError";
import SubmitButton from "@/components/SubmitButton";
import { loginAction, type LoginState } from "./actions";

export default function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState<LoginState, FormData>(safeStateAction(loginAction), {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div>
        <label className="label" htmlFor="loginId">아이디</label>
        {/* 휴대폰 자판이 첫 글자를 대문자로 바꾸거나 고쳐 쓰지 않게 */}
        <input id="loginId" name="loginId" className="input w-full" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} defaultValue={state.loginId ?? ""} maxLength={50} required autoFocus={!state.loginId} />
      </div>
      <div>
        <label className="label" htmlFor="password">비밀번호</label>
        <input id="password" name="password" type="password" className="input w-full" autoComplete="current-password" maxLength={200} required autoFocus={!!state.loginId} />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="shared" value="1" defaultChecked={state.shared} className="mt-1" />
        <span>
          여럿이 함께 쓰는 PC입니다
          <span className="block text-xs text-muted">브라우저를 닫으면 로그아웃됩니다. 체크하지 않으면 이 기기에서 30일 동안 로그인이 유지됩니다.</span>
        </span>
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <p className="text-xs text-muted">아이디는 대소문자를 가리지 않습니다. 비밀번호를 잊었으면 관리자에게 다시 정해 달라고 하세요.</p>
      <SubmitButton className="btn-primary w-full">로그인</SubmitButton>
    </form>
  );
}
