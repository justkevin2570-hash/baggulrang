import "server-only";
import { and, asc, eq, gte, inArray, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDateShort, isDateStr, todayKST, weekdayName, weekdayOf } from "@/lib/timetable/dates";
import { withChangeLock } from "./changeLock";
import { getMaster } from "./data";
import { notifyUsers, usersOfTeachers } from "./notify";
import type { SessionUser } from "./auth";
import { josa } from "@/lib/josa";

/* 요일 바꾸기: 그날은 다른 요일 시간표로 운영(학교 전체) */

type Res = { ok: true; message: string } | { ok: false; error: string };

/** 앞으로의(오늘 포함) 요일 바꾸기 목록. all 이면 지난 것도 */
export async function listDayPlans(all = false) {
  const q = db.select({ date: schema.dayPlans.date, weekday: schema.dayPlans.weekday, createdAt: schema.dayPlans.createdAt }).from(schema.dayPlans);
  return (all ? q : q.where(gte(schema.dayPlans.date, todayKST()))).orderBy(asc(schema.dayPlans.date));
}

/**
 * 그날 걸린 교체·신청: 원래 요일 수업에 걸린 것이라 요일을 바꾸면 엇갈린다.
 * 확정된 변경(지금 살아 있는 것)과 진행 중 신청(승인 대기·승인됨) 가운데 그날 수업이나 그날로 옮기는 것.
 */
async function tiesOn(date: string): Promise<{ changes: number; requests: number }> {
  const ov = await db
    .select({ bundleId: schema.lessonOverrides.bundleId })
    .from(schema.lessonOverrides)
    .where(and(eq(schema.lessonOverrides.active, true), or(eq(schema.lessonOverrides.date, date), eq(schema.lessonOverrides.targetDate, date))));
  const open = await db.select({ ops: schema.changeRequests.ops }).from(schema.changeRequests).where(inArray(schema.changeRequests.status, ["pending", "approved"]));
  return {
    changes: new Set(ov.map((x) => x.bundleId)).size,
    requests: open.filter((r) => r.ops.some((op) => op.date === date || op.targetDate === date)).length,
  };
}

const tieMessage = (date: string, t: { changes: number; requests: number }, doing: string) =>
  `${formatDateShort(date)}에 ${[t.changes ? `확정된 교체 ${t.changes}건` : "", t.requests ? `진행 중 신청 ${t.requests}건` : ""].filter(Boolean).join(", ")}이 걸려 있어 ${doing} 수 없습니다. 신청·기록 메뉴에서 먼저 취소하거나 처리한 뒤 다시 시도해 주세요.`;

/** 모든 재직 선생님께 소식 */
async function tellEveryone(title: string, body: string, date: string) {
  const m = await getMaster();
  await notifyUsers(await usersOfTeachers(m.teachers.filter((t) => t.active).map((t) => t.id)), { title, body, url: `/timetable?date=${date}` });
}

/** 바뀐 기록에 한 줄(수업 단위 변경이 없어 결재용 표에는 들어가지 않는다) */
async function record(user: SessionUser, summary: string, notified: boolean) {
  await db.insert(schema.changeBundles).values({ kind: "dayplan", summary, createdBy: user.id, notified });
}

export function addDayPlan(user: SessionUser, date: string, weekday: number, notify = true): Promise<Res> {
  return withChangeLock(async () => {
    if (user.role !== "admin") return { ok: false, error: "요일 바꾸기는 관리자만 할 수 있습니다." };
    if (!isDateStr(date)) return { ok: false, error: "날짜를 고르세요." };
    const real = weekdayOf(date);
    if (real > 5) return { ok: false, error: "토·일요일은 바꿀 수 없습니다." };
    if (!(weekday >= 1 && weekday <= 5)) return { ok: false, error: "어느 요일 시간표로 할지 고르세요." };
    if (weekday === real) return { ok: false, error: `${josa(formatDateShort(date), "은/는")} 원래 ${weekdayName(real)}요일입니다. 다른 요일을 고르세요.` };
    if (date < todayKST()) return { ok: false, error: "지난 날짜는 바꿀 수 없습니다." };
    const [had] = await db.select().from(schema.dayPlans).where(eq(schema.dayPlans.date, date));
    if (had) return { ok: false, error: `${josa(formatDateShort(date), "은/는")} 이미 ${weekdayName(had.weekday)}요일 시간표로 되어 있습니다. 먼저 지우고 다시 넣으세요.` };
    const ties = await tiesOn(date);
    if (ties.changes || ties.requests) return { ok: false, error: tieMessage(date, ties, "요일을 바꿀") };
    await db.insert(schema.dayPlans).values({ date, weekday, createdBy: user.id });
    const summary = `${formatDateShort(date)}은 ${weekdayName(weekday)}요일 시간표로 운영(요일 바꾸기)`;
    await record(user, summary, notify);
    if (notify) await tellEveryone("요일 바꾸기", `${summary}합니다. 시간표를 확인해 주세요.`, date);
    return { ok: true, message: `${formatDateShort(date)}은 ${weekdayName(weekday)}요일 시간표로 정했습니다.${notify ? " 전체 선생님께 알렸습니다." : ""}` };
  });
}

export function removeDayPlan(user: SessionUser, date: string, notify = true): Promise<Res> {
  return withChangeLock(async () => {
    if (user.role !== "admin") return { ok: false, error: "요일 바꾸기는 관리자만 할 수 있습니다." };
    const [had] = isDateStr(date) ? await db.select().from(schema.dayPlans).where(eq(schema.dayPlans.date, date)) : [];
    if (!had) return { ok: false, error: "이미 지웠거나 없는 요일 바꾸기입니다." };
    const ties = await tiesOn(date);
    if (ties.changes || ties.requests) return { ok: false, error: tieMessage(date, ties, "요일 바꾸기를 지울") };
    await db.delete(schema.dayPlans).where(eq(schema.dayPlans.date, date));
    const summary = `${formatDateShort(date)} 요일 바꾸기를 지움(원래 ${weekdayName(weekdayOf(date))}요일 시간표로)`;
    await record(user, summary, notify);
    if (notify) await tellEveryone("요일 바꾸기 취소", `${summary}. 시간표를 확인해 주세요.`, date);
    return { ok: true, message: `${summary}.${notify ? " 전체 선생님께 알렸습니다." : ""}` };
  });
}
