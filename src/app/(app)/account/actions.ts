"use server";

import { revalidatePath } from "next/cache";
import { changeOwnPassword, requireUser } from "@/lib/server/auth";
import { revokeNotifyToken } from "@/lib/server/notifyApp";

export type PasswordState = { error?: string; saved?: boolean };

/** 내 비밀번호 바꾸기(모든 사용자) */
export async function changePasswordAction(_prev: PasswordState, f: FormData): Promise<PasswordState> {
  const user = await requireUser({ allowTemporaryPassword: true });
  const next = String(f.get("next") ?? "");
  if (next !== String(f.get("confirm") ?? "")) return { error: "새 비밀번호 두 칸이 서로 다릅니다." };
  const error = await changeOwnPassword(user.id, String(f.get("current") ?? ""), next);
  return error ? { error } : { saved: true };
}

/** PC 알림 프로그램 연결 끊기(그 PC의 프로그램은 '연결 끊김'으로 바뀐다) */
export async function revokeNotifyAction() {
  const user = await requireUser({ allowTemporaryPassword: true });
  await revokeNotifyToken(user.id);
  revalidatePath("/account");
}
