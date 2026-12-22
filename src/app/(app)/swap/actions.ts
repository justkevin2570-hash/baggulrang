"use server";

import { redirect } from "next/navigation";
import { flashUrl } from "@/lib/server/flash";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDateShort, isDateStr } from "@/lib/timetable/dates";
import { requireAdmin, requireUser, safeBack } from "@/lib/server/auth";
import { commitChange, removeLessons } from "@/lib/server/changes";
import { checkEventSlot, skipEventSlot } from "@/lib/server/events";
import { ChangeBusyError, withChangeLock } from "@/lib/server/changeLock";
import { createRequest } from "@/lib/server/requests";
import { isPhone } from "@/lib/server/device";
import { PC_ONLY_MESSAGE } from "@/lib/device";
import { guardDb } from "@/lib/server/dbGuard";

const date = z.string().refine(isDateStr);
const OpSchema = z.object({
  lessonId: z.number().int(),
  date,
  targetDate: date.nullish(),
  targetPeriod: z.number().int().min(1).max(12).nullish(),
  teacherId: z.number().int().nullish(),
  /** 과목/교사 수정: 대강하며 가르칠 과목(원래 과목이면 없음) */
  subjectId: z.number().int().nullish(),
  /** 관리자 수업 편집: 그날 특별실(선생님 신청에서는 버린다) */
  roomId: z.number().int().nullish(),
  status: z.enum(["normal", "self_study"]).optional(),
});
const Input = z.object({ ops: z.array(OpSchema).min(1).max(40), kind: z.enum(["move", "swap", "cycle", "substitute", "self_study"]) });

export type SubmitState = { error?: string };

/** 교체 화면: 교사는 교체 신청, 관리자는 바로 확정 */
async function submitBoardImpl(prev: SubmitState, f: FormData): Promise<SubmitState> {
  try {
    return await submitBoardNow(prev, f);
  } catch (e) {
    if (e instanceof ChangeBusyError) return { error: e.message };
    throw e;
  }
}

async function submitBoardNow(_prev: SubmitState, f: FormData): Promise<SubmitState> {
  const user = await requireUser();
  // 수업 교체는 PC에서만
  if (await isPhone()) return { error: PC_ONLY_MESSAGE };
  let parsed;
  try {
    parsed = Input.parse(JSON.parse(String(f.get("draft") ?? "")));
  } catch {
    return { error: "교체 내용이 올바르지 않습니다. 새로고침 후 다시 시도해 주세요." };
  }
  const reason = String(f.get("reason") ?? "").trim().slice(0, 200) || null;
  const back = safeBack(f.get("back"), "/swap");
  // 복무는 꼭 고른다: ''(-)는 아직 안 고름, 'none'은 복무 없이 수업만 바꾸기
  const absenceRaw = String(f.get("absenceType") ?? "");
  if (!absenceRaw) return { error: "복무를 고르세요. 복무와 상관없는 교체면 맨 아래 '없음 · 수업만 바꾸기'를 고르세요." };
  const absenceType = absenceRaw === "none" ? "" : absenceRaw;
  if (user.role === "admin") {
    // 관리자가 바로 넣는 복무(병가 전화를 받고 대강을 넣는 경우 등)
    // 복무 사유는 메모와 따로 받는다(사유는 그 선생님 본인에게도 보인다)
    const absence = absenceType ? { type: absenceType, teacherId: Number(f.get("absenceTeacher")), reason: String(f.get("absenceReason") ?? "").trim().slice(0, 200) || null } : null;
    if (absence && !absence.teacherId) return { error: "복무인 선생님을 고르세요." };
    const res = await commitChange({ ops: parsed.ops, kind: parsed.kind, note: reason, user, title: "수업이 바뀌었습니다", respectPending: true, absence, notify: readNotify(f) });
    if (!res.ok) return { error: res.errors.join("\n") };
    revalidatePath("/", "layout");
    redirect(`${back}${back.includes("?") ? "&" : "?"}done=${encodeURIComponent(readNotify(f) ? "확정했습니다. 시간표에 반영하고 관련 선생님께 알렸습니다." : "확정했습니다. 시간표에 반영했습니다(선생님께 알리지 않음).")}`);
  }
  const res = await createRequest({
    user,
    // 특별실은 관리자만 바꾼다
    ops: parsed.ops.map((op) => ({ ...op, roomId: undefined })),
    kind: parsed.kind,
    absenceType: absenceType || null,
    reason,
  });
  if (!res.ok) return { error: res.errors.join("\n") };
  revalidatePath("/", "layout");
  redirect(flashUrl("/requests", { done: "신청했습니다. 관리자 승인을 기다립니다. 승인되어 시간표에 반영되면 여기에 소식이 옵니다." }));
}

/** '관련 선생님께 알리기' 체크 칸: 칸이 있는 양식(notifyField)에서만 읽고, 없으면 알린다 */
function readNotify(f: FormData): boolean {
  return f.get("notifyField") ? f.get("notify") === "1" : true;
}

const DeleteSchema = z.object({
  date,
  period: z.number().int().min(1).max(12),
  lessons: z.array(z.object({ lessonId: z.number().int(), date })).max(20),
  eventIds: z.array(z.number().int()).max(20),
  note: z.string().max(200).nullable(),
  /** 관련 선생님께 알리기(기본 켬) */
  notify: z.boolean().default(true),
});

/** 관리자 '삭제': 그 날 그 교시의 고른 수업(그 날만 지움)과 행사(그 칸만 뺌) */
async function deleteSlotActionImpl(raw: unknown): Promise<{ ok: true; message: string } | { ok: false; errors: string[] }> {
  const user = await requireAdmin();
  if (await isPhone()) return { ok: false, errors: [PC_ONLY_MESSAGE] };
  const parsed = DeleteSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: ["입력이 올바르지 않습니다."] };
  const { date: d, period, lessons, eventIds, note, notify } = parsed.data;
  if (!lessons.length && !eventIds.length) return { ok: false, errors: ["지울 것을 고르세요."] };
  // 일부만 지워지는 일이 없도록 한 번에 하나씩 처리하고, 지우기 전에 행사를 모두 확인한다(하나라도 안 되면 아무것도 지우지 않음)
  return withChangeLock(async () => {
    const blocked = (await Promise.all(eventIds.map((id) => checkEventSlot(id, d, period)))).filter((x): x is string => !!x);
    if (blocked.length) return { ok: false as const, errors: [...new Set(blocked), "아무것도 지우지 않았습니다. 새로고침 후 다시 시도해 주세요."] };
    const done: string[] = [];
    // 미리 확인했으므로 여기서 실패하는 것은 드문 경우(그 사이 다른 사람이 바꿈·서버 오류)뿐: 어디까지 지워졌는지 분명히 알린다
    const partial = (errors: string[]) => ({ ok: false as const, errors: [...errors, done.length ? `일부만 지워졌습니다(${done.join(", ")}). 새로고침해 남은 것을 확인하세요.` : "아무것도 지우지 않았습니다."] });
    try {
      if (lessons.length) {
        const res = await removeLessons({ user, targets: lessons, note: note?.trim() || null, notify });
        if (!res.ok) return res;
        done.push(`수업 ${lessons.length}개`);
      }
      for (const id of eventIds) {
        const res = await skipEventSlot(user, id, d, period);
        if (!res.ok) return partial([res.error]);
        done.push(`행사 '${res.name}'${res.cancelled ? "(남은 칸이 없어 행사 취소)" : ""}`);
      }
    } catch (e) {
      console.error(e);
      return partial(["지우는 중에 오류가 났습니다."]);
    } finally {
      revalidatePath("/", "layout");
    }
    return { ok: true as const, message: `지웠습니다: ${done.join(", ")}.` };
  }).catch((e) => {
    if (e instanceof ChangeBusyError) return { ok: false as const, errors: [e.message] };
    throw e;
  });
}


const BlockSchema = z.object({
  teacherId: z.number().int(),
  weekday: z.number().int().min(1).max(5),
  period: z.number().int().min(1).max(12),
  label: z.string().trim().max(30).nullable(),
  on: z.boolean(),
  /** 있으면 그 날 하루만, 없으면 매주 */
  date: date.nullish(),
});

/** 관리자: 교체 화면 오른쪽 클릭으로 그 선생님의 그 요일·교시를 교체 불가로 정하거나 푼다(매주, 또는 그 날만) */
async function setBlockActionImpl(raw: unknown): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  await requireAdmin();
  if (await isPhone()) return { ok: false, error: PC_ONLY_MESSAGE };
  const parsed = BlockSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "입력이 올바르지 않습니다." };
  const { teacherId, weekday, period, label, on, date: day } = parsed.data;
  const [t] = await db.select({ name: schema.teachers.name }).from(schema.teachers).where(eq(schema.teachers.id, teacherId));
  if (!t) return { ok: false, error: "선생님을 찾을 수 없습니다." };
  if (day) {
    const where = and(eq(schema.teacherDayBlocks.teacherId, teacherId), eq(schema.teacherDayBlocks.date, day), eq(schema.teacherDayBlocks.period, period));
    const slot = `${formatDateShort(day)} ${period}교시`;
    if (on) {
      await db
        .insert(schema.teacherDayBlocks)
        .values({ teacherId, date: day, period, label: label || null })
        .onConflictDoUpdate({ target: [schema.teacherDayBlocks.teacherId, schema.teacherDayBlocks.date, schema.teacherDayBlocks.period], set: { label: label || null } });
    } else await db.delete(schema.teacherDayBlocks).where(where);
    revalidatePath("/", "layout");
    return { ok: true, message: on ? `${t.name} 선생님 ${slot}를 이 날만 교체 불가 시간${label ? `(${label})` : ""}으로 정했습니다. 바꿀 수는 있지만 경고가 나옵니다.` : `${t.name} 선생님 ${slot} 교체 불가를 풀었습니다.` };
  }
  const where = and(eq(schema.teacherBlocks.teacherId, teacherId), eq(schema.teacherBlocks.weekday, weekday), eq(schema.teacherBlocks.period, period));
  const slot = `매주 ${"월화수목금"[weekday - 1]}요일 ${period}교시`;
  if (on) {
    await db
      .insert(schema.teacherBlocks)
      .values({ teacherId, weekday, period, label: label || null })
      .onConflictDoUpdate({ target: [schema.teacherBlocks.teacherId, schema.teacherBlocks.weekday, schema.teacherBlocks.period], set: { label: label || null } });
  } else await db.delete(schema.teacherBlocks).where(where);
  revalidatePath("/", "layout");
  return { ok: true, message: on ? `${t.name} 선생님 ${slot}를 교체 불가 시간${label ? `(${label})` : ""}으로 정했습니다. 바꿀 수는 있지만 경고가 나옵니다.` : `${t.name} 선생님 ${slot} 교체 불가를 풀었습니다.` };
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const submitBoard = guardDb(submitBoardImpl);
export const deleteSlotAction = guardDb(deleteSlotActionImpl);
export const setBlockAction = guardDb(setBlockActionImpl);
