import { applyOps, teacherDayStats, validateOps, type ValidationContext } from "./effective";
import { canCoverDept } from "./departments";
import { formatDateShort } from "./dates";
import { isFixedSet } from "./sets";
import { occKey, type BaseLesson, type EngineSettings, type Occurrence, type Op, type Override } from "./types";

/**
 * 교사 교체 신청의 권한·형식 규칙. 시간 충돌 같은 시간표 조건은 validateOps 가 따로 검사한다.
 * @param target 신청 대상 수업(현재 실제 시간표 기준)
 */
export function requestRuleErrors(target: Occurrence | undefined, ops: Op[], teacherId: number | null): string[] {
  if (!teacherId) return ["교사 계정만 교체를 신청할 수 있습니다."];
  if (!target) return ["대상 수업을 찾을 수 없습니다."];
  if (target.teacherId !== teacherId) return ["본인 수업만 교체를 신청할 수 있습니다."];
  const errors: string[] = [];
  if (!ops.some((op) => op.lessonId === target.lessonId && op.date === target.origDate)) errors.push("신청 내용에 대상 수업이 들어 있지 않습니다.");
  if (ops.some((op) => op.status === "cancel")) errors.push("결강은 신청할 수 없습니다.");
  return errors;
}

/**
 * 대강은 그 수업 과목의 교과 선생님만 맡을 수 있다(사회 쪽끼리·과학 쪽끼리는 서로 됨)(과목을 바꾸면 바꾼 과목의 교과). 그 밖에는 자습으로 처리한다.
 * 과목의 교과를 알 수 없으면 원래 선생님의 교과로 본다. 자습은 어느 선생님이든 맡을 수 있다.
 * @param subject 수업별 과목·과목의 교과·과목 이름(없으면 원래 선생님 교과로만 본다)
 */
export function substituteErrors(
  ops: Op[],
  lessonTeacher: Map<number, number>,
  departments: Map<number, string | null>,
  teacherName: (id: number) => string,
  subject?: { ofLesson: Map<number, number>; dept: Map<number, string>; name: (id: number) => string },
): string[] {
  const errors: string[] = [];
  for (const op of ops) {
    if (op.teacherId == null || op.status === "self_study" || op.status === "cancel") continue;
    const orig = lessonTeacher.get(op.lessonId);
    if (orig == null || (op.teacherId === orig && op.subjectId == null)) continue;
    const sid = op.subjectId ?? subject?.ofLesson.get(op.lessonId);
    const want = (sid != null ? subject?.dept.get(sid) : undefined) ?? departments.get(orig) ?? null;
    const have = departments.get(op.teacherId) ?? null;
    if (!canCoverDept(want, have)) {
      const what = sid != null && subject ? `${subject.name(sid)}(${want ?? "교과 모름"})` : `${teacherName(orig)} 선생님 교과`;
      errors.push(`${teacherName(op.teacherId)} 선생님은 ${what} 교과가 아니어서 대강할 수 없습니다. 자습으로 처리하세요.`);
    }
  }
  return errors;
}

/* ───────── 승인 대기 중인 신청(겹침 방지) ───────── */

/**
 * 복무를 기록할 칸: 그 선생님 수업이 빠져나가(옮김·대강·자습) 그 시간에 본인 수업이 남지 않는 칸 모두.
 */
export function absenceSlots(before: Occurrence[], ops: Op[], lessons: Map<number, BaseLesson>, teacherId: number): { date: string; period: number }[] {
  const after = applyOps(before, ops, lessons).occs;
  const out: { date: string; period: number }[] = [];
  for (const op of ops) {
    const o = before.find((x) => x.lessonId === op.lessonId && x.origDate === op.date);
    if (!o || o.teacherId !== teacherId) continue;
    const stays = after.some((x) => x.teacherId === teacherId && x.status !== "cancel" && x.date === o.date && x.period === o.period);
    if (!stays && !out.some((s) => s.date === o.date && s.period === o.period)) out.push({ date: o.date, period: o.period });
  }
  return out;
}

/**
 * 막지는 않지만 알려 줄 것: 이 교체로 하루 수업 수·연속 수업 수가 기준(관리 설정)을 넘게 되는 선생님.
 * 이미 넘어 있던 것이 더 늘지 않으면 적지 않는다.
 */
export function loadWarnings(before: Occurrence[], ops: Op[], lessons: Map<number, BaseLesson>, settings: Pick<EngineSettings, "maxDailyLessons" | "maxConsecutiveLessons">, teacherName: (id: number) => string): string[] {
  const { occs: after, changed } = applyOps(before, ops, lessons);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of changed) {
    if (o.teacherId == null || o.status === "cancel") continue;
    const key = `${o.teacherId}@${o.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const [b, a] = [teacherDayStats(before, o.teacherId, o.date), teacherDayStats(after, o.teacherId, o.date)];
    if (a.count > settings.maxDailyLessons && a.count > b.count) out.push(`${teacherName(o.teacherId)} 선생님 ${formatDateShort(o.date)} 수업 ${a.count}시간(기준 ${settings.maxDailyLessons}시간)`);
    if (a.maxRun > settings.maxConsecutiveLessons && a.maxRun > b.maxRun) out.push(`${teacherName(o.teacherId)} 선생님 ${formatDateShort(o.date)} ${a.maxRun}시간 연속 수업(기준 ${settings.maxConsecutiveLessons}시간)`);
  }
  return out;
}

export const PENDING_LOCK_MESSAGE = "변경 승인을 기다리는 수업이어서 교체가 불가합니다.";
export const PENDING_SLOT_MESSAGE = "승인을 기다리는 다른 교체와 시간이 겹쳐 교체가 불가합니다.";

/** 진행 중(승인 대기·승인됨, 알림 전) 신청 */
export type OpenRequest = { id: number; ops: Op[] };

/**
 * 진행 중 신청의 변경을 이미 확정된 것처럼 본 가상 변경 목록.
 * 검사할 때 기존 변경과 함께 넘기면, 신청이 잡아 둔 수업·시간을 다른 교체가 쓰지 못한다.
 */
export function pendingOverrides(reqs: OpenRequest[]): Override[] {
  return reqs.flatMap((r, ri) =>
    r.ops.map((op, i) => ({
      id: -(ri * 1000 + i + 1),
      bundleId: -r.id,
      lessonId: op.lessonId,
      date: op.date,
      targetDate: op.targetDate ?? null,
      targetPeriod: op.targetPeriod ?? null,
      teacherId: op.teacherId ?? null,
      status: op.status ?? "normal",
    })),
  );
}

/** 진행 중 신청에 들어 있는 수업 1회(lessonId@date) → 신청 id */
export function pendingKeys(reqs: OpenRequest[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of reqs) for (const op of r.ops) m.set(occKey(op.lessonId, op.date), r.id);
  return m;
}

/** 새 변경이 진행 중 신청의 수업을 건드리면 오류 */
export function pendingLockErrors(ops: Op[], reqs: OpenRequest[], label?: (op: Op) => string): string[] {
  const keys = pendingKeys(reqs);
  const hit = ops.filter((op) => keys.has(occKey(op.lessonId, op.date)));
  if (!hit.length) return [];
  return [label ? `${PENDING_LOCK_MESSAGE} (${hit.map(label).join(", ")})` : PENDING_LOCK_MESSAGE];
}

/**
 * 진행 중 신청이 있을 때의 검사. 신청이 승인되든 반려되든 겹치지 않아야 한다:
 * 지금 확정된 시간표와, 진행 중 신청이 모두 확정된다고 본 시간표 둘 다에서 문제가 없어야 통과.
 * @param ctx 확정된 변경만 담은 검사 조건
 */
export function validateWithPending(ctx: ValidationContext, ops: Op[], pending: OpenRequest[]): string[] {
  const locked = pendingLockErrors(ops, pending);
  if (locked.length) return locked;
  const confirmed = validateOps(ctx, ops);
  if (!pending.length) return confirmed;
  const projected = validateOps({ ...ctx, overrides: [...ctx.overrides, ...pendingOverrides(pending)] }, ops);
  if (!confirmed.length && !projected.length) return [];
  if (confirmed.length && projected.length) return confirmed;
  return [PENDING_SLOT_MESSAGE, ...confirmed, ...projected];
}

/**
 * 세트수업(여러 반이 나뉘어 듣는 이동수업 묶음)은 시간을 옮기지 않는다: 대강·자습만 가능.
 * 한 반의 코티칭·함께수업 묶음은 함께 옮길 수 있다.
 */
export function setMoveErrors(ops: Op[], lessons: Map<number, { groupName: string | null; classIds: number[] }>): string[] {
  const moved = ops.filter((op) => {
    const l = lessons.get(op.lessonId);
    return (op.targetDate || op.targetPeriod) && l && isFixedSet(l);
  });
  return moved.length ? [`세트수업(${[...new Set(moved.map((op) => lessons.get(op.lessonId)!.groupName))].join(", ")})은 시간을 옮길 수 없습니다(대강·자습만 가능).`] : [];
}

/* ───────── 신청 범위·기한 ───────── */

/**
 * 교사 신청에 넣을 수 있는 변경의 범위.
 *  - 아무것도 바꾸지 않는 줄은 받지 않는다
 *  - 대강·자습(시간을 옮기지 않는 변경)은 다른 선생님 수업도 된다(신청에 본인 수업이 하나 이상 있어야 하는 것은 따로 검사)
 *  - 다른 선생님 수업은 본인 수업과 자리가 이어질 때만(맞바꾸기·돌려 바꾸기·함께 움직이는 코티칭):
 *    그 수업의 지금 자리나 옮겨 갈 자리가, 본인 수업에서 시작해 이어지는 자리 중 하나여야 한다
 * @param occOf 지금 실제 시간표에서 그 수업 1회
 */
/** 교사 신청에 원래대로 되돌리는(아무것도 바꾸지 않는) 수업이 들어 있을 때. 확정된 교체 취소는 관리자만 한다 */
export const REVERT_REQUEST_MESSAGE = "이미 확정된 교체·대강을 원래대로 돌리는 것은 신청할 수 없습니다. 관리자에게 그 교체를 취소해 달라고 부탁하세요.";

/**
 * 이 변경이 지금 시간표에서 무언가를 바꾸는지(옮김·대강·과목·자습·결강).
 * 지금 자리 그대로 두고 담당만 원래대로 하는 것, '원래대로 되돌림'은 바꾸지 않는 것으로 본다.
 * @param o 지금 실제 시간표에서 그 수업 1회
 */
export function opChangesSomething(op: Op, o: Pick<Occurrence, "date" | "period">): boolean {
  const moved = (op.targetDate != null || op.targetPeriod != null) && ((op.targetDate ?? o.date) !== o.date || (op.targetPeriod ?? o.period) !== o.period);
  return moved || op.teacherId != null || op.subjectId != null || (op.status != null && op.status !== "normal");
}

export function requestScopeErrors(ops: Op[], occOf: (lessonId: number, date: string) => Pick<Occurrence, "date" | "period" | "teacherId"> | undefined, teacherId: number): string[] {
  const errors: string[] = [];
  const nodes = ops.map((op) => {
    const o = occOf(op.lessonId, op.date);
    const moved = !!o && (op.targetDate != null || op.targetPeriod != null) && ((op.targetDate ?? o.date) !== o.date || (op.targetPeriod ?? o.period) !== o.period);
    const slots = o ? [`${o.date}#${o.period}`, ...(moved ? [`${op.targetDate ?? o.date}#${op.targetPeriod ?? o.period}`] : [])] : [];
    const changes = !!o && opChangesSomething(op, o);
    return { o, moved, slots, changes, own: o?.teacherId === teacherId };
  });
  if (nodes.some((n) => !n.o)) return ["신청 내용에 없는 수업이 들어 있습니다. 새로고침 후 다시 해 주세요."];
  if (nodes.some((n) => !n.changes)) errors.push(REVERT_REQUEST_MESSAGE);
  // 본인 수업에서 시작해 자리가 이어지는 수업만
  const reached = new Set<number>();
  const seen = new Set<string>();
  const queue = nodes.flatMap((n, i) => (n.own ? [i] : []));
  while (queue.length) {
    const i = queue.pop()!;
    if (reached.has(i)) continue;
    reached.add(i);
    for (const s of nodes[i].slots) {
      if (seen.has(s)) continue;
      seen.add(s);
      nodes.forEach((n, j) => !reached.has(j) && n.slots.includes(s) && queue.push(j));
    }
  }
  if (nodes.some((n, i) => n.moved && !reached.has(i))) errors.push("본인 수업 교체와 이어지지 않는 다른 선생님 수업이 들어 있습니다.");
  return errors;
}

/**
 * 수업 시간이 이미 지나 더는 반영할 수 없는 신청인지(옮기는 수업의 지금 시간이나 옮겨 갈 시간이 지남)
 * @param curOf 이미 바뀐(옮겨진) 수업의 지금 자리. 없으면 원래 자리
 */
export function isPastRequest(ops: Op[], periodOf: (lessonId: number) => number | undefined, now: { date: string; period: number }, curOf?: (op: Op) => { date: string; period: number } | undefined): boolean {
  const past = (date: string, period: number) => date < now.date || (date === now.date && period < now.period);
  return ops.some((op) => {
    const p = periodOf(op.lessonId);
    if (p == null) return false;
    const cur = curOf?.(op) ?? { date: op.date, period: p };
    return past(cur.date, cur.period) || ((op.targetDate != null || op.targetPeriod != null) && past(op.targetDate ?? op.date, op.targetPeriod ?? p));
  });
}
