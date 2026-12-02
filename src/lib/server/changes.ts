import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { db, isUniqueViolation, schema } from "@/db";
import { appendNote } from "@/db/sql";
import { formatDateShort } from "@/lib/timetable/dates";
import { applyOps, buildOccurrences, indexBySlot, slotConflicts, validateOps } from "@/lib/timetable/effective";
import { ABSENCE_TYPES, type AbsenceType, type ChangeKind } from "@/db/schema";
import { subjectDepartments } from "@/lib/timetable/subjects";
import { absenceSlots, pendingLockErrors, setMoveErrors, substituteErrors, validateWithPending, type OpenRequest } from "@/lib/timetable/requests";
import { type Occurrence, type Op, type Override, isRevertOp, normalizeTarget, occKey, slotKey } from "@/lib/timetable/types";
import { activeOverridesOf, currentNow, getMaster, loadAbsences, loadOverrides, toEngineAbsences, type Master } from "./data";
import { loadEvents } from "./eventRows";
import { blockWarnings } from "@/lib/timetable/blocks";
import type { SchoolEvent } from "@/lib/timetable/events";
import { notifyCounterparts, notifyUsers, usersOfTeachers } from "./notify";
import type { SessionUser } from "./auth";
import { withChangeLock } from "./changeLock";

function datesOf(ops: Op[]) {
  const s = new Set<string>();
  for (const op of ops) {
    s.add(op.date);
    if (op.targetDate) s.add(op.targetDate);
  }
  return [...s].sort();
}

function occLabel(m: Master, o: Occurrence) {
  return `${formatDateShort(o.date)} ${o.period}교시 ${m.names.classes(o.classIds)} ${m.names.subject(o.subjectId)}`;
}

/** 대강 규칙에 쓰는 과목 정보: 수업별 과목, 과목의 교과(가르치는 선생님들의 교과), 과목 이름 */
function subjectInfo(m: Master) {
  return { ofLesson: new Map(m.lessons.map((l) => [l.id, l.subjectId])), dept: subjectDepartments(m.lessons, m.departments), name: (id: number) => m.names.subject(id) };
}

/** 변경 내용을 사람이 읽을 수 있는 문장으로 */
export function describeChange(m: Master, before: Occurrence[], ops: Op[]): string[] {
  const byKey = new Map(before.map((o) => [o.key, o]));
  return ops.map((op) => {
    const o = byKey.get(occKey(op.lessonId, op.date));
    if (!o) return "알 수 없는 수업";
    const label = `${occLabel(m, o)}(${m.names.teacher(o.teacherId)})`;
    if (isRevertOp(op)) return `${label} → 원래대로(${formatDateShort(o.origDate)} ${o.origPeriod}교시 ${m.names.teacher(o.origTeacherId)})`;
    if (op.status === "self_study") return `${label} → 자습${op.teacherId ? `(${m.names.teacher(op.teacherId)})` : ""}`;
    if (op.status === "cancel") return `${label} → ${op.removed ? "삭제" : "결강"}`;
    const parts: string[] = [];
    if (op.targetDate || op.targetPeriod) parts.push(`${formatDateShort(op.targetDate ?? o.date)} ${op.targetPeriod ?? o.period}교시로 이동`);
    if (op.teacherId && op.teacherId !== o.teacherId) parts.push(`${m.names.teacher(op.teacherId)} 대강`);
    // 대강이 들어가 있던 수업을 원래 선생님 수업으로
    if (!op.teacherId && o.substituted) parts.push(`${m.names.teacher(o.origTeacherId)} 선생님이 다시 수업`);
    if (op.subjectId && op.subjectId !== o.subjectId) parts.push(`과목 ${m.names.subject(op.subjectId)}`);
    if (op.roomId && op.roomId !== o.roomId) parts.push(`특별실 ${m.roomById.get(op.roomId)?.name ?? op.roomId}`);
    return `${label} → ${parts.join(", ") || "변경 없음"}`;
  });
}

/** 진행 중(승인 대기·승인됨) 교체 신청. exceptId 신청은 뺀다. */
export async function loadOpenRequests(exceptId?: number): Promise<(OpenRequest & { teacherId: number; summary: string; requestedBy: number })[]> {
  const rows = await db
    .select({ id: schema.changeRequests.id, ops: schema.changeRequests.ops, teacherId: schema.changeRequests.teacherId, summary: schema.changeRequests.summary, requestedBy: schema.changeRequests.requestedBy })
    .from(schema.changeRequests)
    .where(inArray(schema.changeRequests.status, ["pending", "approved"]));
  return rows.filter((r) => r.id !== exceptId);
}

/**
 * 변경 작업을 지금 시간표 기준으로 검사하고 요약 문장을 만든다(저장하지 않음).
 * pending 을 주면 진행 중 신청이 잡아 둔 수업은 건드릴 수 없고, 그 신청의 변경이 확정된 것처럼 보고 검사한다.
 */
export async function checkChange(
  ops: Op[],
  opts: { pending?: OpenRequest[]; admin?: boolean } = {},
): Promise<{ ok: true; m: Master; before: Occurrence[]; dates: string[]; summary: string; events: SchoolEvent[] } | { ok: false; errors: string[] }> {
  const m = await getMaster();
  // 이미 바뀐(옮겨진) 수업을 다시 바꾸면 지금 자리(옮겨 간 날짜)도 함께 본다
  const curTargets = (await activeOverridesOf(ops)).map((r) => r.targetDate).filter((d): d is string => !!d);
  const dates = [...new Set([...datesOf(ops), ...curTargets])].sort();
  if (!dates.length) return { ok: false, errors: ["변경 내용이 없습니다."] };
  const [from, to] = [dates[0], dates.at(-1)!];
  const [overrides, absenceRows, events] = await Promise.all([loadOverrides(from, to), loadAbsences(from, to), loadEvents(from, to)]);
  const ctx = {
    events,
    gradeOf: (c: number) => m.classById.get(c)?.grade,
    lessons: m.lessons,
    overrides,
    absences: toEngineAbsences(absenceRows),
    // 없는 교시: 관리자는 언제나 옮길 수 있다
    settings: opts.admin ? { ...m.engineSettings, allowExtraSlots: true } : m.engineSettings,
    names: m.names,
    now: currentNow(m.periods),
  };
  const before = buildOccurrences(m.lessons, overrides, dates);
  const pending = opts.pending ?? [];
  if (pending.length) {
    const label = (op: Op) => {
      const o = before.find((x) => x.lessonId === op.lessonId && x.origDate === op.date);
      return o ? `${occLabel(m, o)}(${m.names.teacher(o.teacherId)})` : formatDateShort(op.date);
    };
    const locked = pendingLockErrors(ops, pending, label);
    if (locked.length) return { ok: false, errors: locked };
  }
  let errors = pending.length ? validateWithPending(ctx, ops, pending) : validateOps(ctx, ops, before);
  errors = [
    ...errors,
    ...substituteErrors(ops, new Map(m.lessons.map((l) => [l.id, l.teacherId])), m.departments, (id) => m.names.teacher(id), subjectInfo(m)),
    ...setMoveErrors(ops, new Map(m.lessons.map((l) => [l.id, l]))),
    // 신청한 뒤 재직 해제된 선생님에게 대강·감독이 들어가지 않게(승인·반영 때도 다시 본다)
    ...[...new Set(ops.map((op) => op.teacherId).filter((t): t is number => t != null && m.teacherById.get(t)?.active !== true))].map(
      (t) => `${m.names.teacher(t)} 선생님은 재직 해제되어 대강·자습을 맡을 수 없습니다. 다른 선생님으로 바꿔 주세요.`,
    ),
  ];
  if (errors.length) return { ok: false, errors };
  return { ok: true, m, before, dates, summary: describeChange(m, before, ops).join(" / "), events };
}

/** 교체 불가 시간 경고(선생님별 교체 불가 시간·교체 불가 행사). 막지는 않는다 */
export function blockWarningsOf(m: Master, events: SchoolEvent[], before: Occurrence[], ops: Op[]): string[] {
  return blockWarnings(before, ops, new Map(m.lessons.map((l) => [l.id, l])), { blocks: m.teacherBlocks, events, gradeOf: (c) => m.classById.get(c)?.grade, teacherName: (id) => m.names.teacher(id) });
}

export type CommitResult = { ok: true; bundleId: number; summary: string } | { ok: false; errors: string[] };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * 변경 확정(관리자). 확정한 수업에 걸려 있던 진행 중(대기·승인) 교체 신청은 무효 처리한다.
 * @param onCommit 같은 트랜잭션 안에서 함께 처리할 일(예: 신청 승인 표시)
 */
/** 변경 확정(관리자): 다른 변경과 겹치지 않게 한 번에 하나씩 처리한다 */
export function commitChange(input: Parameters<typeof commitChangeNow>[0]): Promise<CommitResult> {
  return withChangeLock(() => commitChangeNow(input));
}

async function commitChangeNow(input: {
  ops: Op[];
  kind: ChangeKind;
  note?: string | null;
  user: SessionUser;
  title?: string;
  onCommit?: (tx: Tx, bundleId: number) => Promise<void>;
  /** 진행 중 신청이 잡아 둔 수업·시간을 피한다(교체 화면) */
  respectPending?: boolean;
  /** 관리자가 바로 확정하면서 적는 복무(병가 전화를 받고 바로 대강을 넣을 때): 그 선생님 수업이 빠져나간 칸마다 기록한다 */
  absence?: { type: string; teacherId: number; reason: string | null } | null;
  /** 관련 선생님께 소식을 보낼지(기본 보냄). 무효가 된 신청의 소식은 끄더라도 보낸다 */
  notify?: boolean;
}): Promise<CommitResult> {
  if (input.user.role !== "admin") return { ok: false, errors: ["수업 변경 확정은 관리자만 할 수 있습니다."] };
  if (input.absence && !ABSENCE_TYPES.includes(input.absence.type as AbsenceType)) return { ok: false, errors: ["복무 종류가 올바르지 않습니다."] };
  // 원래 자리로 돌아오는 수업은 옮기기를 뺀다(이미 바뀐 수업이면 '원래대로 되돌림')
  const periodOf = new Map((await getMaster()).lessons.map((l) => [l.id, l.period]));
  input = { ...input, ops: input.ops.map((op) => normalizeTarget(op, periodOf.get(op.lessonId) ?? 0)) };
  const checked = await checkChange(input.ops, input.respectPending ? { pending: await loadOpenRequests(), admin: true } : { admin: true });
  if (!checked.ok) return checked;
  const { m, before, dates, summary } = checked;
  // 교체 불가 시간에 걸리면 기록에 남긴다(관리자는 교체 화면에서 미리 본다)
  const blockWarns = blockWarningsOf(m, checked.events, before, input.ops);
  const lessonById = new Map(m.lessons.map((l) => [l.id, l]));
  const allAbsent = input.absence ? absenceSlots(before, input.ops, lessonById, input.absence.teacherId) : [];
  if (input.absence && !allAbsent.length)
    return { ok: false, errors: [`${m.names.teacher(input.absence.teacherId)} 선생님 수업이 빠지는 시간이 없어 복무를 적을 수 없습니다. 복무를 '없음'으로 두거나 복무인 선생님을 다시 고르세요.`] };
  // 그 시간에 이미 복무가 적혀 있으면(관리 › 복무에서 적은 종일 출장 등) 또 적지 않는다
  const had = input.absence ? await loadAbsences(dates[0], dates.at(-1)!) : [];
  const absent = allAbsent.filter((s) => !had.some((a) => a.teacherId === input.absence!.teacherId && a.date === s.date && a.periodFrom <= s.period && a.periodTo >= s.period));

  let bundleId: number;
  let expired: { id: number; requestedBy: number; teacherId: number; ops: Op[]; summary: string }[] = [];
  try {
    bundleId = await db.transaction(async (tx) => {
      const [b] = await tx
        .insert(schema.changeBundles)
        .values({ kind: input.kind, summary, note: input.note || null, createdBy: input.user.id, notified: input.notify !== false, warnings: blockWarns })
        .returning({ id: schema.changeBundles.id });
      if (input.absence) {
        const batchId = absent.length ? randomUUID() : null;
        if (batchId)
          await tx.insert(schema.absences).values(
            absent.map((s) => ({ batchId, teacherId: input.absence!.teacherId, date: s.date, periodFrom: s.period, periodTo: s.period, type: input.absence!.type as AbsenceType, reason: input.absence!.reason, createdBy: input.user.id })),
          );
        await tx.update(schema.changeBundles).set({ absenceType: input.absence.type as AbsenceType, absenceBatchId: batchId }).where(eq(schema.changeBundles.id, b.id));
      }
      // 이미 바뀐 수업: 이전 변경을 끄고 '다시 바뀜'으로 잇는다(이 교체를 취소하면 이전 변경이 다시 살아난다)
      const replaced = await replacePrevious(tx, input.ops, b.id);
      // 원래대로 되돌리는 수업은 새 변경을 남기지 않는다. 그 시간에 교체로 적어 둔 복무도 지운다
      for (const op of input.ops.filter(isRevertOp)) {
        const l = lessonById.get(op.lessonId);
        if (l && replaced.has(occKey(op.lessonId, op.date))) await clearAbsenceAt(tx, l.teacherId, op.date, l.period);
      }
      const kept = input.ops.filter((op) => !isRevertOp(op));
      if (kept.length) await tx.insert(schema.lessonOverrides).values(
        kept.map((op) => ({
          bundleId: b.id,
          lessonId: op.lessonId,
          date: op.date,
          targetDate: op.targetDate ?? null,
          targetPeriod: op.targetPeriod ?? null,
          teacherId: op.teacherId ?? null,
          status: op.status ?? "normal",
          subjectId: op.subjectId ?? null,
          roomId: op.roomId ?? null,
          removed: !!op.removed && op.status === "cancel",
        })),
      );
      if (input.onCommit) await input.onCommit(tx, b.id);
      // 확정한 수업이 들어 있는 진행 중 신청은 무효
      const keys = new Set(input.ops.map((op) => occKey(op.lessonId, op.date)));
      const open = await tx
        .select({ id: schema.changeRequests.id, ops: schema.changeRequests.ops })
        .from(schema.changeRequests)
        .where(inArray(schema.changeRequests.status, ["pending", "approved"]));
      const hit = open.filter((r) => r.ops.some((op) => keys.has(occKey(op.lessonId, op.date)))).map((r) => r.id);
      expired = hit.length
        ? await tx
            .update(schema.changeRequests)
            .set({ status: "expired", decidedAt: new Date(), decidedBy: input.user.id, adminComment: EXPIRED_BY_CHANGE })
            .where(and(inArray(schema.changeRequests.id, hit), inArray(schema.changeRequests.status, ["pending", "approved"])))
            .returning({ id: schema.changeRequests.id, requestedBy: schema.changeRequests.requestedBy, teacherId: schema.changeRequests.teacherId, ops: schema.changeRequests.ops, summary: schema.changeRequests.summary })
        : [];
      return b.id;
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { ok: false, errors: ["다른 사용자가 방금 같은 수업을 변경했습니다. 새로고침 후 다시 시도하세요."] };
    if (e instanceof CommitAborted) return { ok: false, errors: [e.message] };
    throw e;
  }

  // 관련 교사: 변경 전·후 담당 교사 모두
  const after = applyOps(before, input.ops, lessonById).changed;
  const changedKeys = new Set(after.map((o) => o.key));
  const teacherIds = [...before.filter((o) => changedKeys.has(o.key)), ...after].map((o) => o.teacherId).filter((x): x is number => x != null);
  if (input.notify !== false) await afterChange(dates, summary, teacherIds, input.title ?? "수업이 바뀌었습니다");
  const lessonTeacher = new Map(m.lessons.map((l) => [l.id, l.teacherId]));
  for (const r of expired) {
    await notifyUsers([r.requestedBy], { title: "신청이 무효가 되었습니다", body: `관리자가 같은 수업을 먼저 변경해 신청이 무효 처리되었습니다: ${r.summary}`, url: "/requests" });
    await notifyCounterparts(r, lessonTeacher, "관리자가 같은 수업을 먼저 바꿨습니다");
  }
  return { ok: true, bundleId, summary };
}

/** 예전 기록: 반영된 신청의 수업 가운데 일부만 관리자가 다시 바꿨을 때 붙이던 말 */
export const PARTLY_CHANGED = "이 가운데 일부 수업은 관리자가 다시 바꿨습니다(바뀐 기록 참고).";
/** 반영된 신청의 수업을 나중 교체가 다시 바꿨을 때 신청에 붙이는 말(신청함에서 '다시 바뀜'으로 표시). 나중 교체를 취소하면 뗀다 */
export const RE_CHANGED = "이 교체의 수업을 나중에 다시 바꿨습니다(바뀐 기록 참고).";
export const isReChanged = (comment: string | null | undefined) => !!comment && (comment.includes(RE_CHANGED) || comment.includes(PARTLY_CHANGED));

/**
 * 이번 변경(ops)이 다시 바꾸는 수업의 이전 변경을 끄고 replacedBy 로 이번 묶음에 잇는다.
 * 이전 묶음의 수업이 모두 꺼지면 묶음은 '다시 바뀜'(replaced), 그 묶음으로 반영된 신청에는 RE_CHANGED 를 붙인다.
 * @returns 이전 변경이 있던 수업(lessonId@date)
 */
async function replacePrevious(tx: Tx, ops: { lessonId: number; date: string }[], bundleId: number): Promise<Set<string>> {
  const o = schema.lessonOverrides;
  if (!ops.length) return new Set();
  const keys = new Set(ops.map((op) => occKey(op.lessonId, op.date)));
  const rows = (
    await tx
      .select({ id: o.id, bundleId: o.bundleId, lessonId: o.lessonId, date: o.date })
      .from(o)
      .where(and(eq(o.active, true), inArray(o.lessonId, [...new Set(ops.map((x) => x.lessonId))]), inArray(o.date, [...new Set(ops.map((x) => x.date))])))
  ).filter((r) => keys.has(occKey(r.lessonId, r.date)) && r.bundleId !== bundleId);
  if (!rows.length) return new Set();
  await tx.update(o).set({ active: false, replacedBy: bundleId }).where(inArray(o.id, rows.map((r) => r.id)));
  for (const id of new Set(rows.map((r) => r.bundleId))) await settleBundle(tx, id);
  return new Set(rows.map((r) => occKey(r.lessonId, r.date)));
}

/** 신청이 무효가 된 까닭(신청함에 보여 준다) */
const EXPIRED_BY_CHANGE = "관리자가 같은 수업을 먼저 바꿔 신청이 무효가 되었습니다.";

/**
 * 그 선생님의 그 날 그 교시 복무 기록을 지운다(수업이 원래대로 돌아와 그 시간에 수업을 하게 됐을 때).
 * 교체(신청·관리자 확정)로 생긴 기록만 지운다. 관리 › 복무에서 직접 적은 기록(종일 출장 등)은 그대로 둔다.
 */
async function clearAbsenceAt(tx: Tx, teacherId: number, date: string, period: number) {
  const a = schema.absences;
  const fromSwap = sql`${a.batchId} in (
    select ${schema.changeRequests.absenceBatchId} from ${schema.changeRequests} where ${schema.changeRequests.absenceBatchId} is not null
    union
    select ${schema.changeBundles.absenceBatchId} from ${schema.changeBundles} where ${schema.changeBundles.absenceBatchId} is not null
  )`;
  await tx.delete(a).where(and(eq(a.teacherId, teacherId), eq(a.date, date), lte(a.periodFrom, period), gte(a.periodTo, period), fromSwap));
}

/**
 * 묶음의 수업 하나를 끈 뒤: 남은 수업이 없으면 묶음을 취소로 하고, 그 묶음으로 반영됐던 신청도 '취소됨'으로 맞춘다
 * (관리자가 수업 편집·삭제로 다시 바꾼 경우. 신청함과 시간표가 어긋나지 않게).
 */
async function settleBundle(tx: Tx, bundleId: number) {
  const o = schema.lessonOverrides;
  const left = await tx.select({ id: o.id }).from(o).where(and(eq(o.bundleId, bundleId), eq(o.active, true)));
  const R = schema.changeRequests;
  // 신청은 '반영됨'으로 두되, 신청함에서 알 수 있게 적어 둔다(한 번만)
  await tx
    .update(R)
    .set({ adminComment: appendNote(R.adminComment, RE_CHANGED) })
    .where(and(eq(R.bundleId, bundleId), eq(R.status, "applied"), sql`coalesce(${R.adminComment}, '') not like ${`%${RE_CHANGED}%`}`));
  // 수업이 모두 다시 바뀌었으면 묶음은 '다시 바뀜'(취소와 달리 그때는 반영됐던 기록)
  if (!left.length) await tx.update(schema.changeBundles).set({ status: "replaced" }).where(and(eq(schema.changeBundles.id, bundleId), eq(schema.changeBundles.status, "confirmed")));
}

/** onCommit 안에서 던지면 트랜잭션을 되돌리고 그 메시지를 오류로 돌려준다. */
export class CommitAborted extends Error {}

export function cancelBundle(bundleId: number, user: SessionUser, notify = true): Promise<{ ok: boolean; errors?: string[] }> {
  return withChangeLock(() => cancelBundleNow(bundleId, user, notify));
}

/** @param notify 관련 선생님께 '원래대로 돌아갔습니다' 소식을 보낼지 */
async function cancelBundleNow(bundleId: number, user: SessionUser, notify = true): Promise<{ ok: boolean; errors?: string[] }> {
  if (user.role !== "admin") return { ok: false, errors: ["관리자만 취소할 수 있습니다."] };
  const [bundle] = await db.select().from(schema.changeBundles).where(eq(schema.changeBundles.id, bundleId));
  if (bundle?.status === "replaced") return { ok: false, errors: [LATER_FIRST] };
  if (!bundle || bundle.status !== "confirmed") return { ok: false, errors: ["이미 취소되었거나 없는 변경입니다."] };
  const O = schema.lessonOverrides;
  // 이 교체의 수업 가운데 나중 교체가 다시 바꾼 것이 있으면, 나중 것부터 취소해야 한다(되돌릴 자리가 꼬이지 않게)
  const [later] = await db.select({ id: O.id }).from(O).where(and(eq(O.bundleId, bundleId), isNotNull(O.replacedBy))).limit(1);
  if (later) return { ok: false, errors: [LATER_FIRST] };
  const rows = await db.select().from(O).where(and(eq(O.bundleId, bundleId), eq(O.active, true)));
  // 이 교체가 다시 바꾼 이전 변경들: 취소하면 다시 살아난다(한 단계 앞으로 되돌림)
  const revived = await db.select().from(O).where(eq(O.replacedBy, bundleId));
  const revivedKeys = new Set(revived.map((r) => occKey(r.lessonId, r.date)));
  const m = await getMaster();
  const lessonOf = new Map(m.lessons.map((l) => [l.id, l]));
  const dateSet = new Set<string>();
  [...rows, ...revived].forEach((r) => {
    dateSet.add(r.date);
    if (r.targetDate) dateSet.add(r.targetDate);
  });
  const dates = [...dateSet].sort();

  if (dates.length) {
    // 되돌린 뒤 그 자리에 다른 수업이 들어와 있으면 거부
    const asOverride = (r: typeof revived[number]): Override => ({ id: r.id, bundleId: r.bundleId, lessonId: r.lessonId, date: r.date, targetDate: r.targetDate, targetPeriod: r.targetPeriod, teacherId: r.teacherId, status: r.status, subjectId: r.subjectId, roomId: r.roomId, removed: r.removed });
    const overrides = [...(await loadOverrides(dates[0], dates.at(-1)!)).filter((o) => o.bundleId !== bundleId), ...revived.map(asOverride)];
    const occs = buildOccurrences(m.lessons, overrides, dates);
    const bySlot = indexBySlot(occs);
    const restored = new Set([...rows.map((r) => occKey(r.lessonId, r.date)), ...revivedKeys]);
    const errors: string[] = [];
    for (const o of occs.filter((x) => restored.has(x.key))) errors.push(...slotConflicts(bySlot.get(slotKey(o.date, o.period)) ?? [], m.names));
    if (errors.length) return { ok: false, errors: ["되돌리면 시간이 겹칩니다. 나중에 확정된 변경을 먼저 취소하세요.", ...new Set(errors)] };
  }

  await db.transaction(async (tx) => {
    await tx.update(O).set({ active: false }).where(eq(O.bundleId, bundleId));
    if (revived.length) {
      await tx.update(O).set({ active: true, replacedBy: null }).where(eq(O.replacedBy, bundleId));
      // 다시 살아난 변경의 묶음: '다시 바뀜'이었으면 반영됨으로, 남은 '다시 바뀜' 수업이 없으면 신청의 '다시 바뀜' 표시도 뗀다
      const R = schema.changeRequests;
      for (const id of new Set(revived.map((r) => r.bundleId))) {
        await tx.update(schema.changeBundles).set({ status: "confirmed" }).where(and(eq(schema.changeBundles.id, id), eq(schema.changeBundles.status, "replaced")));
        const [still] = await tx.select({ id: O.id }).from(O).where(and(eq(O.bundleId, id), isNotNull(O.replacedBy))).limit(1);
        if (!still)
          await tx
            .update(R)
            .set({ adminComment: sql`nullif(replace(replace(${R.adminComment}, ${` · ${RE_CHANGED}`}, ''), ${RE_CHANGED}, ''), '')` })
            .where(and(eq(R.bundleId, id), eq(R.status, "applied")));
      }
    }
    await tx.update(schema.changeBundles).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(schema.changeBundles.id, bundleId));
    // 교체 신청으로 반영된 변경이면 신청도 취소 상태로, 그때 기록한 복무도 지운다
    const reqs = await tx
      .update(schema.changeRequests)
      .set({ status: "cancelled", decidedBy: user.id, decidedAt: new Date() })
      .where(and(eq(schema.changeRequests.bundleId, bundleId), eq(schema.changeRequests.status, "applied")))
      .returning({ absenceBatchId: schema.changeRequests.absenceBatchId });
    for (const batchId of [bundle.absenceBatchId, ...reqs.map((r) => r.absenceBatchId)]) if (batchId) await tx.delete(schema.absences).where(eq(schema.absences.batchId, batchId));
    // 원래 자리로 돌아온 수업 시간에 남은 복무 기록도 지운다(그 시간에 수업을 하게 되므로). 이전 변경으로 돌아간 수업은 그대로
    for (const r of rows) {
      const l = lessonOf.get(r.lessonId);
      if (l && !revivedKeys.has(occKey(r.lessonId, r.date))) await clearAbsenceAt(tx, l.teacherId, r.date, l.period);
    }
  });
  const lessonTeacher = new Map(m.lessons.map((l) => [l.id, l.teacherId]));
  const teacherIds = [...rows, ...revived].flatMap((r) => [lessonTeacher.get(r.lessonId), r.teacherId]).filter((x): x is number => x != null);
  if (notify) await afterChange(dates, `취소된 교체: ${bundle.summary}`, teacherIds, revived.length ? "교체가 취소되어 그 전 교체로 돌아갔습니다" : "교체가 취소되어 원래대로 돌아갔습니다");
  return { ok: true };
}

/** 나중 교체가 다시 바꾼 교체를 먼저 취소하려 할 때 */
const LATER_FIRST = "이 교체의 수업을 나중에 다시 바꾼 교체가 있습니다. 나중 교체를 먼저 취소하세요(바뀐 기록에서 '다시 바꿈' 표시).";

async function afterChange(dates: string[], summary: string, teacherIds: number[], title: string) {
  const userIds = await usersOfTeachers(teacherIds);
  await notifyUsers(userIds, { title, body: summary, url: dates[0] ? `/timetable?date=${dates[0]}` : "/" });
}

/* ───────── 관리자 수업 편집(이 날만) ───────── */

export type LessonEdit = {
  /** 옮길 날짜·교시(원래 자리면 null) */
  targetDate: string | null;
  targetPeriod: number | null;
  teacherId: number | null;
  subjectId: number | null;
  roomId: number | null;
  status: "normal" | "self_study" | "cancel";
};

export type EditResult = { ok: true; summary: string } | { ok: false; errors: string[]; needsForce?: boolean };

/**
 * 관리자: 수업 1회(lessonId@date)를 마음대로 고친다.
 *  - 이미 바뀐 수업이면 그 수업의 이전 변경만 끄고 새로 기록(같은 묶음의 다른 수업은 그대로)
 *  - 지난 수업도 고칠 수 있다(기록 정정)
 *  - 겹침·복무·행사 등은 경고로 돌려주고, force 면 경고를 남기고 저장한다
 *  - edit 이 null 이면 원래 수업으로 되돌린다
 */
export function adminEditOccurrence(input: Parameters<typeof adminEditOccurrenceNow>[0]): Promise<EditResult> {
  return withChangeLock(() => adminEditOccurrenceNow(input));
}

async function adminEditOccurrenceNow(input: { user: SessionUser; lessonId: number; date: string; edit: LessonEdit | null; force: boolean; note: string | null; notify?: boolean }): Promise<EditResult> {
  const { user, lessonId, date } = input;
  if (user.role !== "admin") return { ok: false, errors: ["수업 편집은 관리자만 할 수 있습니다."] };
  const m = await getMaster();
  const lesson = m.lessons.find((l) => l.id === lessonId);
  if (!lesson) return { ok: false, errors: ["없는 수업입니다."] };
  const o = schema.lessonOverrides;
  const [existing] = await db.select().from(o).where(and(eq(o.lessonId, lessonId), eq(o.date, date), eq(o.active, true)));

  // 원래 값과 같은 칸은 비워 둔다(원래대로)
  const e = input.edit;
  let op: Op | null = null;
  if (e) {
    const moved = (e.targetDate && e.targetDate !== date) || (e.targetPeriod && e.targetPeriod !== lesson.period);
    const teacherId = e.status === "self_study" ? e.teacherId : e.teacherId && e.teacherId !== lesson.teacherId ? e.teacherId : null;
    const subjectId = e.subjectId && e.subjectId !== lesson.subjectId ? e.subjectId : null;
    const roomId = e.roomId && e.roomId !== lesson.roomId ? e.roomId : null;
    if (moved || teacherId || subjectId || roomId || e.status !== "normal") {
      op = {
        lessonId,
        date,
        ...(moved ? { targetDate: e.targetDate ?? date, targetPeriod: e.targetPeriod ?? lesson.period } : {}),
        teacherId,
        status: e.status,
        subjectId,
        roomId,
      };
    }
  }
  if (!op && !existing) return { ok: false, errors: ["바뀐 내용이 없습니다."] };

  const dates = [...new Set([date, op?.targetDate, existing?.targetDate].filter((d): d is string => !!d))].sort();
  const [overrides, absenceRows, events, open] = await Promise.all([
    loadOverrides(dates[0], dates.at(-1)!),
    loadAbsences(dates[0], dates.at(-1)!),
    loadEvents(dates[0], dates.at(-1)!),
    loadOpenRequests(),
  ]);
  const others = overrides.filter((x) => x.id !== existing?.id);
  const before = buildOccurrences(m.lessons, overrides, dates);
  const key = occKey(lessonId, date);

  // 검사: 관리자에게는 막지 않고 경고로
  const warnings: string[] = [];
  if (op) {
    const ctx = { lessons: m.lessons, overrides: others, absences: toEngineAbsences(absenceRows), settings: { ...m.engineSettings, allowExtraSlots: true }, names: m.names, events, gradeOf: (c: number) => m.classById.get(c)?.grade };
    warnings.push(...validateOps(ctx, [op], buildOccurrences(m.lessons, others, dates)));
    if (op.status === "normal" && op.teacherId) warnings.push(...substituteErrors([op], new Map(m.lessons.map((l) => [l.id, l.teacherId])), m.departments, (id) => m.names.teacher(id), subjectInfo(m)));
    if (op.targetDate || op.targetPeriod) warnings.push(...setMoveErrors([op], new Map(m.lessons.map((l) => [l.id, l]))));
    if (op.teacherId && m.teacherById.get(op.teacherId)?.active !== true) warnings.push(`${m.names.teacher(op.teacherId)} 선생님은 재직 해제되어 있습니다.`);
    warnings.push(...blockWarningsOf(m, events, buildOccurrences(m.lessons, others, dates), [op]));
  } else if (existing) {
    // 되돌린 뒤 원래 자리에 다른 수업이 있으면 경고
    const occs = buildOccurrences(m.lessons, others, dates);
    const back = occs.find((x) => x.key === key);
    if (back) warnings.push(...slotConflicts(indexBySlot(occs).get(slotKey(back.date, back.period)) ?? [], m.names));
  }
  const hitRequests = open.filter((r) => r.ops.some((x) => occKey(x.lessonId, x.date) === key));
  if (hitRequests.length) warnings.push(`승인을 기다리는 교체 신청 ${hitRequests.length}건에 든 수업입니다. 저장하면 그 신청은 무효가 됩니다.`);
  const uniq = [...new Set(warnings)];
  if (uniq.length && !input.force) return { ok: false, errors: uniq, needsForce: true };

  const cur = before.find((x) => x.key === key);
  const label = cur ? `${occLabel(m, cur)}(${m.names.teacher(cur.teacherId)})` : `${formatDateShort(date)} 수업`;
  const summary = op ? describeChange(m, buildOccurrences(m.lessons, others, dates), [op]).join(" / ") : `${label} → 원래 수업으로 되돌림`;

  try {
    await db.transaction(async (tx) => {
      const [b] = await tx
        .insert(schema.changeBundles)
        .values({ kind: "edit", summary, note: input.note || null, createdBy: user.id, forced: uniq.length > 0, warnings: uniq, notified: input.notify !== false })
        .returning({ id: schema.changeBundles.id });
      if (existing) {
        // 이전 변경은 끄고 '다시 바뀜'으로 잇는다(이 편집을 취소하면 다시 살아난다)
        await replacePrevious(tx, [{ lessonId, date }], b.id);
        // 원래 수업으로 되돌리면 그 시간에 적어 둔 복무도 지운다
        if (!op) await clearAbsenceAt(tx, lesson.teacherId, date, lesson.period);
      }
      if (op) {
        await tx.insert(o).values({
          bundleId: b.id,
          lessonId,
          date,
          targetDate: op.targetDate ?? null,
          targetPeriod: op.targetPeriod ?? null,
          teacherId: op.teacherId ?? null,
          status: op.status ?? "normal",
          subjectId: op.subjectId ?? null,
          roomId: op.roomId ?? null,
        });
      } else if (!existing) {
        // 바뀐 것이 없는 수업을 되돌리기: 기록만 남기는 빈 묶음
        await tx.update(schema.changeBundles).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(schema.changeBundles.id, b.id));
      }
      if (hitRequests.length) {
        await tx
          .update(schema.changeRequests)
          .set({ status: "expired", decidedAt: new Date(), decidedBy: user.id, adminComment: EXPIRED_BY_CHANGE })
          .where(and(inArray(schema.changeRequests.id, hitRequests.map((r) => r.id)), inArray(schema.changeRequests.status, ["pending", "approved"])));
      }
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, errors: ["다른 사용자가 방금 같은 수업을 변경했습니다. 새로고침 후 다시 시도하세요."] };
    throw err;
  }

  const teacherIds = [lesson.teacherId, cur?.teacherId, op?.teacherId, existing?.teacherId].filter((x): x is number => x != null);
  if (input.notify !== false) await afterChange(dates, summary, teacherIds, "관리자가 수업을 바꿨습니다");
  const lessonTeacher = new Map(m.lessons.map((l) => [l.id, l.teacherId]));
  for (const r of hitRequests) {
    await notifyUsers([r.requestedBy], { title: "교체 신청 무효", body: `관리자가 같은 수업을 먼저 바꿔 신청이 무효가 되었습니다: ${r.summary}`, url: "/requests" });
    await notifyCounterparts(r, lessonTeacher, "관리자가 같은 수업을 먼저 바꿨습니다");
  }
  return { ok: true, summary };
}

/* ───────── 관리자 '삭제'(이 날 이 교시만) ───────── */

/**
 * 관리자: 수업 여러 개(lessonId@원래 날짜)를 그 날만 지운다(결강처럼 수업이 없고, 칸에는 아무것도 적지 않음).
 *  - 이미 바뀐 수업이면 이전 변경을 끄고 새로 기록(수업 편집과 같은 방식)
 *  - 한 묶음으로 바뀐 기록에 남아 [취소]로 되살릴 수 있다
 *  - 그 수업이 든 진행 중 교체 신청은 무효
 */
export function removeLessons(input: Parameters<typeof removeLessonsNow>[0]): Promise<EditResult> {
  return withChangeLock(() => removeLessonsNow(input));
}

async function removeLessonsNow(input: { user: SessionUser; targets: { lessonId: number; date: string }[]; note: string | null; notify?: boolean }): Promise<EditResult> {
  const { user } = input;
  if (user.role !== "admin") return { ok: false, errors: ["삭제는 관리자만 할 수 있습니다."] };
  const targets = [...new Map(input.targets.map((t) => [occKey(t.lessonId, t.date), t])).values()];
  if (!targets.length) return { ok: false, errors: ["지울 수업이 없습니다."] };
  const m = await getMaster();
  const lessonById = new Map(m.lessons.map((l) => [l.id, l]));
  if (targets.some((t) => !lessonById.has(t.lessonId))) return { ok: false, errors: ["없는 수업입니다."] };
  const o = schema.lessonOverrides;
  const existing = await db
    .select()
    .from(o)
    .where(and(eq(o.active, true), inArray(o.lessonId, targets.map((t) => t.lessonId)), inArray(o.date, targets.map((t) => t.date))));
  const keys = new Set(targets.map((t) => occKey(t.lessonId, t.date)));
  const old = existing.filter((x) => keys.has(occKey(x.lessonId, x.date)));

  const dateSet = new Set<string>(targets.map((t) => t.date));
  for (const x of old) if (x.targetDate) dateSet.add(x.targetDate);
  const dates = [...dateSet].sort();
  const before = buildOccurrences(m.lessons, await loadOverrides(dates[0], dates.at(-1)!), dates);
  const ops: Op[] = targets.map((t) => ({ lessonId: t.lessonId, date: t.date, status: "cancel", removed: true }));
  const summary = describeChange(m, before, ops).join(" / ");
  const open = await loadOpenRequests();
  const hitRequests = open.filter((r) => r.ops.some((x) => keys.has(occKey(x.lessonId, x.date))));

  try {
    await db.transaction(async (tx) => {
      const [b] = await tx
        .insert(schema.changeBundles)
        .values({ kind: "cancel", summary, note: input.note || null, createdBy: user.id, notified: input.notify !== false })
        .returning({ id: schema.changeBundles.id });
      // 이미 바뀐 수업: 이전 변경을 끄고 '다시 바뀜'으로 잇는다
      if (old.length) await replacePrevious(tx, targets, b.id);
      await tx.insert(o).values(targets.map((t) => ({ bundleId: b.id, lessonId: t.lessonId, date: t.date, status: "cancel" as const, removed: true })));
      if (hitRequests.length) {
        await tx
          .update(schema.changeRequests)
          .set({ status: "expired", decidedAt: new Date(), decidedBy: user.id, adminComment: "관리자가 그 수업을 지워 신청이 무효가 되었습니다." })
          .where(and(inArray(schema.changeRequests.id, hitRequests.map((r) => r.id)), inArray(schema.changeRequests.status, ["pending", "approved"])));
      }
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, errors: ["다른 사용자가 방금 같은 수업을 변경했습니다. 새로고침 후 다시 시도하세요."] };
    throw err;
  }
  const teacherIds = before.filter((x) => keys.has(x.key)).flatMap((x) => [x.teacherId, x.origTeacherId]).filter((x): x is number => x != null);
  if (input.notify !== false) await afterChange(dates, summary, teacherIds, "관리자가 수업을 지웠습니다");
  const lessonTeacher = new Map(m.lessons.map((l) => [l.id, l.teacherId]));
  for (const r of hitRequests) {
    await notifyUsers([r.requestedBy], { title: "교체 신청 무효", body: `관리자가 같은 수업을 지워 신청이 무효가 되었습니다: ${r.summary}`, url: "/requests" });
    await notifyCounterparts(r, lessonTeacher, "관리자가 그 수업을 지웠습니다");
  }
  return { ok: true, summary };
}
