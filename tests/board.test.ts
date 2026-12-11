import { describe, expect, it } from "vitest";
import { SET_MOVE_MESSAGE, chainRows, completeChain, linkedMoves, simplifyDraft, swapPartners, applyDraft, boardBase, coverChange, dayCount, draftErrors, draftKind, freeTeachers, evaluateSlot, lockReason, mergeDraft, moveLockReason, needsMove, slotChanges, type BoardContext, type Draft } from "@/lib/timetable/board";
import { PENDING_LOCK_MESSAGE, PENDING_SLOT_MESSAGE, pendingLockErrors, requestScopeErrors } from "@/lib/timetable/requests";
import { setMembersOf } from "@/lib/timetable/sets";
import type { BaseLesson, Occurrence } from "@/lib/timetable/types";

// 2026-11-16 = 월요일
const MON = "2026-11-16";
const TUE = "2026-11-17";

const names = { teacher: (id: number | null) => `T${id}`, subject: (id: number) => `S${id}`, classes: (ids: number[]) => ids.map((c) => `C${c}`).join(",") };
const settings = { periodsPerDay: [3, 3, 3, 3, 3], maxDailyLessons: 5, maxConsecutiveLessons: 3 };

let nextId = 1;
const L = (weekday: number, period: number, teacherId: number, classIds: number[], groupName: string | null = null): BaseLesson => ({
  id: nextId++, weekday, period, teacherId, subjectId: teacherId, classIds, roomId: null, groupName,
});

function setup(lessons: BaseLesson[], extra: Partial<BoardContext> = {}) {
  const ctx0: BoardContext = { lessons, overrides: [], absences: [], settings, names, dates: [MON, TUE], pending: [], ...extra };
  const { occs: base, ctx } = boardBase(ctx0);
  const find = (occs: Occurrence[], l: BaseLesson, date = l.weekday === 1 ? MON : TUE) => occs.find((o) => o.lessonId === l.id && o.origDate === date)!;
  /** 칸 고르기: source 를 (date, period) 로 */
  const place = (draft: Draft, l: BaseLesson, date: string, period: number) => {
    const cur = applyDraft(base, draft, lessons);
    const src = setMembersOf(cur, find(cur, l));
    return { verdict: evaluateSlot(base, cur, ctx, draft, src, date, period), next: mergeDraft(draft, slotChanges(cur, draft, src, date, period)) };
  };
  return { base, ctx, find, place };
}

describe("의미 없는 교체 막기", () => {
  it("같은 선생님·과목·반 수업끼리는 바꿀 수 없다", () => {
    const a = L(1, 1, 1, [1]);
    const same = L(2, 2, 1, [1]); // 화 2교시도 T1의 C1 같은 과목
    const { place } = setup([a, same]);
    const v = place({}, a, TUE, 2).verdict;
    expect(v.kind).toBe("blocked");
  });
});

describe("교체 취소(우클릭)", () => {
  const key = (l: BaseLesson, d: string) => `${l.id}@${d}`;
  it("맞바꾼 상대까지 함께 되돌리고, 따로 한 교체는 남긴다", () => {
    // C1: 월1 A ↔ 월2 B,  C2: 월3 X → 화3(빈 시간)
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const x = L(1, 3, 3, [2]);
    const { base } = setup([a, b, x]);
    const draft = {
      [key(a, MON)]: { lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 2 },
      [key(b, MON)]: { lessonId: b.id, date: MON, targetDate: MON, targetPeriod: 1 },
      [key(x, MON)]: { lessonId: x.id, date: MON, targetDate: TUE, targetPeriod: 3 },
    };
    const cur = applyDraft(base, draft, [a, b, x]);
    expect(linkedMoves(base, cur, draft, key(a, MON)).sort()).toEqual([key(a, MON), key(b, MON)].sort());
    expect(linkedMoves(base, cur, draft, key(x, MON))).toEqual([key(x, MON)]);
  });

  it("3자 순환은 셋 다 함께 되돌린다", () => {
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const c = L(1, 3, 3, [1]);
    const { base } = setup([a, b, c]);
    const draft = {
      [key(a, MON)]: { lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 2 },
      [key(b, MON)]: { lessonId: b.id, date: MON, targetDate: MON, targetPeriod: 3 },
      [key(c, MON)]: { lessonId: c.id, date: MON, targetDate: MON, targetPeriod: 1 },
    };
    const cur = applyDraft(base, draft, [a, b, c]);
    expect(linkedMoves(base, cur, draft, key(b, MON)).length).toBe(3);
  });
});

describe("정리하기", () => {
  const key = (l: BaseLesson, d: string) => `${l.id}@${d}`;

  it("3자 순환 중 두 수업이 같은 수업이면 1:1 맞교환으로 줄인다", () => {
    // 월 1교시 A(T1), 2교시 B(T2), 3교시 C(T2, B와 같은 수업)
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const c = L(1, 3, 2, [1]);
    const { base } = setup([a, b, c]);
    const draft = {
      [key(a, MON)]: { lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 2 },
      [key(b, MON)]: { lessonId: b.id, date: MON, targetDate: MON, targetPeriod: 3 },
      [key(c, MON)]: { lessonId: c.id, date: MON, targetDate: MON, targetPeriod: 1 },
    };
    const next = simplifyDraft(base, draft, [a, b, c]);
    expect(Object.keys(next).sort()).toEqual([key(a, MON), key(b, MON)].sort());
    expect(next[key(b, MON)].targetPeriod).toBe(1);
    // 결과 시간표(누가 몇 교시에 무슨 수업)는 같다
    const look = (d: Record<string, unknown>) =>
      applyDraft(base, d as never, [a, b, c]).map((o) => `${o.period}:${o.teacherId}`).sort().join(",");
    expect(look(next)).toBe(look(draft));
  });

  it("같은 수업끼리 맞바꾼 것은 모두 지운다", () => {
    const a = L(1, 1, 1, [1]);
    const same = L(1, 2, 1, [1]);
    const { base } = setup([a, same]);
    const draft = {
      [key(a, MON)]: { lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 2 },
      [key(same, MON)]: { lessonId: same.id, date: MON, targetDate: MON, targetPeriod: 1 },
    };
    expect(simplifyDraft(base, draft, [a, same])).toEqual({});
  });

  it("더 줄일 수 없으면 그대로", () => {
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const { base } = setup([a, b]);
    const draft = {
      [key(a, MON)]: { lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 2, teacherId: null },
      [key(b, MON)]: { lessonId: b.id, date: MON, targetDate: MON, targetPeriod: 1, teacherId: null },
    };
    expect(Object.keys(simplifyDraft(base, draft, [a, b])).length).toBe(2);
  });
});

describe("맞바꿀 상대 알려 주기", () => {
  it("같은 반 수업이 있는 칸은 그 수업이 상대, 빈 칸은 상대 없음", () => {
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const other = L(1, 3, 3, [2]); // 다른 반 수업은 상대가 아니다
    const { base, find } = setup([a, b, other]);
    const src = [find(base, a)];
    expect(swapPartners(base, src, MON, 2).map((o) => o.lessonId)).toEqual([b.id]);
    expect(swapPartners(base, src, MON, 3)).toEqual([]);
  });
});

describe("직접 교환 화면", () => {
  it("같은 반 두 수업을 맞바꾸면 바로 가능(초록)", () => {
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const { place } = setup([a, b]);
    const { verdict, next } = place({}, a, MON, 2);
    expect(verdict.kind).toBe("ok");
    expect(Object.values(next)).toHaveLength(2);
  });

  it("상대 교사가 그 시간에 다른 반 수업이 있으면 노랑, 그 수업을 옮기면 1:1:1 완성", () => {
    // C1: 월1 T1, 월2 T2 / T2 는 월1 에 C2 수업, C2 는 월2 비어 있음
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const c = L(1, 1, 2, [2]);
    const { base, ctx, place, find } = setup([a, b, c]);
    const step1 = place({}, a, MON, 2);
    expect(step1.verdict.kind).toBe("chain");
    const cur1 = applyDraft(base, step1.next, [a, b, c]);
    expect(needsMove(cur1, step1.next).map((o) => o.lessonId)).toEqual([c.id]);
    expect(draftErrors(ctx, step1.next).join()).toContain("T2");

    const step2 = place(step1.next, c, MON, 2);
    expect(step2.verdict.kind).toBe("ok");
    expect(draftErrors(ctx, step2.next)).toEqual([]);
    expect(draftKind(base, step2.next)).toBe("swap");
    expect(find(applyDraft(base, step2.next, [a, b, c]), c).period).toBe(2);
  });

  it("원래 자리로 되돌리면 변경이 지워진다", () => {
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const { place } = setup([a, b]);
    const s1 = place({}, a, MON, 2);
    const s2 = place(s1.next, a, MON, 1);
    expect(s2.next).toEqual({});
  });

  it("세트수업(여러 반 묶음)은 시간을 옮기지 않는다: 옮길 대상으로도, 맞바꿀 상대로도 막힌다", () => {
    const s1 = L(1, 1, 1, [1, 2], "2학년 A세트");
    const s2 = L(1, 1, 2, [1, 2], "2학년 A세트");
    const a = L(1, 2, 3, [1]);
    const { place, ctx, base } = setup([s1, s2, a]);
    const occ = (l: BaseLesson) => base.find((o) => o.lessonId === l.id)!;
    expect(moveLockReason(occ(s1), ctx, {})).toBe(SET_MOVE_MESSAGE);
    // 대강·자습(오른쪽 클릭)은 그대로 된다
    expect(lockReason(occ(s1), ctx, {})).toBeNull();
    // 일반 수업을 세트가 있는 칸으로 맞바꾸려 하면 막힌다
    expect(place({}, a, MON, 1).verdict.kind).toBe("blocked");
  });

  it("한 반의 코티칭 묶음은 함께 움직인다", () => {
    const c1 = L(1, 1, 1, [1], "1-1 코티칭");
    const c2 = L(1, 1, 2, [1], "1-1 코티칭");
    const x = L(2, 1, 3, [1]);
    const { place } = setup([c1, c2, x]);
    const { verdict, next } = place({}, c1, TUE, 1);
    expect(verdict.kind).toBe("ok");
    expect(Object.values(next)).toHaveLength(3);
  });

  it("그날 교시가 없는 시간은 기본으로 막고, 허용하면 한 주 최대 교시 안에서 옮길 수 있다", () => {
    const a = L(1, 1, 1, [1]);
    const short = { periodsPerDay: [3, 2, 3, 3, 3], maxDailyLessons: 5, maxConsecutiveLessons: 3 };
    expect(setup([a], { settings: short }).place({}, a, TUE, 3).verdict.kind).toBe("blocked");
    expect(setup([a], { settings: { ...short, allowExtraSlots: true } }).place({}, a, TUE, 3).verdict.kind).toBe("ok"); // 화요일은 2교시까지지만 3교시로
  });
});

describe("승인 대기 중인 신청과 겹침 방지", () => {
  it("대기 중 신청에 들어 있는 수업은 고를 수 없다", () => {
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const pending = [{ id: 9, ops: [{ lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 2 }, { lessonId: b.id, date: MON, targetDate: MON, targetPeriod: 1 }] }];
    const { base, ctx, find } = setup([a, b], { pending });
    expect(lockReason(find(base, a), ctx, {})).toBe(PENDING_LOCK_MESSAGE);
    expect(pendingLockErrors([{ lessonId: b.id, date: MON, teacherId: 3 }], pending)).toEqual([PENDING_LOCK_MESSAGE]);
  });

  it("대기 중 신청이 옮겨 오는 시간으로는 옮길 수 없다", () => {
    // 대기 신청: C1 월1(T1) → 월3(비어 있던 칸). 다른 교사가 C1 월2 수업을 월3 으로 옮기려 하면 겹침
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const pending = [{ id: 9, ops: [{ lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 3 }] }];
    const { base, place, find } = setup([a, b], { pending });
    expect(find(base, a).period).toBe(3); // 대기 중 변경이 반영된 모습
    const v = place({}, b, MON, 3).verdict;
    expect(v.kind).toBe("blocked");
  });

  it("대기 중 신청이 비워 줄 시간도 쓸 수 없다(반려되면 겹치므로)", () => {
    // 대기 신청: C1 월1(T1) → 화1. 다른 교사가 C1 월2 수업을 월1 로 옮기려 하면, 반려될 경우 겹친다
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const pending = [{ id: 9, ops: [{ lessonId: a.id, date: MON, targetDate: TUE, targetPeriod: 1 }] }];
    const { place } = setup([a, b], { pending });
    const v = place({}, b, MON, 1).verdict;
    expect(v.kind).toBe("blocked");
    expect(v.kind === "blocked" && v.reasons[0]).toBe(PENDING_SLOT_MESSAGE);
  });

});

describe("대강 · 자습", () => {
  it("비어 있는 교사에게 대강을 넣고, 되돌리면 변경이 지워진다", () => {
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [2]);
    const c = L(1, 1, 3, [3]);
    const { base, ctx, find } = setup([a, b, c]);
    const o = find(base, a);
    expect(freeTeachers(base, ctx, [1, 2, 3], MON, 1)).toEqual([2]);
    expect(dayCount(base, 2, MON)).toBe(1);
    const d1 = mergeDraft({}, [coverChange(o, {}, "substitute", 2)]);
    expect(draftErrors(ctx, d1)).toEqual([]);
    expect(draftKind(base, d1)).toBe("substitute");
    expect(find(applyDraft(base, d1, [a, b, c]), a).teacherId).toBe(2);
    expect(mergeDraft(d1, [coverChange(o, d1, "restore", null)])).toEqual({});
  });

  it("관리자 수업 편집: 지금 선생님 그대로 특별실만 바꾸고, 원래 특별실로 고르면 변경이 지워진다", () => {
    const a = L(1, 1, 1, [1]);
    const { base, ctx, find } = setup([a]);
    const o = find(base, a);
    const d1 = mergeDraft({}, [coverChange(o, {}, "substitute", 1, undefined, { id: 7, origId: null })]);
    expect(Object.values(d1)).toEqual([{ lessonId: a.id, date: MON, teacherId: 1, roomId: 7 }]);
    expect(draftErrors(ctx, d1)).toEqual([]);
    expect(find(applyDraft(base, d1, [a]), a)).toMatchObject({ teacherId: 1, roomId: 7, substituted: false });
    expect(mergeDraft(d1, [coverChange(o, d1, "substitute", 1, undefined, { id: null, origId: null })])).toEqual({});
    // 대강과 특별실을 함께
    const d2 = mergeDraft({}, [coverChange(o, {}, "substitute", 2, undefined, { id: 7, origId: null })]);
    expect(Object.values(d2)[0]).toMatchObject({ teacherId: 2, roomId: 7 });
  });

  it("자습 감독은 수업 중인 교사에게 줄 수 없고, 옮긴 수업에 자습을 넣어도 시간은 유지된다", () => {
    const a = L(1, 1, 1, [1]);
    const b = L(1, 2, 2, [1]);
    const c = L(1, 2, 3, [2]);
    const { base, ctx, place, find } = setup([a, b, c]);
    const moved = place({}, a, MON, 2).next; // a ↔ b
    const cur = applyDraft(base, moved, [a, b, c]);
    expect(draftErrors(ctx, mergeDraft(moved, [coverChange(find(cur, a), moved, "self_study", 3)])).join()).toContain("T3");
    const ok = mergeDraft(moved, [coverChange(find(cur, a), moved, "self_study", null)]);
    expect(draftErrors(ctx, ok)).toEqual([]);
    const after = find(applyDraft(base, ok, [a, b, c]), a);
    expect(after).toMatchObject({ period: 2, status: "self_study" });
    expect(draftKind(base, ok)).toBe("swap");
  });
});

describe("노란 칸: 함께 옮길 방법 추천", () => {
  const slots = [MON, TUE].flatMap((date) => [1, 2, 3].map((period) => ({ date, period })));
  const run = (lessons: BaseLesson[], src: BaseLesson, date: string, period: number, canMove?: (o: Occurrence) => boolean) => {
    const { base, ctx, find } = setup(lessons);
    const plans = completeChain(base, ctx, {}, [find(base, src)], date, period, { slots, canMove });
    return { plans, base, ctx };
  };

  it("같은 반 셋이 돌려 바꾸기(1:1:1)를 찾고, 결과는 겹치지 않는다", () => {
    // C1: 월1 T1, 월2 T2, 월3 T3, 화1~3 T4,T5,T6 / C2: 월1 T2(그래서 B는 월1로 못 감), 나머지 T7
    const [a, b] = [L(1, 1, 1, [1]), L(1, 2, 2, [1])];
    const rest = [L(1, 3, 3, [1]), L(2, 1, 4, [1]), L(2, 2, 5, [1]), L(2, 3, 6, [1]), L(1, 1, 2, [2]), L(1, 2, 7, [2]), L(1, 3, 7, [2]), L(2, 1, 7, [2]), L(2, 2, 7, [2]), L(2, 3, 7, [2])];
    const { plans, ctx } = run([a, b, ...rest], a, MON, 2);
    expect(plans.length).toBeGreaterThan(0);
    expect(plans.map((p) => p.count)).toEqual([...plans.map((p) => p.count)].sort((x, y) => x - y));
    expect(plans[0].count).toBe(3);
    expect(plans[0].moves[0].occ.lessonId).toBe(a.id);
    for (const p of plans) expect(draftErrors(ctx, mergeDraft({}, p.changes))).toEqual([]);
  });

  it("추천이 만든 여러 선생님 교체는 모두 교사 신청 범위 안이다(본인 수업과 자리가 이어짐)", () => {
    // 1:1:1 과, 맞바꾼 상대의 다른 반 수업까지 정리하는 1:1 + 1:1 두 경우
    const [a, b, x] = [L(1, 1, 1, [1]), L(1, 2, 2, [1]), L(1, 1, 2, [2])];
    const cases = [
      [a, b, L(1, 3, 3, [1]), L(2, 1, 4, [1]), L(2, 2, 5, [1]), L(2, 3, 6, [1]), L(1, 1, 2, [2]), L(1, 2, 7, [2]), L(1, 3, 7, [2]), L(2, 1, 7, [2]), L(2, 2, 7, [2]), L(2, 3, 7, [2])],
      [a, b, x, L(1, 3, 3, [1]), L(2, 1, 3, [1]), L(2, 2, 3, [1]), L(2, 3, 3, [1]), L(1, 2, 8, [2]), L(1, 3, 8, [2]), L(2, 1, 8, [2]), L(2, 2, 8, [2]), L(2, 3, 8, [2])],
    ];
    let checked = 0;
    for (const lessons of cases) {
      const { plans, base } = run(lessons, a, MON, 2);
      const occOf = (lessonId: number, date: string) => base.find((o) => o.lessonId === lessonId && o.origDate === date);
      for (const p of plans) {
        const ops = Object.values(mergeDraft({}, p.changes));
        expect(requestScopeErrors(ops, occOf, a.teacherId)).toEqual([]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1);
  });

  it("맞바꾼 상대 선생님의 다른 반 수업까지 정리하는 방법(1:1 + 1:1)도 나온다", () => {
    const [a, b, x] = [L(1, 1, 1, [1]), L(1, 2, 2, [1]), L(1, 1, 2, [2])];
    const rest = [L(1, 3, 3, [1]), L(2, 1, 3, [1]), L(2, 2, 3, [1]), L(2, 3, 3, [1]), L(1, 2, 8, [2]), L(1, 3, 8, [2]), L(2, 1, 8, [2]), L(2, 2, 8, [2]), L(2, 3, 8, [2])];
    const { plans } = run([a, b, x, ...rest], a, MON, 2);
    const fix = plans.find((p) => p.moves.some((m) => m.occ.lessonId === b.id && m.to.period === 1) && p.moves.some((m) => m.occ.lessonId === x.id));
    expect(fix).toBeTruthy();
    expect(fix!.count).toBe(4);
  });

  it("함께 옮기면 안 되는 수업(내 수업 제외 등)은 넣지 않는다", () => {
    const [a, b, x] = [L(1, 1, 1, [1]), L(1, 2, 2, [1]), L(1, 1, 2, [2])];
    const rest = [L(1, 3, 3, [1]), L(2, 1, 3, [1]), L(2, 2, 3, [1]), L(2, 3, 3, [1]), L(1, 2, 8, [2]), L(1, 3, 8, [2]), L(2, 1, 8, [2]), L(2, 2, 8, [2]), L(2, 3, 8, [2])];
    const { plans } = run([a, b, x, ...rest], a, MON, 2, (o) => o.teacherId !== 8);
    expect(plans.every((p) => p.moves.every((m) => m.occ.teacherId !== 8))).toBe(true);
  });

  it("넣으면 안 되는 시간(canPlace, 예: 창체 시간)으로는 함께 옮기지 않는다(처음 고른 수업은 예외)", () => {
    const [a, b] = [L(1, 1, 1, [1]), L(1, 2, 2, [1])];
    const rest = [L(1, 3, 3, [1]), L(2, 1, 4, [1]), L(2, 2, 5, [1]), L(2, 3, 6, [1]), L(1, 1, 2, [2]), L(1, 2, 7, [2]), L(1, 3, 7, [2]), L(2, 1, 7, [2]), L(2, 2, 7, [2]), L(2, 3, 7, [2])];
    const { base, ctx, find } = setup([a, b, ...rest]);
    const all = completeChain(base, ctx, {}, [find(base, a)], MON, 2, { slots });
    expect(all.some((p) => p.moves.some((m) => m.occ.lessonId !== a.id && m.to.date === MON && m.to.period === 3))).toBe(true);
    const plans = completeChain(base, ctx, {}, [find(base, a)], MON, 2, { slots, canPlace: (_o, d, p) => !(d === MON && p === 3) });
    expect(plans.every((p) => p.moves.every((m) => m.occ.lessonId === a.id || !(m.to.date === MON && m.to.period === 3)))).toBe(true);
  });

  it("세트수업은 함께 옮길 수업으로 쓰지 않는다", () => {
    const [a, b] = [L(1, 1, 1, [1]), L(1, 2, 2, [1])];
    const set = [L(1, 1, 2, [2, 3], "1학년 A세트"), L(1, 1, 9, [2, 3], "1학년 A세트")];
    const { plans } = run([a, b, ...set], a, MON, 2);
    expect(plans.every((p) => p.moves.every((m) => !m.occ.groupName))).toBe(true);
  });
});

describe("추천 그림 줄 순서", () => {
  const occ = (key: string, teacherId: number, cls: number, date: string, period: number) => ({ key, teacherId, date, period, classIds: [cls] }) as unknown as Occurrence;
  const plan = (moves: { occ: Occurrence; to: { date: string; period: number } }[]) => ({ changes: [], count: moves.length, score: 0, moves });

  it("같은 반 셋 돌려 바꾸기: 한 줄, 번호는 화살표를 따라간다", () => {
    const { rows, cols, nums } = chainRows(
      plan([
        { occ: occ("a", 1, 4, MON, 1), to: { date: TUE, period: 3 } }, // ① 고른 수업 → 화3
        { occ: occ("b", 2, 4, TUE, 2), to: { date: MON, period: 1 } },
        { occ: occ("c", 3, 4, TUE, 3), to: { date: TUE, period: 2 } }, // 화3에 있던 수업이 ②
      ]),
      new Set(["a"]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].empties).toEqual([]);
    expect(cols.map((c) => `${c.date === MON ? "월" : "화"}${c.period}`)).toEqual(["월1", "화2", "화3"]);
    expect([nums.get("a"), nums.get("c"), nums.get("b")]).toEqual([1, 2, 3]);
  });

  it("두 반에 걸치면 반마다 한 줄, 고른 수업의 반이 위", () => {
    const { rows, nums } = chainRows(
      plan([
        { occ: occ("x", 2, 4, TUE, 2), to: { date: TUE, period: 3 } },
        { occ: occ("a", 1, 3, TUE, 2), to: { date: MON, period: 2 } },
        { occ: occ("b", 2, 3, MON, 2), to: { date: TUE, period: 2 } },
        { occ: occ("y", 5, 4, TUE, 3), to: { date: TUE, period: 2 } },
      ]),
      new Set(["a"]),
    );
    expect(rows.map((r) => r.classIds[0])).toEqual([3, 4]);
    expect([nums.get("a"), nums.get("b"), nums.get("x"), nums.get("y")]).toEqual([1, 2, 3, 4]);
  });

  it("빈 시간으로 옮기면 그 자리를 빈 칸으로 표시", () => {
    const { rows } = chainRows(plan([{ occ: occ("a", 1, 3, MON, 1), to: { date: MON, period: 3 } }]), new Set(["a"]));
    expect(rows[0].empties).toEqual([{ date: MON, period: 3 }]);
  });
});

describe("확정된 교체를 원래대로 돌리기(교사 신청은 안 됨)", () => {
  // 월1 A(T1) ↔ 월2 B(T2) 를 이미 확정해 둔 상태
  const a = L(1, 1, 1, [1]);
  const b = L(1, 2, 2, [1]);
  const overrides = [
    { id: 1, bundleId: 1, lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 2, teacherId: null, status: "normal" as const },
    { id: 2, bundleId: 1, lessonId: b.id, date: MON, targetDate: MON, targetPeriod: 1, teacherId: null, status: "normal" as const },
  ];

  it("선생님 화면: A를 원래 자리(월1)로 돌리는 칸은 막고 관리자에게 취소를 부탁하라고 안내한다", () => {
    const { place } = setup([a, b], { overrides, request: true });
    const v = place({}, a, MON, 1).verdict;
    expect(v.kind).toBe("blocked");
    expect(v.kind === "blocked" && v.reasons.join()).toContain("관리자에게 그 교체를 취소");
  });

  it("관리자 화면: 같은 칸은 되돌리기로 가능하다", () => {
    const { place } = setup([a, b], { overrides });
    const { verdict, next } = place({}, a, MON, 1);
    expect(verdict.kind).toBe("ok");
    expect(Object.values(next)).toEqual([{ lessonId: a.id, date: MON }, { lessonId: b.id, date: MON }]);
  });

  it("선생님 화면: 원래 자리가 아닌 곳으로 다시 옮기는 것은 그대로 된다", () => {
    const { place } = setup([a, b], { overrides, request: true });
    expect(place({}, a, MON, 3).verdict.kind).toBe("ok");
  });
});
