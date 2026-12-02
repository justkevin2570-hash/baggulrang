"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin, requireUser } from "@/lib/server/auth";
import { cancelBundle } from "@/lib/server/changes";
import { approveRequest, cancelApproved, publishApproved, rejectRequest, withdrawRequest } from "@/lib/server/requests";

function to(path: string, params: Record<string, string>) {
  const url = new URL(path, "http://x");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return `${url.pathname}${url.search}`;
}

/** 처리한 뒤 돌아갈 곳: 관리 첫 화면(오늘)에서 눌렀으면 그리로, 아니면 신청 화면 */
const back = (f: FormData) => (f.get("back") === "/admin" ? "/admin" : "/requests");
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim().slice(0, 200) || null;
/* ───────── 교사 ───────── */

export async function withdraw(f: FormData) {
  const user = await requireUser();
  const res = await withdrawRequest(Number(f.get("id")), user);
  revalidatePath("/", "layout");
  redirect(to("/requests", res.ok ? { done: `신청을 취소했습니다: ${res.summary}` } : { error: res.errors.join("\n") }));
}

/* ───────── 관리자 ───────── */

export async function approve(f: FormData) {
  const admin = await requireAdmin();
  const res = await approveRequest(Number(f.get("id")), admin, text(f, "comment"));
  revalidatePath("/", "layout");
  const done = res.ok && res.applied ? "승인하고 시간표에 반영했습니다. 관련 선생님께 소식을 보냈습니다." : `승인했습니다. 아직 시간표에는 반영되지 않았습니다. 아래 "지금 반영하고 알리기"를 누르세요.`;
  redirect(to(back(f), res.ok ? { done } : { error: res.errors.join("\n") }));
}

export async function reject(f: FormData) {
  const admin = await requireAdmin();
  const res = await rejectRequest(Number(f.get("id")), admin, text(f, "comment"));
  revalidatePath("/", "layout");
  redirect(to(back(f), res.ok ? { done: `신청을 돌려보냈습니다: ${res.summary}` } : { error: res.errors.join("\n") }));
}

export async function cancel(f: FormData) {
  const admin = await requireAdmin();
  const res = await cancelApproved(Number(f.get("id")), admin, text(f, "comment"));
  revalidatePath("/", "layout");
  redirect(to("/requests", res.ok ? { done: `교체를 취소했습니다: ${res.summary}` } : { error: res.errors.join("\n") }));
}

/** 교체 사항 알림: 승인된 신청을 시간표에 반영하고 관련 교사에게 알린다. */
export async function publish(f?: FormData) {
  const admin = await requireAdmin();
  const { applied, failed } = await publishApproved(admin);
  revalidatePath("/", "layout");
  const params: Record<string, string> = {};
  if (applied.length) params.done = `교체 ${applied.length}건을 시간표에 반영하고 관련 선생님께 알렸습니다.`;
  if (failed.length) params.error = [`반영하지 못한 ${failed.length}건(승인 상태로 남음):`, ...failed.map((x) => `· ${x.summary}\n  ${x.errors.join(" ")}`)].join("\n");
  if (!applied.length && !failed.length) params.error = "반영할 승인 건이 없습니다.";
  redirect(to(f ? back(f) : "/requests", params));
}

/** 승인한 신청 하나만 반영 */
export async function publishOne(f: FormData) {
  const admin = await requireAdmin();
  const { applied, failed } = await publishApproved(admin, Number(f.get("id")));
  revalidatePath("/", "layout");
  redirect(
    to(
      "/requests",
      applied.length
        ? { done: "교체 1건을 시간표에 반영하고 관련 선생님께 알렸습니다." }
        : { error: failed.length ? `반영하지 못했습니다(승인 상태로 남음):\n${failed[0].errors.join(" ")}` : "이미 처리되었거나 없는 신청입니다." },
    ),
  );
}

/** 바뀐 기록에서 취소: 시간표를 원래대로 되돌린다(연결된 신청·복무 기록도 함께 정리) */
export async function cancelChange(f: FormData) {
  const admin = await requireAdmin();
  // '관련 선생님께 알리기' 체크 칸(칸이 없는 양식이면 알린다)
  const notify = f.get("notifyField") ? f.get("notify") === "1" : true;
  const res = await cancelBundle(Number(f.get("id")), admin, notify);
  revalidatePath("/", "layout");
  redirect(to("/records", res.ok ? { done: notify ? "교체를 취소하고 시간표를 원래대로 되돌렸습니다." : "교체를 취소하고 시간표를 원래대로 되돌렸습니다(선생님께 알리지 않음)." } : { error: (res.errors ?? []).join("\n") }));
}
