import { absenceAt, applyOps, buildOccurrences, type ValidationContext } from "./effective";
import { opChangesSomething, PENDING_LOCK_MESSAGE, pendingKeys, pendingOverrides, REVERT_REQUEST_MESSAGE, validateWithPending, type OpenRequest } from "./requests";
import { isFixedSet, setMembersOf } from "./sets";
import { occKey, type BaseLesson, type Occurrence, type Op } from "./types";

/**
 * 교체 화면(여러 주 펼쳐 놓고 칸을 눌러 교환)의 계산.
 * 화면에서 바로 색칠·검사하고, 신청·확정할 때 서버가 같은 규칙으로 다시 검사한다.
 */

export interface BoardContext extends ValidationContext {
  /** 화면에 펼친 날짜들(월~금) */
  dates: string[];
  /** 진행 중(승인 대기·승인됨) 신청: 그 수업은 잠기고, 그 변경은 확정된 것처럼 본다 */
  pending: OpenRequest[];
  /** 교사 신청 화면: 확정된 변경을 원래대로 돌리는 것은 신청에 넣을 수 없다(관리자만 취소) */
  request?: boolean;
}

/** 작성 중인 교체: 수업 1회(key) → 변경 */
export type Draft = Record<string, Op>;

export type SlotVerdict =
  /** 바로 교환·이동 가능 */
  | { kind: "ok"; ops: Op[]; mode: "swap" | "move" }
  /** 상대 선생님이 그 시간에 다른 수업이 있어 한 번 더 옮겨야 함(1:1:1 등) */
  | { kind: "chain"; ops: Op[]; mode: "swap" | "move"; reasons: string[] }
  | { kind: "blocked"; reasons: string[] };

const TEACHER_OVERLAP = /선생님이 같은 시간에 수업 \d+개/;

/** 진행 중 신청까지 반영한 시간표(작성 중 교체는 빼고) */
export function boardBase(ctx: BoardContext): { occs: Occurrence[]; ctx: BoardContext } {
  const overrides = [...ctx.overrides, ...pendingOverrides(ctx.pending)];
  const projected = { ...ctx, overrides };
  return { occs: buildOccurrences(ctx.lessons, overrides, ctx.dates), ctx: projected };
}

/** 작성 중 교체를 반영한 시간표 */
export function applyDraft(base: Occurrence[], draft: Draft, lessons: BaseLesson[]): Occurrence[] {
  const ops = Object.values(draft);
  if (!ops.length) return base;
  return applyOps(base, ops, new Map(lessons.map((l) => [l.id, l]))).occs;
}

export const isPast = (o: { date: string; period: number }, now?: { date: string; period: number }) =>
  !!now && (o.date < now.date || (o.date === now.date && o.period < now.period));

/** 세트수업(여러 반 이동수업 묶음)은 시간을 옮기지 않는다: 대강·자습만 */
export const SET_MOVE_MESSAGE = "세트수업은 시간을 옮길 수 없습니다. 오른쪽 클릭으로 대강·자습을 하세요.";

/** 이 수업을 다른 시간으로 옮길 수 없는 이유(없으면 null): lockReason + 세트수업 */
export function moveLockReason(o: Occurrence, ctx: BoardContext, draft: Draft): string | null {
  return lockReason(o, ctx, draft) ?? (isFixedSet(o) ? SET_MOVE_MESSAGE : null);
}

/** 이 수업을 교체 대상으로 고를 수 없는 이유(없으면 null) */
export function lockReason(o: Occurrence, ctx: BoardContext, draft: Draft): string | null {
  if (draft[o.key]) return null; // 작성 중인 교체에 이미 들어 있는 수업은 다시 옮길 수 있다
  if (pendingKeys(ctx.pending).has(o.key)) return PENDING_LOCK_MESSAGE;
  if (o.eventOff) return `'${o.eventOff}' 행사로 수업이 없는 시간입니다.`;
  if (o.status !== "normal") return "자습·결강으로 바뀐 수업은 옮길 수 없습니다.";
  if (isPast(o, ctx.now)) return "이미 지난 수업입니다.";
  return null;
}

/**
 * 관리자 수업 편집을 열 수 없는 이유(없으면 null). 지난 수업(기록 정정)·자습으로 바뀐 수업도 고칠 수 있고,
 * 승인을 기다리는 신청에 든 수업과 행사로 수업이 없는 시간만 막는다.
 */
export function adminEditLockReason(o: Occurrence, ctx: BoardContext, draft: Draft): string | null {
  if (draft[o.key]) return null;
  if (pendingKeys(ctx.pending).has(o.key)) return PENDING_LOCK_MESSAGE;
  if (o.eventOff) return `'${o.eventOff}' 행사로 수업이 없는 시간입니다.`;
  return null;
}

/** 확정된 변경이 있는 수업(작성 중 변경을 얹었어도) */
export const hasConfirmedChange = (o: Occurrence) => (o.overrideId != null && o.overrideId > 0) || !!o.hadOverride;

/** 이 수업에 이미 붙어 있는 대강·자습·과목 바꾸기(옮길 때 따라간다): 작성 중 변경이 있으면 그것, 없으면 확정된 변경 */
function carriedCover(o: Occurrence, draft: Draft): Pick<Op, "teacherId" | "status" | "subjectId" | "roomId"> {
  const prev = draft[o.key];
  if (prev) return { teacherId: prev.teacherId ?? null, ...(prev.status === "self_study" ? { status: "self_study" as const } : {}), ...(prev.subjectId != null ? { subjectId: prev.subjectId } : {}), ...(prev.roomId != null ? { roomId: prev.roomId } : {}) };
  if (!hasConfirmedChange(o)) return { teacherId: null };
  return {
    teacherId: o.status === "self_study" ? o.teacherId : o.substituted ? o.teacherId : null,
    ...(o.status === "self_study" ? { status: "self_study" as const } : {}),
    ...(o.edited ? { subjectId: o.subjectId, roomId: o.roomId } : {}),
  };
}

/**
 * 수업 group 을 (date, period) 로 옮기는 변경. 원래 자리로 돌아가면 변경을 지운다(null).
 * 이미 바뀐 수업이 원래 자리로 돌아가면 '원래대로 되돌림' 변경({lessonId, date})이 된다.
 */
function moveOps(group: Occurrence[], date: string, period: number, draft: Draft): { key: string; op: Op | null }[] {
  return group.map((o) => {
    const back = date === o.origDate && period === o.origPeriod;
    const cover = carriedCover(o, draft);
    const plain = cover.teacherId == null && !cover.status && cover.subjectId == null && cover.roomId == null;
    if (back && plain) return { key: o.key, op: hasConfirmedChange(o) ? { lessonId: o.lessonId, date: o.origDate } : null };
    return { key: o.key, op: { lessonId: o.lessonId, date: o.origDate, ...(back ? {} : { targetDate: date, targetPeriod: period }), ...cover, teacherId: cover.teacherId ?? null } };
  });
}

/**
 * 대강·자습(과목/교사 수정): 수업 1회의 과목·담당을 바꾼다. 옮겨 둔 시간은 그대로 둔다.
 * mode "substitute" 는 teacherId 선생님이 subject 과목을 가르침(subject.id 가 원래 과목이면 과목은 그대로),
 * "self_study" 는 자습(teacherId 선생님이 들어감, null 이면 선생님 없음), "restore" 는 원래 선생님 수업으로 되돌린다.
 */
export function coverChange(
  o: Occurrence,
  draft: Draft,
  mode: "substitute" | "self_study" | "restore",
  teacherId: number | null,
  subject?: { id: number; origId: number },
  /** 관리자 수업 편집: 그날 특별실(origId 는 기본 시간표의 특별실, null 은 교실) */
  room?: { id: number | null; origId: number | null },
): { key: string; op: Op | null } {
  const prev = draft[o.key];
  // 옮겨 둔 시간은 그대로: 작성 중 변경이 있으면 그것, 없으면 확정된 변경(이미 옮겨진 수업)
  const moved = prev
    ? prev.targetDate || prev.targetPeriod
      ? { targetDate: prev.targetDate, targetPeriod: prev.targetPeriod }
      : {}
    : hasConfirmedChange(o) && o.moved
      ? { targetDate: o.date, targetPeriod: o.period }
      : {};
  const subjectId = mode === "substitute" && subject && subject.id !== subject.origId ? subject.id : null;
  const roomId = mode !== "restore" && room && room.id !== room.origId ? room.id : null;
  if (mode === "restore" || (mode === "substitute" && teacherId === o.origTeacherId && subjectId == null && roomId == null)) {
    if (Object.keys(moved).length) return { key: o.key, op: { lessonId: o.lessonId, date: o.origDate, ...moved, teacherId: null } };
    // 이미 바뀐 수업을 원래 선생님으로: 원래대로 되돌림
    return { key: o.key, op: hasConfirmedChange(o) ? { lessonId: o.lessonId, date: o.origDate } : null };
  }
  return {
    key: o.key,
    op: { lessonId: o.lessonId, date: o.origDate, ...moved, teacherId, ...(subjectId != null ? { subjectId } : {}), ...(roomId != null ? { roomId } : {}), ...(mode === "self_study" ? { status: "self_study" as const } : {}) },
  };
}

/** 그 시간에 수업·복무가 없는 교사 */
export function freeTeachers(cur: Occurrence[], ctx: BoardContext, teacherIds: number[], date: string, period: number): number[] {
  const busy = new Set(cur.filter((o) => o.date === date && o.period === period && o.status !== "cancel" && o.teacherId != null).map((o) => o.teacherId!));
  return teacherIds.filter((t) => !busy.has(t) && !absenceAt(ctx.absences, t, date, period));
}

/** 그날 교사의 수업 수 */
export function dayCount(cur: Occurrence[], teacherId: number, date: string): number {
  return new Set(cur.filter((o) => o.teacherId === teacherId && o.date === date && o.status !== "cancel").map((o) => o.period)).size;
}

export function mergeDraft(draft: Draft, changes: { key: string; op: Op | null }[]): Draft {
  const next = { ...draft };
  for (const c of changes) {
    if (c.op) next[c.key] = c.op;
    else delete next[c.key];
  }
  return next;
}

/** 작성 중 교체 전체를 검사한다(진행 중 신청이 승인되든 반려되든 겹치지 않아야 함). ctx 는 boardBase 가 돌려준 것. */
export function draftErrors(ctx: BoardContext, draft: Draft): string[] {
  const ops = Object.values(draft);
  if (!ops.length) return [];
  // boardBase 의 ctx 에는 진행 중 신청의 가상 변경(id < 0)이 섞여 있으므로 확정된 것만 남긴다
  return validateWithPending({ ...ctx, overrides: ctx.overrides.filter((o) => o.id > 0) }, ops, ctx.pending);
}

/**
 * 교사 신청에 넣을 수 없는, 확정된 변경을 원래대로 돌리는 수업이 작성 중 교체에 있으면 그 안내(서버 requestScopeErrors 와 같은 판정).
 * @param base 작성 중 교체를 반영하기 전 시간표(boardBase)
 */
export function requestRevertErrors(base: Occurrence[], draft: Draft): string[] {
  const byKey = new Map(base.map((o) => [o.key, o]));
  return Object.entries(draft).some(([key, op]) => {
    const o = byKey.get(key);
    return !!o && !opChangesSomething(op, o);
  })
    ? [REVERT_REQUEST_MESSAGE]
    : [];
}

/**
 * 고른 수업(source, 세트면 세트 전체)을 (date, period) 칸으로 보낼 때의 결과.
 * 그 칸에 같은 반 수업이 있으면 맞바꾸고(1:1), 비어 있으면 옮긴다.
 * @param cur 작성 중 교체까지 반영한 시간표
 */
export function evaluateSlot(base: Occurrence[], cur: Occurrence[], ctx: BoardContext, draft: Draft, source: Occurrence[], date: string, period: number): SlotVerdict {
  const s0 = source[0];
  if (date === s0.date && period === s0.period) return { kind: "blocked", reasons: ["지금 자리입니다."] };
  if (isPast({ date, period }, ctx.now)) return { kind: "blocked", reasons: ["이미 지난 시간입니다."] };
  const other = slotOthers(cur, source, date, period);
  const ids = (g: Occurrence[]) => [...new Set(g.map((o) => o.lessonId))].sort().join(",");
  if (other.length && ids(other) === ids(source)) return { kind: "blocked", reasons: ["다른 주의 같은 수업이라 바꿔도 달라지지 않습니다."] };
  // 같은 선생님·과목·반 수업끼리(예: 내 1-3 국어 ↔ 내 1-3 국어) 바꿔도 달라지는 것이 없다
  const sig = (g: Occurrence[]) => g.map((o) => `${o.teacherId}:${o.subjectId}:${[...o.classIds].sort((a, b) => a - b).join(",")}`).sort().join("|");
  if (other.length && sig(other) === sig(source)) return { kind: "blocked", reasons: ["같은 선생님·같은 과목 수업이라 바꿔도 달라지지 않습니다."] };
  for (const o of other) {
    const why = moveLockReason(o, ctx, draft);
    if (why) return { kind: "blocked", reasons: [`그 시간 수업: ${why}`] };
  }
  const changes = slotChanges(cur, draft, source, date, period);
  const next = mergeDraft(draft, changes);
  const ops = changes.map((c) => c.op).filter((x): x is Op => !!x);
  const mode = other.length ? "swap" : "move";
  if (ctx.request) {
    const revert = requestRevertErrors(base, next);
    if (revert.length) return { kind: "blocked", reasons: revert };
  }
  const errors = draftErrors(ctx, next);
  if (!errors.length) return { kind: "ok", ops, mode };
  // 진행 중 신청이 그 시간을 쓰는 경우 등은 막고, 교사 시간 겹침만 남으면 이어서 옮길 수 있는 노랑 칸
  if (errors.every((e) => TEACHER_OVERLAP.test(e))) return { kind: "chain", ops, mode, reasons: errors };
  return { kind: "blocked", reasons: errors };
}

/** 그 칸에 있는 같은 반 수업(세트면 세트 전체): 맞바꿀 상대 */
function slotOthers(cur: Occurrence[], source: Occurrence[], date: string, period: number): Occurrence[] {
  const classes = new Set(source.flatMap((o) => o.classIds));
  const atSlot = cur.filter((o) => o.date === date && o.period === period && o.status !== "cancel" && o.classIds.some((c) => classes.has(c)));
  return [...new Map(atSlot.flatMap((o) => setMembersOf(cur, o)).map((o) => [o.key, o])).values()];
}

/**
 * 고른 수업(source)을 (date, period) 칸으로 보낼 때 맞바뀌는 상대 수업들(같은 반, 세트면 세트 전체).
 * 비어 있으면 그 반이 빈 시간이라 옮기기만 한다. 화면 칸에 "↔ 누구 과목"을 적을 때 쓴다.
 */
export function swapPartners(cur: Occurrence[], source: Occurrence[], date: string, period: number): Occurrence[] {
  return slotOthers(cur, source, date, period);
}

/** 칸을 골랐을 때 작성 중 교체에 넣을 변경(원래 자리로 돌아가는 수업은 변경을 지운다) */
export function slotChanges(cur: Occurrence[], draft: Draft, source: Occurrence[], date: string, period: number): { key: string; op: Op | null }[] {
  const s0 = source[0];
  return [...moveOps(source, date, period, draft), ...moveOps(slotOthers(cur, source, date, period), s0.date, s0.period, draft)];
}

/**
 * 작성 중 교체로 생긴 교사 시간 겹침: 겹친 시간에 원래 있던(아직 안 옮긴) 수업들.
 * 이 수업을 다른 시간으로 옮기면 1:1:1 교환이 완성된다.
 */
export function needsMove(cur: Occurrence[], draft: Draft): Occurrence[] {
  const out = new Map<string, Occurrence>();
  for (const [, x] of overlapPairs(cur, draft)) out.set(x.key, x);
  return [...out.values()];
}

/**
 * 작성 중 교체로 생긴 교사 시간 겹침을 [옮긴 수업, 그 시간에 원래 있던 수업] 짝으로.
 * "여러 번 바꾸기" 안내에서 어느 수업을 이어서 옮길지 고를 때 쓴다.
 */
export function overlapPairs(cur: Occurrence[], draft: Draft): [Occurrence, Occurrence][] {
  const out: [Occurrence, Occurrence][] = [];
  for (const o of cur) {
    if (!draft[o.key] || o.teacherId == null || o.status === "cancel") continue;
    for (const x of cur) {
      if (x.key === o.key || x.teacherId !== o.teacherId || x.date !== o.date || x.period !== o.period || x.status === "cancel") continue;
      if (x.groupName && x.groupName === o.groupName) continue;
      if (draft[x.key]) continue;
      out.push([o, x]);
    }
  }
  return out;
}

/** 교체 종류: 1건이면 이동, 교사 3명 이상 얽히면 순환 교체 */
export function draftKind(base: Occurrence[], draft: Draft): "move" | "swap" | "cycle" | "substitute" | "self_study" {
  const ops = Object.values(draft);
  const moves = ops.filter((op) => op.targetDate || op.targetPeriod);
  if (!moves.length) return ops.some((op) => op.status === "self_study") ? "self_study" : "substitute";
  if (moves.length <= 1) return "move";
  const keys = new Set(Object.keys(draft));
  const teachers = new Set(base.filter((o) => keys.has(o.key)).map((o) => o.teacherId));
  return teachers.size > 2 ? "cycle" : "swap";
}

/** 교체 화면 "주 고르기": 3주 · 6주 · 9주 보기. 한 줄에 3주씩 놓는다 */
export const BOARD_WEEK_CHOICES = [3, 6, 9];
export const WEEKS_PER_ROW = 3;
/** 교체 화면에서 펼칠 수 있는 주(최대) */
export const MAX_BOARD_WEEKS = 9;

export { occKey };

/**
 * "정리하기": 작성 중 교체를 결과 시간표는 그대로 두고 가장 적은 변경으로 줄인다.
 * 같은 선생님·과목·반 수업은 서로 바꿔 써도 결과가 같으므로, 각 수업은 될 수 있으면
 * 제자리에 두고 꼭 필요한 수업만 옮긴다(대강·자습 표시는 바뀐 뒤 그 자리의 수업이 이어받는다).
 * 예) 3자 순환 중 두 수업이 같은 수업이면 1:1 맞교환으로, 옮겼다 되돌린 수업은 변경에서 빠진다.
 * @param base 작성 중 교체를 반영하기 전 시간표(boardBase)
 */
export function simplifyDraft(base: Occurrence[], draft: Draft, lessons: BaseLesson[]): Draft {
  const keys = Object.keys(draft);
  if (!keys.length) return draft;
  const baseByKey = new Map(base.map((o) => [o.key, o]));
  const after = new Map(applyDraft(base, draft, lessons).map((o) => [o.key, o]));
  const sig = (o: Occurrence) => `${o.teacherId}:${o.subjectId}:${[...o.classIds].sort((a, b) => a - b).join(",")}:${o.groupName ?? ""}`;

  type Item = { date: string; period: number; teacherId: number | null; status?: "self_study" };
  type Who = { key: string; b: Occurrence };
  const items = new Map<string, Item[]>(); // 같은 수업(sig)별: 바뀐 뒤 자리들
  const who = new Map<string, Who[]>(); // 같은 수업(sig)별: 관련 수업들
  for (const k of keys) {
    const b = baseByKey.get(k);
    const a = after.get(k);
    if (!b || !a) return draft; // 펼친 범위 밖 등: 손대지 않는다
    const op = draft[k];
    const g = sig(b);
    items.set(g, [...(items.get(g) ?? []), { date: a.date, period: a.period, teacherId: op.teacherId ?? null, ...(op.status === "self_study" ? { status: "self_study" as const } : {}) }]);
    who.set(g, [...(who.get(g) ?? []), { key: k, b }]);
  }

  const next: Draft = {};
  for (const [g, list] of who) {
    const free = [...items.get(g)!];
    const take = (pred: (it: Item) => boolean) => {
      const i = free.findIndex(pred);
      return i >= 0 ? free.splice(i, 1)[0] : undefined;
    };
    const plan = new Map<string, Item>();
    // 1) 바뀐 뒤에도 같은 수업이 제자리에 있으면 그대로 둔다
    for (const w of list) {
      const it = take((x) => x.date === w.b.date && x.period === w.b.period);
      if (it) plan.set(w.key, it);
    }
    // 2) 나머지는 남은 자리로
    for (const w of list) if (!plan.has(w.key)) plan.set(w.key, take(() => true)!);
    for (const w of list) {
      const it = plan.get(w.key)!;
      if (hasConfirmedChange(w.b)) {
        // 이미 바뀐 수업: 지금(확정된) 모습과 같으면 그대로, 다르면 원래 수업 기준으로 새로 적는다
        const same = it.date === w.b.date && it.period === w.b.period && (it.teacherId ?? w.b.origTeacherId) === w.b.teacherId && (it.status === "self_study") === (w.b.status === "self_study");
        if (same) continue;
        const away = it.date !== w.b.origDate || it.period !== w.b.origPeriod;
        const cov = (it.teacherId != null && it.teacherId !== w.b.origTeacherId) || it.status === "self_study";
        next[w.key] = {
          lessonId: w.b.lessonId,
          date: w.b.origDate,
          ...(away ? { targetDate: it.date, targetPeriod: it.period } : {}),
          ...(cov ? { teacherId: it.teacherId } : {}),
          ...(it.status ? { status: it.status } : {}),
        };
        continue;
      }
      const moved = it.date !== w.b.date || it.period !== w.b.period;
      const cover = (it.teacherId != null && it.teacherId !== w.b.origTeacherId) || it.status === "self_study";
      if (!moved && !cover) continue;
      next[w.key] = {
        lessonId: w.b.lessonId,
        date: w.b.origDate,
        ...(moved ? { targetDate: it.date, targetPeriod: it.period } : {}),
        teacherId: cover ? it.teacherId : null,
        ...(it.status ? { status: it.status } : {}),
      };
    }
  }
  return next;
}

/**
 * 우클릭 "교체 취소": 이 수업과 함께 맞물려 옮겨진 수업들(원위치로 함께 돌려야 하는 것).
 * 옮긴 수업끼리 같은 칸(원래 자리·옮긴 자리)을 같은 반이 주고받았으면 한 묶음으로 본다.
 * 한 수업만 되돌리면 맞바꾼 상대가 그 칸에서 겹치므로 묶음째 되돌린다.
 * 대강·자습만 한 수업(옮기지 않음)은 그 수업 하나만.
 * @param base 작성 중 교체를 반영하기 전 시간표, cur 반영한 뒤 시간표
 */
export function linkedMoves(base: Occurrence[], cur: Occurrence[], draft: Draft, key: string): string[] {
  const op = draft[key];
  if (!op) return [];
  const isMove = (o: Op) => !!(o.targetDate || o.targetPeriod);
  if (!isMove(op)) return [key];
  const baseByKey = new Map(base.map((o) => [o.key, o]));
  const curByKey = new Map(cur.map((o) => [o.key, o]));
  const moves = Object.keys(draft).filter((k) => isMove(draft[k]) && baseByKey.has(k) && curByKey.has(k));
  // 수업이 걸친 칸(반별): 원래 자리와 옮긴 자리
  const slots = (k: string) => {
    const b = baseByKey.get(k)!;
    const c = curByKey.get(k)!;
    return b.classIds.flatMap((cl) => [`${cl}@${b.date}#${b.period}`, `${cl}@${c.date}#${c.period}`]);
  };
  const done = new Set([key]);
  const queue = [key];
  while (queue.length) {
    const k = queue.pop()!;
    const mine = new Set(slots(k));
    for (const other of moves) {
      if (done.has(other)) continue;
      if (slots(other).some((s) => mine.has(s))) {
        done.add(other);
        queue.push(other);
      }
    }
  }
  return [...done];
}

/** 노란 칸 추천에서 한 번에 옮길 수 있는 수업 수(1:1:1:1) */
export const MAX_CHAIN_LESSONS = 4;

/** 노란 칸 추천 한 가지: 이대로 하면 겹침 없이 끝난다 */
export interface ChainPlan {
  /** 작성 중 교체에 넣을 변경 */
  changes: { key: string; op: Op | null }[];
  /** 옮기는 수업들(지금 자리 → 옮길 자리). 함께 하는 수업(코티칭)은 모두 들어 있다 */
  moves: { occ: Occurrence; to: { date: string; period: number } }[];
  /** 옮기는 수업 수(함께 하는 수업 묶음은 1) */
  count: number;
  /** 낮을수록 좋음 */
  score: number;
}

/**
 * 고른 수업(source)을 (date, period) 칸으로 보낼 때, 겹침이 생기면 함께 옮겨야 할 수업까지 넣은
 * 완성안들을 찾는다. 바꾸는 수업이 적은 것부터(같으면 날짜가 덜 흩어진 것부터).
 * 겹친 수업(같은 반 같은 시간, 같은 선생님 같은 시간)을 하나씩 다른 시간으로 옮겨 보는 방식이라
 * 1:1 맞교환 + 다른 반 수업 정리, 같은 반 3자 순환(1:1:1) 등이 모두 나온다.
 * @param cur 작성 중 교체까지 반영한 시간표
 * @param opts.slots 찾아볼 시간들(화면에 펼친 주), canMove 는 함께 옮겨도 되는 수업인지(처음 고른 수업은 묻지 않음)
 */
export function completeChain(
  cur: Occurrence[],
  ctx: BoardContext,
  draft: Draft,
  source: Occurrence[],
  date: string,
  period: number,
  opts: {
    slots: { date: string; period: number }[];
    maxLessons?: number;
    canMove?: (o: Occurrence) => boolean;
    /** 함께 옮기는 수업을 그 시간에 넣어도 되는지(처음 고른 수업은 묻지 않음). 예: 창체 시간 피하기 */
    canPlace?: (o: Occurrence, date: string, period: number) => boolean;
    limit?: number;
    budget?: number;
  },
): ChainPlan[] {
  const max = opts.maxLessons ?? MAX_CHAIN_LESSONS;
  const limit = opts.limit ?? 8;
  const live = cur.filter((o) => o.status !== "cancel");
  const S = (d: string, p: number) => `${d}#${p}`;
  const slotOf = new Map(opts.slots.map((s) => [S(s.date, s.period), s]));
  const pos = new Map<string, string>();
  const byClass = new Map<string, Set<string>>();
  const byTeacher = new Map<string, Set<string>>();
  const byKey = new Map(live.map((o) => [o.key, o]));
  const put = (m: Map<string, Set<string>>, k: string, key: string) => {
    let s = m.get(k);
    if (!s) m.set(k, (s = new Set()));
    s.add(key);
  };
  const place = (o: Occurrence, slot: string) => {
    pos.set(o.key, slot);
    for (const c of o.classIds) put(byClass, `${c}@${slot}`, o.key);
    if (o.teacherId != null) put(byTeacher, `${o.teacherId}@${slot}`, o.key);
  };
  const unplace = (o: Occurrence) => {
    const slot = pos.get(o.key)!;
    for (const c of o.classIds) byClass.get(`${c}@${slot}`)?.delete(o.key);
    if (o.teacherId != null) byTeacher.get(`${o.teacherId}@${slot}`)?.delete(o.key);
  };
  const shift = (unit: Occurrence[], slot: string) => {
    for (const o of unit) unplace(o);
    for (const o of unit) place(o, slot);
  };
  for (const o of live) place(o, S(o.date, o.period));

  // 함께 움직이는 묶음(코티칭): 처음 자리 기준
  const unitCache = new Map<string, Occurrence[]>();
  const unitOf = (o: Occurrence) => {
    let u = unitCache.get(o.key);
    if (!u) {
      u = setMembersOf(live, o);
      for (const x of u) unitCache.set(x.key, u);
    }
    return u;
  };
  const sig = (u: Occurrence[]) =>
    u
      .map((o) => `${o.teacherId}:${o.subjectId}:${[...o.classIds].sort((a, b) => a - b).join(",")}`)
      .sort()
      .join("|");
  const srcUnit = source.map((o) => byKey.get(o.key) ?? o);
  const srcKeys = new Set(srcUnit.map((o) => o.key));

  const moved: { unit: Occurrence[]; from: string; to: string }[] = [];
  const movedKeys = new Set<string>();
  const unavailable = (o: Occurrence, slot: string) => {
    const s = slotOf.get(slot);
    if (!s) return false;
    if (opts.canPlace && !srcKeys.has(o.key) && !opts.canPlace(o, s.date, s.period)) return true;
    if (o.teacherId == null) return false;
    return !!absenceAt(ctx.absences, o.teacherId, s.date, s.period);
  };

  /** 옮긴 수업들 때문에 더 옮겨야 하는 수업 묶음들. 풀 수 없으면 null */
  const problems = (): Occurrence[][] | null => {
    const out = new Map<string, Occurrence[]>();
    for (const m of moved) {
      const inUnit = new Set(m.unit.map((o) => o.key));
      for (const o of m.unit) {
        if (unavailable(o, m.to)) return null;
        const others = [
          ...o.classIds.flatMap((c) => [...(byClass.get(`${c}@${m.to}`) ?? [])]),
          ...(o.teacherId != null ? [...(byTeacher.get(`${o.teacherId}@${m.to}`) ?? [])] : []),
        ];
        for (const k of others) {
          if (inUnit.has(k)) continue;
          if (movedKeys.has(k)) return null; // 이미 옮긴 수업끼리 겹친다
          const u = unitOf(byKey.get(k)!);
          out.set(u.map((y) => y.key).sort().join(","), u);
        }
      }
    }
    return [...out.values()];
  };

  const found = new Map<string, { moves: { unit: Occurrence[]; to: string }[]; count: number }>();
  let nodes = 0;
  const budget = opts.budget ?? 40000;
  const allSlots = opts.slots.map((s) => S(s.date, s.period));

  const dfs = (count: number, cap: number) => {
    if (++nodes > budget) return;
    const pr = problems();
    if (!pr) return;
    if (!pr.length) {
      const id = moved.map((m) => `${m.unit[0].key}>${m.to}`).sort().join(";");
      if (!found.has(id)) found.set(id, { moves: moved.map((m) => ({ unit: m.unit, to: m.to })), count });
      return;
    }
    if (count + pr.length > cap) return;
    const x = pr[0];
    if (x.some((o) => moveLockReason(o, ctx, draft) || (opts.canMove && !opts.canMove(o)))) return;
    const from = pos.get(x[0].key)!;
    // 비워 둔 자리(앞서 옮긴 수업이 떠난 자리)부터, 그다음 같은 날, 나머지 순서로
    const vacated = new Set(moved.map((m) => m.from));
    const day = from.split("#")[0];
    const order = [...allSlots].sort(
      (a, b) => Number(!vacated.has(a)) - Number(!vacated.has(b)) || Number(a.split("#")[0] !== day) - Number(b.split("#")[0] !== day),
    );
    for (const slot of order) {
      if (slot === from) continue;
      if (isPast(slotOf.get(slot)!, ctx.now)) continue;
      // 그 반 그 시간의 수업: 이미 옮긴 수업이면 겹치므로 건너뛰고, 같은 수업끼리는 의미가 없다
      const occupants = [...new Set(x.flatMap((o) => o.classIds.flatMap((c) => [...(byClass.get(`${c}@${slot}`) ?? [])])))].map((k) => byKey.get(k)!);
      if (occupants.some((o) => movedKeys.has(o.key))) continue;
      if (occupants.length && sig(unitOf(occupants[0])) === sig(x)) continue;
      if (x.some((o) => unavailable(o, slot))) continue;
      shift(x, slot);
      moved.push({ unit: x, from, to: slot });
      for (const o of x) movedKeys.add(o.key);
      dfs(count + 1, cap);
      moved.pop();
      for (const o of x) movedKeys.delete(o.key);
      shift(x, from);
    }
  };

  // 바꾸는 수업이 적은 것부터 빠짐없이 찾도록 한도를 1씩 늘린다
  const from0 = pos.get(srcUnit[0].key);
  const to0 = S(date, period);
  if (!from0 || !slotOf.has(to0)) return [];
  for (let cap = 1; cap <= max && found.size < limit * 3; cap++) {
    nodes = 0;
    shift(srcUnit, to0);
    moved.push({ unit: srcUnit, from: from0, to: to0 });
    for (const o of srcUnit) movedKeys.add(o.key);
    dfs(1, cap);
    moved.length = 0;
    movedKeys.clear();
    shift(srcUnit, from0);
  }

  // 점수: 수업 수가 먼저, 그다음 걸친 날짜 수·선생님 수
  const before = new Set(draftErrors(ctx, draft));
  const plans: ChainPlan[] = [...found.values()]
    .map((f) => {
      const moves = f.moves.flatMap((m) => m.unit.map((o) => ({ occ: o, to: slotOf.get(m.to)! })));
      const days = new Set(moves.flatMap((m) => [m.occ.date, m.to.date]));
      const teachers = new Set(moves.map((m) => m.occ.teacherId));
      const changes = f.moves.flatMap((m) => moveOps(m.unit, slotOf.get(m.to)!.date, slotOf.get(m.to)!.period, draft));
      return { moves, count: f.count, score: f.count * 100 + (days.size - 1) * 10 + teachers.size, changes };
    })
    .sort((a, b) => a.score - b.score);
  const out: ChainPlan[] = [];
  for (const p of plans) {
    if (out.length >= limit) break;
    if (draftErrors(ctx, mergeDraft(draft, p.changes)).every((e) => before.has(e))) {
      // 처음 고른 수업이 맨 위에 오게
      p.moves.sort((a, b) => Number(!srcKeys.has(a.occ.key)) - Number(!srcKeys.has(b.occ.key)));
      out.push(p);
    }
  }
  return out;
}

/** 추천 그림의 수업 칸 하나: 지금 자리에 있는 수업(코티칭이면 여럿)과 옮겨 갈 자리 */
export interface ChainCard {
  occs: Occurrence[];
  from: { date: string; period: number };
  to: { date: string; period: number };
  /** ①②… 번호(1부터) */
  n: number;
  source: boolean;
}

/** 추천 그림의 한 줄(반 하나) */
export interface ChainRow {
  classIds: number[];
  cards: ChainCard[];
  /** 옮겨 가는데 그 반 수업이 없던 시간(빈 시간으로 옮기기) */
  empties: { date: string; period: number }[];
}

/**
 * 추천 그림용: 줄은 반(수업은 반을 바꾸지 않으므로 화살표는 줄 안에서만), 칸은 관련된 시간만 시간 순서.
 * 번호는 고른 수업부터 화살표를 따라가며 매긴다(① → ①이 들어간 칸의 수업 ② → …).
 */
export function chainRows(plan: ChainPlan, sourceKeys: Set<string>): { rows: ChainRow[]; cols: { date: string; period: number }[]; nums: Map<string, number> } {
  const S = (d: string, p: number) => `${d}#${p}`;
  const rowKey = (o: Occurrence) => [...o.classIds].sort((a, b) => a - b).join(",");
  const rows: ChainRow[] = [];
  const cards: (ChainCard & { row: ChainRow })[] = [];
  // 고른 수업의 반이 맨 위
  const moves = [...plan.moves].sort((a, b) => Number(!sourceKeys.has(a.occ.key)) - Number(!sourceKeys.has(b.occ.key)));
  for (const m of moves) {
    const rk = rowKey(m.occ);
    let row = rows.find((r) => r.classIds.join(",") === rk);
    if (!row) rows.push((row = { classIds: rk.split(",").map(Number), cards: [], empties: [] }));
    const from = { date: m.occ.date, period: m.occ.period };
    let card = cards.find((c) => c.row === row && S(c.from.date, c.from.period) === S(from.date, from.period));
    if (!card) {
      card = { row, occs: [], from, to: m.to, n: 0, source: false };
      cards.push(card);
      row.cards.push(card);
    }
    card.occs.push(m.occ);
    if (sourceKeys.has(m.occ.key)) card.source = true;
  }
  // 번호: 화살표를 따라간다
  let n = 0;
  const next = (c: ChainCard & { row: ChainRow }) => cards.find((x) => !x.n && x.row === c.row && S(x.from.date, x.from.period) === S(c.to.date, c.to.period));
  for (const start of [...cards.filter((c) => c.source), ...cards]) {
    let c: (ChainCard & { row: ChainRow }) | undefined = start.n ? undefined : start;
    while (c) {
      c.n = ++n;
      c = next(c);
    }
  }
  for (const r of rows) {
    r.cards.sort((a, b) => a.n - b.n);
    const origins = new Set(r.cards.map((c) => S(c.from.date, c.from.period)));
    r.empties = r.cards.filter((c) => !origins.has(S(c.to.date, c.to.period))).map((c) => c.to);
  }
  const slots = new Map<string, { date: string; period: number }>();
  for (const c of cards) {
    slots.set(S(c.from.date, c.from.period), c.from);
    slots.set(S(c.to.date, c.to.period), c.to);
  }
  const cols = [...slots.values()].sort((a, b) => (a.date === b.date ? a.period - b.period : a.date < b.date ? -1 : 1));
  const nums = new Map(cards.flatMap((c) => c.occs.map((o) => [o.key, c.n] as const)));
  return { rows, cols, nums };
}
