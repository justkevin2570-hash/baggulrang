import { describe, expect, it } from "vitest";
import { applyDraft, boardBase, coverChange, draftErrors, evaluateSlot, lockReason, mergeDraft, simplifyDraft, slotChanges, type BoardContext, type Draft } from "@/lib/timetable/board";
import { validateOps } from "@/lib/timetable/effective";
import { isPastRequest } from "@/lib/timetable/requests";
import { setMembersOf } from "@/lib/timetable/sets";
import { isRevertOp, normalizeTarget, type BaseLesson, type Occurrence, type Override } from "@/lib/timetable/types";

/**
 * 이미 바뀐 수업을 다시 바꾸기.
 * 확정된 변경(override)이 있는 수업도 교체 화면에서 고를 수 있고, 원래 자리로 옮기면 '원래대로 되돌림' 변경이 된다.
 */

// 2026-11-16 = 월요일
const MON = "2026-11-16";
const TUE = "2026-11-17";

const names = { teacher: (id: number | null) => `T${id}`, subject: (id: number) => `S${id}`, classes: (ids: number[]) => ids.map((c) => `C${c}`).join(",") };
const settings = { periodsPerDay: [3, 3, 3, 3, 3], maxDailyLessons: 5, maxConsecutiveLessons: 3 };

let nextId = 1;
const L = (weekday: number, period: number, teacherId: number, classIds: number[]): BaseLesson => ({
  id: nextId++, weekday, period, teacherId, subjectId: teacherId, classIds, roomId: null, groupName: null,
});
let ovId = 100;
const OV = (l: BaseLesson, date: string, change: Partial<Override>): Override => ({
  id: ovId++, bundleId: 1, lessonId: l.id, date, targetDate: null, targetPeriod: null, teacherId: null, status: "normal", ...change,
});

function setup(lessons: BaseLesson[], overrides: Override[], extra: Partial<BoardContext> = {}) {
  const ctx0: BoardContext = { lessons, overrides, absences: [], settings, names, dates: [MON, TUE], pending: [], ...extra };
  const { occs: base, ctx } = boardBase(ctx0);
  const find = (occs: Occurrence[], l: BaseLesson, date = l.weekday === 1 ? MON : TUE) => occs.find((o) => o.lessonId === l.id && o.origDate === date)!;
  const place = (draft: Draft, l: BaseLesson, date: string, period: number) => {
    const cur = applyDraft(base, draft, lessons);
    const src = setMembersOf(cur, find(cur, l));
    return { verdict: evaluateSlot(base, cur, ctx, draft, src, date, period), next: mergeDraft(draft, slotChanges(cur, draft, src, date, period)) };
  };
  return { base, ctx, find, place };
}

describe("이미 바뀐 수업 다시 바꾸기", () => {
  it("확정된 변경이 있는 수업도 고를 수 있다", () => {
    const a = L(1, 1, 1, [1]);
    const { base, ctx, find } = setup([a], [OV(a, MON, { targetDate: TUE, targetPeriod: 2 })]);
    expect(lockReason(find(base, a), ctx, {})).toBeNull();
  });

  it("옮겨 둔 수업을 다른 빈 시간으로 다시 옮긴다(원래 수업 기준으로 새 변경)", () => {
    const a = L(1, 1, 1, [1]);
    const { base, place, find } = setup([a], [OV(a, MON, { targetDate: TUE, targetPeriod: 2 })]);
    expect(find(base, a).date).toBe(TUE);
    const { verdict, next } = place({}, a, TUE, 3);
    expect(verdict.kind).toBe("ok");
    expect(next[`${a.id}@${MON}`]).toMatchObject({ lessonId: a.id, date: MON, targetDate: TUE, targetPeriod: 3 });
  });

  it("원래 자리로 옮기면 '원래대로 되돌림' 변경이 된다", () => {
    const a = L(1, 1, 1, [1]);
    const { base, place, find } = setup([a], [OV(a, MON, { targetDate: TUE, targetPeriod: 2 })]);
    const { verdict, next } = place({}, a, MON, 1);
    expect(verdict.kind).toBe("ok");
    const op = next[`${a.id}@${MON}`];
    expect(op).toEqual({ lessonId: a.id, date: MON });
    expect(isRevertOp(op)).toBe(true);
    const after = find(applyDraft(base, next, [a]), a);
    expect([after.date, after.period, after.moved]).toEqual([MON, 1, false]);
  });

  it("바뀌지 않은 수업은 원래 자리로 돌아오면 변경을 지운다(지금과 같음)", () => {
    const a = L(1, 1, 1, [1]);
    const { place } = setup([a], []);
    const moved = place({}, a, TUE, 3).next;
    const back = setup([a], []).place(moved, a, MON, 1).next;
    expect(back).toEqual({});
  });

  it("대강이 들어간 수업을 옮기면 대강 선생님이 따라간다", () => {
    const a = L(1, 1, 1, [1]);
    const { place } = setup([a], [OV(a, MON, { teacherId: 9 })]);
    const { next } = place({}, a, TUE, 3);
    expect(next[`${a.id}@${MON}`]).toMatchObject({ targetDate: TUE, targetPeriod: 3, teacherId: 9 });
  });

  it("맞바꾼 두 수업 중 하나를 또 다른 수업과 맞바꾼다", () => {
    const a = L(1, 1, 1, [1]); // 월1 T1
    const b = L(2, 1, 2, [1]); // 화1 T2
    const c = L(2, 2, 3, [1]); // 화2 T3
    // a↔b 가 이미 확정됨: a 는 화1, b 는 월1
    const ovs = [OV(a, MON, { targetDate: TUE, targetPeriod: 1 }), OV(b, TUE, { targetDate: MON, targetPeriod: 1 })];
    const { place } = setup([a, b, c], ovs);
    const { verdict, next } = place({}, a, TUE, 2);
    expect(verdict.kind).toBe("ok");
    expect(next[`${a.id}@${MON}`]).toMatchObject({ targetDate: TUE, targetPeriod: 2 });
    expect(next[`${c.id}@${TUE}`]).toMatchObject({ targetDate: TUE, targetPeriod: 1 });
    // b 는 손대지 않는다(이전 교체 그대로)
    expect(next[`${b.id}@${TUE}`]).toBeUndefined();
  });

  it("대강을 원래 선생님으로 되돌리면 옮겨 둔 시간은 그대로, 안 옮긴 수업은 '원래대로'", () => {
    const a = L(1, 1, 1, [1]);
    const moved = setup([a], [OV(a, MON, { targetDate: TUE, targetPeriod: 2, teacherId: 9 })]);
    expect(coverChange(moved.find(moved.base, a), {}, "restore", null).op).toEqual({ lessonId: a.id, date: MON, targetDate: TUE, targetPeriod: 2, teacherId: null });
    const stay = setup([a], [OV(a, MON, { teacherId: 9 })]);
    expect(coverChange(stay.find(stay.base, a), {}, "restore", null).op).toEqual({ lessonId: a.id, date: MON });
  });

  it("정리하기: 이미 바뀐 수업이 그대로면 변경에 넣지 않는다", () => {
    const a = L(1, 1, 1, [1]);
    const c = L(2, 3, 3, [1]);
    const { base, place } = setup([a, c], [OV(a, MON, { targetDate: TUE, targetPeriod: 2 })]);
    // c 를 옮겼다가(화3→화1 빈칸) 정리해도 a 는 끼지 않는다
    const { next } = place({}, c, TUE, 1);
    const simple = simplifyDraft(base, next, [a, c]);
    expect(Object.keys(simple)).toEqual([`${c.id}@${TUE}`]);
  });

  it("작성 중 변경 전체 검사도 통과한다(이미 변경된 수업이라고 막지 않음)", () => {
    const a = L(1, 1, 1, [1]);
    const { ctx, place } = setup([a], [OV(a, MON, { targetDate: TUE, targetPeriod: 2 })]);
    expect(draftErrors(ctx, place({}, a, TUE, 3).next)).toEqual([]);
  });
});

describe("지난 수업 검사는 지금 자리로", () => {
  it("원래 시간은 지났어도 옮겨 둔 자리가 아직이면 다시 바꿀 수 있다", () => {
    const a = L(1, 1, 1, [1]);
    const ov = OV(a, MON, { targetDate: TUE, targetPeriod: 2 });
    const ctx = { lessons: [a], overrides: [ov], absences: [], settings, names, now: { date: MON, period: 3 } };
    expect(validateOps(ctx, [{ lessonId: a.id, date: MON, targetDate: TUE, targetPeriod: 3 }])).toEqual([]);
  });

  it("옮겨 둔 자리가 지났으면 막는다", () => {
    const a = L(1, 3, 1, [1]);
    const ov = OV(a, MON, { targetDate: MON, targetPeriod: 1 });
    const ctx = { lessons: [a], overrides: [ov], absences: [], settings, names, now: { date: MON, period: 2 } };
    expect(validateOps(ctx, [{ lessonId: a.id, date: MON, targetDate: TUE, targetPeriod: 3 }])).toContain("이미 지난 수업은 바꿀 수 없습니다.");
  });

  it("신청 기한도 지금 자리로 본다", () => {
    const op = { lessonId: 1, date: MON, targetDate: TUE, targetPeriod: 3 };
    const now = { date: MON, period: 3 };
    expect(isPastRequest([op], () => 1, now)).toBe(true);
    expect(isPastRequest([op], () => 1, now, () => ({ date: TUE, period: 2 }))).toBe(false);
  });
});

describe("되돌림 변경", () => {
  it("원래 자리로 옮기는 변경은 옮기기를 뺀다", () => {
    expect(normalizeTarget({ lessonId: 1, date: MON, targetDate: MON, targetPeriod: 2 }, 2)).toEqual({ lessonId: 1, date: MON });
    expect(normalizeTarget({ lessonId: 1, date: MON, targetDate: TUE, targetPeriod: 2 }, 2)).toEqual({ lessonId: 1, date: MON, targetDate: TUE, targetPeriod: 2 });
  });
  it("대강·자습·과목이 있으면 되돌림이 아니다", () => {
    expect(isRevertOp({ lessonId: 1, date: MON, teacherId: 3 })).toBe(false);
    expect(isRevertOp({ lessonId: 1, date: MON, status: "self_study" })).toBe(false);
    expect(isRevertOp({ lessonId: 1, date: MON, teacherId: null })).toBe(true);
  });
});
