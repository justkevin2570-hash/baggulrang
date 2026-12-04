"use server";

import { done, failed, type FormResult } from "@/lib/formResult";
import { revalidatePath } from "next/cache";
import { requireAdmin, requireUser } from "@/lib/server/auth";
import { cancelBundle } from "@/lib/server/changes";
import { phoneRefusal } from "@/lib/server/device";
import { approveRequest, cancelApproved, publishApproved, rejectRequest, withdrawRequest } from "@/lib/server/requests";
import { guardDb } from "@/lib/server/dbGuard";

/* 처리한 결과는 화면을 옮기지 않고(스크롤 그대로) 아래쪽 알림으로 알려 준다 */
const result = (res: { ok: boolean; errors?: string[] }, message: string): FormResult => (res.ok ? done(message) : failed((res.errors ?? []).join("\n") || "처리하지 못했습니다."));
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim().slice(0, 200) || null;
/* ───────── 교사 ───────── */

async function withdrawImpl(f: FormData): Promise<FormResult> {
  const user = await requireUser();
  const refused = await phoneRefusal("신청 취소");
  if (refused) return refused;
  const res = await withdrawRequest(Number(f.get("id")), user);
  revalidatePath("/", "layout");
  return result(res, res.ok ? `신청을 취소했습니다: ${res.summary}` : "");
}

/* ───────── 관리자 ───────── */

async function approveImpl(f: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  const refused = await phoneRefusal("신청 승인");
  if (refused) return refused;
  const res = await approveRequest(Number(f.get("id")), admin, text(f, "comment"));
  revalidatePath("/", "layout");
  const message = res.ok && res.applied ? "승인하고 시간표에 반영했습니다. 관련 선생님께 소식을 보냈습니다." : `승인했습니다. 아직 시간표에는 반영되지 않았습니다. 아래 "지금 반영하고 알리기"를 누르세요.`;
  return result(res, message);
}

/** 한 양식 안의 '돌려보내기'·'승인' 단추(name="do") */
async function decideImpl(f: FormData): Promise<FormResult> {
  return f.get("do") === "reject" ? reject(f) : approve(f);
}

async function rejectImpl(f: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  const refused = await phoneRefusal("신청 돌려보내기");
  if (refused) return refused;
  const res = await rejectRequest(Number(f.get("id")), admin, text(f, "comment"));
  revalidatePath("/", "layout");
  return result(res, res.ok ? `신청을 돌려보냈습니다: ${res.summary}` : "");
}

async function cancelImpl(f: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  const refused = await phoneRefusal("교체 취소");
  if (refused) return refused;
  const res = await cancelApproved(Number(f.get("id")), admin, text(f, "comment"));
  revalidatePath("/", "layout");
  return result(res, res.ok ? `교체를 취소했습니다: ${res.summary}` : "");
}

/** 교체 사항 알림: 승인된 신청을 시간표에 반영하고 관련 교사에게 알린다. */
async function publishImpl(): Promise<FormResult> {
  const admin = await requireAdmin();
  const refused = await phoneRefusal("시간표 반영");
  if (refused) return refused;
  const { applied, failed: bad } = await publishApproved(admin);
  revalidatePath("/", "layout");
  const ok = applied.length ? `교체 ${applied.length}건을 시간표에 반영하고 관련 선생님께 알렸습니다.` : "";
  if (bad.length) return failed([ok, `반영하지 못한 ${bad.length}건(승인 상태로 남음):`, ...bad.map((x) => `· ${x.summary}\n  ${x.errors.join(" ")}`)].filter(Boolean).join("\n"));
  if (!applied.length) return failed("반영할 승인 건이 없습니다.");
  return done(ok);
}

/** 승인한 신청 하나만 반영 */
async function publishOneImpl(f: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  const refused = await phoneRefusal("시간표 반영");
  if (refused) return refused;
  const { applied, failed: bad } = await publishApproved(admin, Number(f.get("id")));
  revalidatePath("/", "layout");
  if (applied.length) return done("교체 1건을 시간표에 반영하고 관련 선생님께 알렸습니다.");
  return failed(bad.length ? `반영하지 못했습니다(승인 상태로 남음):\n${bad[0].errors.join(" ")}` : "이미 처리되었거나 없는 신청입니다.");
}

/** 바뀐 기록에서 취소: 시간표를 원래대로 되돌린다(연결된 신청·복무 기록도 함께 정리) */
async function cancelChangeImpl(f: FormData): Promise<FormResult> {
  const admin = await requireAdmin();
  const refused = await phoneRefusal("교체 취소");
  if (refused) return refused;
  // '관련 선생님께 알리기' 체크 칸(칸이 없는 양식이면 알린다)
  const notify = f.get("notifyField") ? f.get("notify") === "1" : true;
  const res = await cancelBundle(Number(f.get("id")), admin, notify);
  revalidatePath("/", "layout");
  return result(res, notify ? "교체를 취소하고 시간표를 원래대로 되돌렸습니다." : "교체를 취소하고 시간표를 원래대로 되돌렸습니다(선생님께 알리지 않음).");
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const withdraw = guardDb(withdrawImpl);
export const approve = guardDb(approveImpl);
export const decide = guardDb(decideImpl);
export const reject = guardDb(rejectImpl);
export const cancel = guardDb(cancelImpl);
export const publish = guardDb(publishImpl);
export const publishOne = guardDb(publishOneImpl);
export const cancelChange = guardDb(cancelChangeImpl);
