"use client";

import { useActionState } from "react";
import { safeStateAction } from "@/lib/actionError";
import SubmitButton from "@/components/SubmitButton";
import { createAccounts, type BulkState } from "../actions";

/** 계정 없는 선생님 모두에게 아이디·임시 비밀번호를 한꺼번에 만든다. 만든 목록은 이 화면에서 한 번만 보인다 */
export default function BulkAccounts({ missing }: { missing: number }) {
  const [state, action] = useActionState<BulkState, FormData>(safeStateAction(createAccounts), {});
  if (!missing && !state.made) return null;
  return (
    <section className="card space-y-3">
      <div className="h2">계정 한꺼번에 만들기</div>
      {!state.made && (
        <form action={action} className="flex flex-wrap items-center gap-3 text-sm">
          <p className="min-w-0 flex-1 basis-72">
            로그인 계정이 없는 재직 선생님 <b>{missing}명</b>에게 선생님 이름으로 된 아이디(같은 이름이 있으면 뒤에 2, 3 …)와 임시 비밀번호를 만들어 줍니다. 선생님은 처음 로그인할 때 본인 비밀번호로 바꿉니다.
          </p>
          <SubmitButton confirm={`계정 ${missing}개를 만들까요? 임시 비밀번호 목록은 다음 화면에서 한 번만 보입니다.`}>계정 {missing}개 만들기</SubmitButton>
        </form>
      )}
      {state.error && (
        <p role="alert" className="text-sm font-semibold text-[#b42318]">
          {state.error}
        </p>
      )}
      {state.made && (
        <div className="space-y-2 text-sm">
          <p className="font-semibold">
            계정 {state.made.length}개를 만들었습니다. 이 목록은 지금만 보입니다. 인쇄하거나 복사해서 선생님께 나눠 주세요.
          </p>
          <div className="flex gap-2 print:hidden">
            <button type="button" className="btn" onClick={() => window.print()}>
              인쇄하기
            </button>
            <button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(state.made!.map((r) => `${r.name}\t${r.loginId}\t${r.password}`).join("\n"))}>
              복사하기
            </button>
          </div>
          <table className="table w-auto">
            <thead>
              <tr>
                <th>이름</th>
                <th>아이디</th>
                <th>임시 비밀번호</th>
              </tr>
            </thead>
            <tbody>
              {state.made.map((r) => (
                <tr key={r.loginId}>
                  <td>{r.name}</td>
                  <td className="mono">{r.loginId}</td>
                  <td className="mono">{r.password}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
