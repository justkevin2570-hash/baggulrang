"use server";

import { done, failed, type FormResult } from "@/lib/formResult";
import { revalidatePath } from "next/cache";
import { requireEventManager } from "@/lib/server/auth";
import { cancelEvent, parseEventInput, previewEvent, saveEvent, type EventPreview } from "@/lib/server/events";
import { quoteEul } from "@/lib/timetable/events";
import { requireAdmin } from "@/lib/server/auth";
import { addDayPlan, removeDayPlan } from "@/lib/server/dayPlans";
import { guardDb } from "@/lib/server/dbGuard";

/** 행사 처리 창: 등록·수정. 성공하면 창을 닫고 화면을 새로 그린다 */
async function saveEventActionImpl(raw: unknown, id: number | null): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const user = await requireEventManager();
  const res = await saveEvent(user, raw, id);
  if (!res.ok) return res;
  revalidatePath("/", "layout");
  const name = String((raw as { name?: string })?.name ?? "").trim();
  const extra =
    (res.expired ? ` 그 시간에 걸린 교체 신청 ${res.expired}건은 무효로 하고 신청하신 선생님께 알렸습니다.` : "") +
    (res.kept ? ` 관리자가 승인한 신청 ${res.kept}건은 그대로 두고 관리자께 알렸습니다.` : "");
  return { ok: true, message: `${id ? `행사 ${quoteEul(name)} 고쳤습니다.` : `행사 ${quoteEul(name)} 등록했습니다.`}${extra}` };
}

/** 행사 처리 창 아래 미리보기(걸리는 수업 수 등) */
async function previewEventActionImpl(raw: unknown): Promise<{ ok: true; preview: EventPreview } | { ok: false; error: string }> {
  const user = await requireEventManager();
  const parsed = parseEventInput(raw);
  if (!parsed.ok) return parsed;
  return { ok: true, preview: await previewEvent(parsed.input, user) };
}

/** 교체 화면 오른쪽 클릭 '행사 취소' */
async function cancelEventActionImpl(id: number): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const user = await requireEventManager();
  const res = await cancelEvent(user, id);
  if (!res.ok) return res;
  revalidatePath("/", "layout");
  return { ok: true, message: `행사 ${quoteEul(res.name)} 취소했습니다. 그 시간 수업은 원래대로 보입니다.` };
}

/** 행사 목록 화면의 취소 버튼 */
async function cancelEventFormImpl(f: FormData): Promise<FormResult> {
  const user = await requireEventManager();
  const res = await cancelEvent(user, Number(f.get("id")));
  revalidatePath("/", "layout");
  // 화면을 옮기지 않고(스크롤 그대로) 아래쪽 알림으로
  return res.ok ? done(`행사 ${quoteEul(res.name)} 취소했습니다.`) : failed(res.error);
}

/** 요일 바꾸기 등록·지우기('관련 선생님께 알리기' 칸이 있으면 그 값을 따른다) */
async function dayPlanFormImpl(f: FormData): Promise<FormResult> {
  const user = await requireAdmin();
  const notify = f.get("notifyField") ? f.get("notify") === "1" : true;
  const date = String(f.get("date") ?? "");
  const res = f.get("remove") === "1" ? await removeDayPlan(user, date, notify) : await addDayPlan(user, date, Number(f.get("weekday")), notify);
  revalidatePath("/", "layout");
  return res.ok ? done(res.message) : failed(res.error);
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const saveEventAction = guardDb(saveEventActionImpl);
export const previewEventAction = guardDb(previewEventActionImpl);
export const cancelEventAction = guardDb(cancelEventActionImpl);
export const cancelEventForm = guardDb(cancelEventFormImpl);
export const dayPlanForm = guardDb(dayPlanFormImpl);
