import "server-only";
import { randomUUID } from "node:crypto";
import { cache } from "react";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, isUniqueViolation, schema } from "@/db";
import { appendNote } from "@/db/sql";
import { ABSENCE_TYPES, type AbsenceType, type ChangeKind } from "@/db/schema";
import { applyOps } from "@/lib/timetable/effective";
import { absenceSlots, isPastRequest, loadWarnings, requestRuleErrors, requestScopeErrors } from "@/lib/timetable/requests";
import type { Op } from "@/lib/timetable/types";
import type { SessionUser } from "./auth";
import { ChangeBusyError, withChangeLock } from "./changeLock";
import { CommitAborted, blockWarningsOf, cancelBundle, checkChange, commitChange, loadOpenRequests } from "./changes";
import { activeOverridesOf, currentNow, getMaster } from "./data";
import { adminUserIds, notifyCounterparts, notifyUsers, usersOfTeachers } from "./notify";
import { loadDays } from "./views";

type Result = { ok: true; summary: string; applied?: boolean } | { ok: false; errors: string[] };


/**
 * 교사가 교체를 신청한다. 신청 시점에 시간표 조건을 검사한다.
 * 진행 중(승인 대기·승인됨) 신청이 잡아 둔 수업·시간은 쓸 수 없다(신청끼리 겹치지 않게 한 번에 하나씩 처리).
 * @param lessonId,date 대상(본인) 수업. 없으면 ops 에서 본인 수업을 찾는다(교체 화면).
 */
export async function createRequest(input: {
  user: SessionUser;
  lessonId?: number;
  date?: string;
  ops: Op[];
  kind: ChangeKind;
  merits?: string[];
  absenceType: string | null;
  reason?: string | null;
}): Promise<Result> {
  const { user } = input;
  if (user.role === "admin") return { ok: false, errors: ["관리자는 교체 화면에서 바로 확정하세요."] };
  // 복무는 해당될 때만 고른다(없으면 수업만 바꾸는 신청)
  if (input.absenceType && !ABSENCE_TYPES.includes(input.absenceType as AbsenceType)) return { ok: false, errors: ["복무 종류가 올바르지 않습니다."] };
  if (!input.ops.length) return { ok: false, errors: ["변경 내용이 없습니다."] };

  // 이미 바뀐(옮겨진) 수업을 다시 바꾸는 신청이면 지금 자리(옮겨 간 날짜)도 함께 불러온다
  const curTargets = (await activeOverridesOf(input.ops)).map((r) => r.targetDate).filter((d): d is string => !!d);
  const opDates = [...new Set([...input.ops.map((op) => op.date), ...curTargets])].sort();
  const days = await loadDays(opDates);
  const occOf = (lessonId: number, date: string) => days.occs.find((o) => o.lessonId === lessonId && o.origDate === date);
  const own = input.lessonId != null ? { lessonId: input.lessonId, date: input.date ?? "" } : input.ops.find((op) => occOf(op.lessonId, op.date)?.teacherId === user.teacherId);
  if (!own) return { ok: false, errors: ["바꾸는 내용에 본인 수업이 하나 이상 들어 있어야 신청할 수 있습니다."] };
  const target = occOf(own.lessonId, own.date);
  const ruleErrors = requestRuleErrors(target, input.ops, user.teacherId);
  if (ruleErrors.length) return { ok: false, errors: ruleErrors };
  // 본인 수업 교체와 상관없는 다른 선생님 수업은 함께 신청할 수 없다
  const scopeErrors = requestScopeErrors(input.ops, occOf, user.teacherId!);
  if (scopeErrors.length) return { ok: false, errors: scopeErrors };
  // 재직 해제한 선생님에게 대강·감독을 맡길 수 없다
  if (input.ops.some((op) => op.teacherId != null && days.m.teacherById.get(op.teacherId)?.active !== true)) return { ok: false, errors: ["대강·자습으로 고른 선생님을 찾을 수 없습니다(재직 해제되었을 수 있습니다)."] };

  type Done = Result & { m?: Awaited<ReturnType<typeof getMaster>>; others?: number[]; blocked?: string[] };
  let done: Done;
  try {
    // 동시에 들어온 신청·확정끼리 겹치지 않도록 한 번에 하나씩(차례를 기다리는 동안 DB 연결을 잡지 않는다)
    done = await withChangeLock(() => db.transaction(async (tx): Promise<Done> => {
      const checked = await checkChange(input.ops, { pending: await loadOpenRequests(), admin: user.role === "admin" });
      if (!checked.ok) return checked;
      const lessonById = new Map(checked.m.lessons.map((l) => [l.id, l]));
      // 교체 불가 시간: 막지 않고 신청에 경고로 남기고, 관리자 소식에도 적는다
      const blocked = blockWarningsOf(checked.m, checked.events, checked.before, input.ops);
      if (input.absenceType) {
        // 복무를 적으면 그 시간(대상 수업 원래 시간)에 본인 수업이 남아 있으면 안 된다
        const after = applyOps(checked.before, input.ops, lessonById).occs;
        if (after.some((o) => o.teacherId === user.teacherId && o.status !== "cancel" && o.date === target!.date && o.period === target!.period))
          return { ok: false, errors: [`${input.absenceType} 시간(${target!.date} ${target!.period}교시)에 본인 수업이 남아 있습니다. 교체를 고치세요.`] };
      }
      await tx.insert(schema.changeRequests).values({
        requestedBy: user.id,
        teacherId: user.teacherId!,
        lessonId: own.lessonId,
        date: own.date,
        kind: input.kind,
        ops: input.ops,
        summary: checked.summary,
        merits: input.merits ?? [],
        // 막지는 않지만 관리자가 승인할 때 볼 것(하루 수업 수·연속 수업 초과)
        warnings: [...loadWarnings(checked.before, input.ops, lessonById, checked.m.engineSettings, (id) => checked.m.names.teacher(id)), ...blocked],
        absenceType: (input.absenceType as AbsenceType) || null,
        reason: input.reason || null,
      });
      // 함께 바뀌는 다른 선생님(상대 수업 선생님, 대강·자습 감독을 맡을 선생님)
      const keys = new Set(input.ops.map((op) => `${op.lessonId}@${op.date}`));
      const others = [...checked.before.filter((o) => keys.has(o.key)).map((o) => o.teacherId), ...input.ops.map((op) => op.teacherId)].filter(
        (t): t is number => t != null && t !== user.teacherId,
      );
      return { ok: true, summary: checked.summary, m: checked.m, others: [...new Set(others)], blocked };
    }));
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, errors: ["이 수업에는 이미 진행 중(승인 대기·승인됨)인 신청이 있습니다."] };
    throw e;
  }
  if (!done.ok) return done;

  await notifyUsers(await adminUserIds(), {
    title: done.blocked?.length ? "교체 신청(교체 불가 시간 주의)" : "교체 신청",
    body: `${done.m!.names.teacher(user.teacherId)} 선생님${input.absenceType ? `(${input.absenceType})` : ""}: ${done.summary}${done.blocked?.length ? ` / 주의: ${done.blocked.join(" ")}` : ""}`,
    url: "/requests",
  });
  // 상대 선생님께 미리 알린다(승인 전): 어려우면 관리자에게 말할 수 있게
  if (done.others?.length) {
    await notifyUsers(await usersOfTeachers(done.others), {
      title: "선생님 수업이 든 교체 신청이 들어왔습니다",
      body: `${done.m!.names.teacher(user.teacherId)} 선생님 신청(아직 승인 전): ${done.summary} / 어려우면 관리자에게 알려 주세요.`,
      url: `/timetable?date=${opDates[0]}`,
    });
  }
  return { ok: true, summary: done.summary };
}

async function pendingRequest(id: number) {
  const [r] = await db.select().from(schema.changeRequests).where(eq(schema.changeRequests.id, id));
  return r?.status === "pending" ? r : undefined;
}

/** 신청자가 아직 반영되지 않은(기다리는 중·승인됨) 신청을 거둬들인다. */
export async function withdrawRequest(id: number, user: SessionUser): Promise<Result> {
  const [r] = await db.select().from(schema.changeRequests).where(eq(schema.changeRequests.id, id));
  if (!r || (r.status !== "pending" && r.status !== "approved")) return { ok: false, errors: ["이미 처리되었거나 없는 신청입니다."] };
  if (r.requestedBy !== user.id) return { ok: false, errors: ["본인 신청만 취소할 수 있습니다."] };
  const updated = await db
    .update(schema.changeRequests)
    .set({ status: "withdrawn", decidedAt: new Date(), decidedBy: user.id })
    .where(and(eq(schema.changeRequests.id, id), inArray(schema.changeRequests.status, ["pending", "approved"])))
    .returning({ id: schema.changeRequests.id });
  if (!updated.length) return { ok: false, errors: ["그 사이에 신청이 처리되었습니다. 새로고침해 주세요."] };
  if (r.status === "approved") {
    await notifyUsers(await adminUserIds(), { title: "승인한 신청을 선생님이 취소했습니다", body: r.summary, url: "/requests" });
  }
  await notifyCounterparts(r, await lessonTeachers(), "신청한 선생님이 취소했습니다");
  return { ok: true, summary: r.summary };
}

const lessonTeachers = async () => new Map((await getMaster()).lessons.map((l) => [l.id, l.teacherId]));

/** 관리자 승인: 지금 시간표로 가능한지만 검사하고 "승인됨(알림 전)"으로 둔다. 시간표에는 아직 반영하지 않는다. */
export async function approveRequest(id: number, admin: SessionUser, comment: string | null): Promise<Result> {
  if (admin.role !== "admin") return { ok: false, errors: ["관리자만 승인할 수 있습니다."] };
  const r = await pendingRequest(id);
  if (!r) return { ok: false, errors: ["이미 처리되었거나 없는 신청입니다."] };
  const checked = await checkChange(r.ops, { admin: true });
  if (!checked.ok) return { ok: false, errors: ["지금 시간표로는 승인할 수 없습니다. 돌려보낸 후 다시 신청하도록 안내하세요.", ...checked.errors] };
  const updated = await db
    .update(schema.changeRequests)
    .set({ status: "approved", decidedBy: admin.id, decidedAt: new Date(), adminComment: comment })
    .where(and(eq(schema.changeRequests.id, id), eq(schema.changeRequests.status, "pending")))
    .returning({ id: schema.changeRequests.id });
  if (!updated.length) return { ok: false, errors: ["그 사이에 신청이 취소되었거나 처리되었습니다."] };
  // 관리 설정 '승인하면 바로 반영': 이어서 시간표에 반영하고 알린다
  if (checked.m.settings.autoApply) {
    const { applied, failed } = await publishApproved(admin, id);
    if (!applied.length) return { ok: false, errors: ["승인은 했지만 시간표에 반영하지 못했습니다(승인 상태로 남음).", ...(failed[0]?.errors ?? [])] };
    return { ok: true, summary: checked.summary, applied: true };
  }
  return { ok: true, summary: checked.summary };
}

/**
 * "교체 사항 알림": 승인된(알림 전) 신청을 승인한 순서대로 시간표에 반영하고 관련 교사에게 알린다.
 * 그 사이 시간표가 바뀌어 반영할 수 없는 신청은 승인 상태로 남기고 오류로 돌려준다.
 */
export async function publishApproved(admin: SessionUser, onlyId?: number): Promise<{ applied: string[]; failed: { summary: string; errors: string[] }[] }> {
  // 복무를 적을 칸 계산(그날 시간표 읽기)과 반영 사이에 다른 교체가 끼어들지 않게 변경 잠금 안에서(10차 점검 AE14)
  try {
    return await withChangeLock(() => publishApprovedNow(admin, onlyId));
  } catch (e) {
    if (e instanceof ChangeBusyError) return { applied: [], failed: [{ summary: "", errors: [e.message] }] };
    throw e;
  }
}

async function publishApprovedNow(admin: SessionUser, onlyId?: number): Promise<{ applied: string[]; failed: { summary: string; errors: string[] }[] }> {
  const applied: string[] = [];
  const failed: { summary: string; errors: string[] }[] = [];
  if (admin.role !== "admin") return { applied, failed: [{ summary: "", errors: ["관리자만 알릴 수 있습니다."] }] };
  await expirePastRequests();
  const rows = await db
    .select()
    .from(schema.changeRequests)
    .where(and(eq(schema.changeRequests.status, "approved"), onlyId != null ? eq(schema.changeRequests.id, onlyId) : undefined))
    .orderBy(asc(schema.changeRequests.decidedAt));
  const m = await getMaster();
  const lessonById = new Map(m.lessons.map((l) => [l.id, l]));
  for (const r of rows) {
    // 복무를 기록할 시간: 신청한 선생님 수업이 빠져나가(옮김·대강·자습) 그 시간에 본인 수업이 남지 않는 칸 모두
    let slots: { date: string; period: number }[] = [];
    if (r.absenceType) {
      const dates = [...new Set(r.ops.flatMap((op) => [op.date, op.targetDate]).filter((d): d is string => !!d))].sort();
      const days = await loadDays(dates);
      // 그 시간에 이미 복무가 적혀 있으면(관리자가 직접 적은 종일 출장 등) 또 적지 않는다
      slots = absenceSlots(days.occs, r.ops, lessonById, r.teacherId).filter((s) => !days.absences.some((a) => a.teacherId === r.teacherId && a.date === s.date && a.periodFrom <= s.period && a.periodTo >= s.period));
    }
    const res = await commitChange({
      ops: r.ops,
      kind: r.kind,
      note: [`교체 신청(${m.names.teacher(r.teacherId)}${r.absenceType ? ` ${r.absenceType}` : ""})`, r.reason, r.adminComment].filter(Boolean).join(" · "),
      user: admin,
      title: "수업이 바뀌었습니다",
      onCommit: async (tx, bundleId) => {
        // 신청한 복무를 그 수업 시간의 복무로 기록한다(시간표에 표시되고, 그 시간에 다른 수업을 배정하지 못하게 함)
        let absenceBatchId: string | null = null;
        if (r.absenceType && slots.length) {
          absenceBatchId = randomUUID();
          await tx.insert(schema.absences).values(
            slots.map((s) => ({
              batchId: absenceBatchId!,
              teacherId: r.teacherId,
              date: s.date,
              periodFrom: s.period,
              periodTo: s.period,
              type: r.absenceType!,
              reason: r.reason,
              createdBy: r.requestedBy,
            })),
          );
        }
        const updated = await tx
          .update(schema.changeRequests)
          .set({ status: "applied", bundleId, absenceBatchId })
          .where(and(eq(schema.changeRequests.id, r.id), eq(schema.changeRequests.status, "approved")))
          .returning({ id: schema.changeRequests.id });
        if (!updated.length) throw new CommitAborted("그 사이에 승인이 취소되었습니다.");
      },
    });
    if (res.ok) applied.push(res.summary);
    else failed.push({ summary: r.summary, errors: res.errors });
  }
  return { applied, failed };
}

/**
 * 승인한 교체 취소(관리자).
 * 알림 전이면 승인만 취소하고, 이미 알림을 보내 시간표에 반영됐으면 그 변경을 되돌린다.
 */
export async function cancelApproved(id: number, admin: SessionUser, comment: string | null): Promise<Result> {
  if (admin.role !== "admin") return { ok: false, errors: ["관리자만 취소할 수 있습니다."] };
  const [r] = await db.select().from(schema.changeRequests).where(eq(schema.changeRequests.id, id));
  if (!r || (r.status !== "approved" && r.status !== "applied")) return { ok: false, errors: ["승인된 신청만 취소할 수 있습니다."] };

  if (r.status === "applied") {
    if (!r.bundleId) return { ok: false, errors: ["연결된 변경을 찾을 수 없습니다."] };
    // 시간표를 되돌리고 신청도 cancelled 로 바꾼다(관련 교사에게 알림)
    const res = await cancelBundle(r.bundleId, admin);
    if (!res.ok) return { ok: false, errors: res.errors ?? ["취소하지 못했습니다."] };
    if (comment) await db.update(schema.changeRequests).set({ adminComment: comment }).where(eq(schema.changeRequests.id, id));
    return { ok: true, summary: r.summary };
  }

  const updated = await db
    .update(schema.changeRequests)
    .set({ status: "cancelled", decidedBy: admin.id, decidedAt: new Date(), ...(comment ? { adminComment: comment } : {}) })
    .where(and(eq(schema.changeRequests.id, id), eq(schema.changeRequests.status, "approved")))
    .returning({ id: schema.changeRequests.id });
  if (!updated.length) return { ok: false, errors: ["그 사이에 알림이 보내졌습니다. 새로고침 후 다시 취소하세요."] };
  await notifyUsers([r.requestedBy], {
    title: "승인이 취소되었습니다",
    body: `${r.summary}${comment ? ` (사유: ${comment})` : ""}`,
    url: "/requests",
  });
  await notifyCounterparts(r, await lessonTeachers(), "관리자가 승인을 취소했습니다");
  return { ok: true, summary: r.summary };
}

/** 관리자 반려 */
export async function rejectRequest(id: number, admin: SessionUser, comment: string | null): Promise<Result> {
  if (admin.role !== "admin") return { ok: false, errors: ["관리자만 돌려보낼 수 있습니다."] };
  const [r] = await db
    .update(schema.changeRequests)
    .set({ status: "rejected", decidedBy: admin.id, decidedAt: new Date(), adminComment: comment })
    .where(and(eq(schema.changeRequests.id, id), eq(schema.changeRequests.status, "pending")))
    .returning();
  if (!r) return { ok: false, errors: ["이미 처리되었거나 없는 신청입니다."] };
  await notifyUsers([r.requestedBy], {
    title: "교체 신청이 받아들여지지 않았습니다",
    body: `${r.summary}${comment ? ` (사유: ${comment})` : ""}`,
    url: "/requests",
  });
  await notifyCounterparts(r, await lessonTeachers(), "관리자가 신청을 돌려보냈습니다");
  return { ok: true, summary: r.summary };
}

/** 수업 시간이 지나 더는 반영할 수 없는 신청을 무효로 돌릴 때 적는 까닭 */
export const PAST_REQUEST_COMMENT = "처리되기 전에 수업 시간이 지나 신청이 무효가 되었습니다.";

/**
 * 처리되지 않은 채 수업 시간이 지난 진행 중(기다리는 중·승인됨) 신청을 무효로 돌리고 신청자에게 알린다.
 * 그대로 두면 승인·반영이 늘 실패하면서 관리자 숫자 배지와 목록에 계속 남는다.
 * 화면을 그릴 때 한 번(요청 1회에 한 번만) 부른다.
 */
export const expirePastRequests = cache(async (): Promise<number> => {
  const R = schema.changeRequests;
  const open = await db.select({ id: R.id, ops: R.ops }).from(R).where(inArray(R.status, ["pending", "approved"]));
  if (!open.length) return 0;
  const m = await getMaster();
  const now = currentNow(m.periods);
  const ids = [...new Set(open.flatMap((r) => r.ops.map((op) => op.lessonId)))];
  const periods = new Map((await db.select({ id: schema.lessons.id, period: schema.lessons.period }).from(schema.lessons).where(inArray(schema.lessons.id, ids))).map((l) => [l.id, l.period]));
  // 이미 바뀐(옮겨진) 수업은 지금 자리로 본다
  const cur = new Map((await activeOverridesOf(open.flatMap((r) => r.ops))).map((x) => [`${x.lessonId}@${x.date}`, x]));
  const curOf = (op: { lessonId: number; date: string }) => {
    const x = cur.get(`${op.lessonId}@${op.date}`);
    return x && (x.targetDate || x.targetPeriod) ? { date: x.targetDate ?? op.date, period: x.targetPeriod ?? periods.get(op.lessonId) ?? 0 } : undefined;
  };
  const past = open.filter((r) => isPastRequest(r.ops, (id) => periods.get(id), now, curOf)).map((r) => r.id);
  if (!past.length) return 0;
  const expired = await db
    .update(R)
    .set({ status: "expired", decidedAt: new Date(), adminComment: appendNote(R.adminComment, PAST_REQUEST_COMMENT) })
    .where(and(inArray(R.id, past), inArray(R.status, ["pending", "approved"])))
    .returning({ requestedBy: R.requestedBy, teacherId: R.teacherId, ops: R.ops, summary: R.summary });
  const lessonTeacher = new Map(m.lessons.map((l) => [l.id, l.teacherId]));
  for (const r of expired) {
    await notifyUsers([r.requestedBy], { title: "교체 신청 무효", body: `${PAST_REQUEST_COMMENT} ${r.summary}`, url: "/requests" });
    await notifyCounterparts(r, lessonTeacher, "처리되지 않은 채 수업 시간이 지났습니다");
  }
  return expired.length;
});
