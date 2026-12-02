"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireEventManager, safeBack } from "@/lib/server/auth";
import { cancelEvent, parseEventInput, previewEvent, saveEvent, type EventPreview } from "@/lib/server/events";
import { quoteEul } from "@/lib/timetable/events";
import { requireAdmin } from "@/lib/server/auth";
import { addDayPlan, removeDayPlan } from "@/lib/server/dayPlans";

/** 행사 처리 창: 등록·수정. 성공하면 창을 닫고 화면을 새로 그린다 */
export async function saveEventAction(raw: unknown, id: number | null): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const user = await requireEventManager();
  const res = await saveEvent(user, raw, id);
  if (!res.ok) return res;
  revalidatePath("/", "layout");
  const name = String((raw as { name?: string })?.name ?? "").trim();
  const extra = res.expired ? ` 그 시간에 걸린 교체 신청 ${res.expired}건은 무효로 하고 신청하신 선생님께 알렸습니다.` : "";
  return { ok: true, message: `${id ? `행사 ${quoteEul(name)} 고쳤습니다.` : `행사 ${quoteEul(name)} 등록했습니다.`}${extra}` };
}

/** 행사 처리 창 아래 미리보기(걸리는 수업 수 등) */
export async function previewEventAction(raw: unknown): Promise<{ ok: true; preview: EventPreview } | { ok: false; error: string }> {
  await requireEventManager();
  const parsed = parseEventInput(raw);
  if (!parsed.ok) return parsed;
  return { ok: true, preview: await previewEvent(parsed.input) };
}

/** 교체 화면 오른쪽 클릭 '행사 취소' */
export async function cancelEventAction(id: number): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const user = await requireEventManager();
  const res = await cancelEvent(user, id);
  if (!res.ok) return res;
  revalidatePath("/", "layout");
  return { ok: true, message: `행사 ${quoteEul(res.name)} 취소했습니다. 그 시간 수업은 원래대로 보입니다.` };
}

/** 행사 목록 화면의 취소 버튼 */
export async function cancelEventForm(f: FormData) {
  const user = await requireEventManager();
  const res = await cancelEvent(user, Number(f.get("id")));
  revalidatePath("/", "layout");
  const back = safeBack(f.get("back"), "/events");
  const q = res.ok ? `done=${encodeURIComponent(`행사 ${quoteEul(res.name)} 취소했습니다.`)}` : `error=${encodeURIComponent(res.error)}`;
  redirect(`${back}${back.includes("?") ? "&" : "?"}${q}`);
}

/** 요일 바꾸기 등록·지우기('관련 선생님께 알리기' 칸이 있으면 그 값을 따른다) */
export async function dayPlanForm(f: FormData) {
  const user = await requireAdmin();
  const notify = f.get("notifyField") ? f.get("notify") === "1" : true;
  const date = String(f.get("date") ?? "");
  const res = f.get("remove") === "1" ? await removeDayPlan(user, date, notify) : await addDayPlan(user, date, Number(f.get("weekday")), notify);
  revalidatePath("/", "layout");
  redirect(`/events?${res.ok ? `done=${encodeURIComponent(res.message)}` : `error=${encodeURIComponent(res.error)}`}#dayplans`);
}
