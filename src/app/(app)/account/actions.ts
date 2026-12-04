"use server";

import { revalidatePath } from "next/cache";
import { changeOwnPassword, requireUser } from "@/lib/server/auth";
import { revokeNotifyToken } from "@/lib/server/notifyApp";
import { setPublicName } from "@/lib/server/publicNames";
import { done, failed, type FormResult } from "@/lib/formResult";
import { guardDb } from "@/lib/server/dbGuard";

export type PasswordState = { error?: string; saved?: boolean };

/** 내 비밀번호 바꾸기(모든 사용자) */
async function changePasswordActionImpl(_prev: PasswordState, f: FormData): Promise<PasswordState> {
  const user = await requireUser({ allowTemporaryPassword: true });
  const next = String(f.get("next") ?? "");
  if (next !== String(f.get("confirm") ?? "")) return { error: "새 비밀번호 두 칸이 서로 다릅니다." };
  const error = await changeOwnPassword(user.id, String(f.get("current") ?? ""), next);
  return error ? { error } : { saved: true };
}

/** PC 알림 프로그램 연결 끊기(그 PC의 프로그램은 '연결 끊김'으로 바뀐다) */
async function revokeNotifyActionImpl() {
  const user = await requireUser({ allowTemporaryPassword: true });
  await revokeNotifyToken(user.id);
  revalidatePath("/account");
}

/** 학교 밖 보기에 보이는 내 이름(비우면 교과명으로) */
async function setMyPublicNameImpl(f: FormData): Promise<FormResult> {
  const user = await requireUser();
  if (!user.teacherId) return failed("선생님 계정만 정할 수 있습니다.");
  const err = await setPublicName(user.teacherId, String(f.get("publicName") ?? ""));
  if (err) return failed(err);
  revalidatePath("/account");
  return done(String(f.get("publicName") ?? "").trim() ? "공개 이름을 바꿨습니다." : "공개 이름을 교과명으로 되돌렸습니다.");
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const changePasswordAction = guardDb(changePasswordActionImpl);
export const revokeNotifyAction = guardDb(revokeNotifyActionImpl);
export const setMyPublicName = guardDb(setMyPublicNameImpl);
