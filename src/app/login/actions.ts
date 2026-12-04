"use server";

import { redirect } from "next/navigation";
import { login, safeBack } from "@/lib/server/auth";
import { guardDb } from "@/lib/server/dbGuard";

export type LoginState = { error?: string; loginId?: string; shared?: boolean };

const MESSAGE: Record<string, string> = {
  locked: "여러 번 틀려서 잠시 잠겼습니다. 10분 뒤에 다시 해 주세요.",
  inactive: "재직 해제된 계정입니다. 관리자에게 문의하세요.",
  bad: "아이디 또는 비밀번호가 올바르지 않습니다.",
};

async function loginActionImpl(_prev: LoginState, f: FormData): Promise<LoginState> {
  const loginId = String(f.get("loginId") ?? "").trim();
  const shared = f.get("shared") === "1";
  const res = await login(loginId, String(f.get("password") ?? ""), shared);
  // 틀려도 적은 아이디는 그대로 둔다
  if (res !== "ok") return { error: MESSAGE[res], loginId, shared };
  redirect(safeBack(f.get("next"), "/"));
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const loginAction = guardDb(loginActionImpl);
