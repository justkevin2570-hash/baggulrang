import { describe, expect, it } from "vitest";
import { applyDraft, boardBase, draftErrors, evaluateSlot, type BoardContext, type Draft } from "@/lib/timetable/board";
import { setMembersOf } from "@/lib/timetable/sets";
import { nextStage, routeArrows, routeStages, slotKey, type RouteStage } from "@/lib/timetable/swapRoute";
import type { BaseLesson } from "@/lib/timetable/types";

// 2026-11-16 = 월요일
const MON = "2026-11-16";
const TUE = "2026-11-17";
const names = { teacher: (id: number | null) => `T${id}`, subject: (id: number) => `S${id}`, classes: (ids: number[]) => ids.map((c) => `C${c}`).join(",") };
const settings = { periodsPerDay: [3, 3, 3, 3, 3], maxDailyLessons: 5, maxConsecutiveLessons: 3 };

let id = 1;
const L = (weekday: number, period: number, teacherId: number, classId: number): BaseLesson => ({ id: id++, weekday, period, teacherId, subjectId: teacherId, classIds: [classId], roomId: null, groupName: null });

function start(lessons: BaseLesson[], pick: BaseLesson, draft: Draft = {}) {
  const ctx0: BoardContext = { lessons, overrides: [], absences: [], settings, names, dates: [MON, TUE], pending: [] };
  const { occs: base, ctx } = boardBase(ctx0);
  const cur = applyDraft(base, draft, lessons);
  const o = cur.find((x) => x.lessonId === pick.id)!;
  const stage: RouteStage = { draft, cur, source: setMembersOf(cur, o) };
  return { base, ctx, cur, stage };
}

describe("이어 옮기기", () => {
  // 1반: 월1 T1 · 월2 T2 · 월3 T3, T2 는 월1 에 2반 수업이 있어 월1 로 갈 수 없다
  const a = L(1, 1, 1, 1), b = L(1, 2, 2, 1), c = L(1, 3, 3, 1), busy = L(1, 1, 2, 2);
  const all = [a, b, c, busy];

  it("노랑 칸을 누르면 밀려난 수업으로 넘어가고, 화살표는 a→b 하나만", () => {
    const { base, ctx, cur, stage } = start(all, a);
    expect(evaluateSlot(base, cur, ctx, {}, stage.source!, MON, 2).kind).toBe("chain");
    const s1 = nextStage(base, all, stage, { d: MON, p: 2 }, {});
    expect(s1.source?.map((o) => o.lessonId)).toEqual([b.id]);
    expect(routeArrows(cur, s1)).toEqual([{ from: slotKey(MON, 1), to: slotKey(MON, 2), two: false, classIds: [1] }]);
  });

  it("c 를 고르면 a→b→c→a 로 이어지고 겹침이 없다", () => {
    const { base, ctx, cur, stage } = start(all, a);
    const st = routeStages(base, all, stage, [{ d: MON, p: 2 }, { d: MON, p: 3 }]);
    expect(st).toHaveLength(3);
    expect(st[2].source).toBeNull();
    expect(draftErrors(ctx, st[2].draft)).toEqual([]);
    const k = (p: number) => slotKey(MON, p);
    expect(new Set(routeArrows(cur, st[2]).map((x) => `${x.from}>${x.to}${x.two}`))).toEqual(new Set([`${k(1)}>${k(2)}false`, `${k(2)}>${k(3)}false`, `${k(3)}>${k(1)}false`]));
  });

  it("빈 시간으로 끝나면 돌아오는 화살표가 없다", () => {
    const { base, ctx, cur, stage } = start(all, a);
    const st = routeStages(base, all, stage, [{ d: MON, p: 2 }, { d: TUE, p: 1 }]);
    expect(st[2].source).toBeNull();
    expect(draftErrors(ctx, st[2].draft)).toEqual([]);
    expect(routeArrows(cur, st[2])).toHaveLength(2);
  });

  it("바로 맞바꾸면 양쪽 화살촉 하나로", () => {
    const { base, cur, stage } = start(all, a);
    const s1 = nextStage(base, all, stage, { d: MON, p: 3 }, {});
    expect(s1.source).toBeNull();
    expect(routeArrows(cur, s1)).toEqual([{ from: slotKey(MON, 1), to: slotKey(MON, 3), two: true, classIds: [1, 1] }]);
  });

  it("고른 선생님의 다른 반 수업과 겹치면 그 수업을 이어서 옮긴다", () => {
    const x = L(1, 1, 1, 1), y = L(1, 2, 5, 1), mine = L(1, 2, 1, 2);
    const list = [x, y, mine];
    const { base, cur, stage } = start(list, x);
    const s1 = nextStage(base, list, stage, { d: MON, p: 2 }, {});
    expect(s1.source?.map((o) => o.lessonId)).toEqual([mine.id]);
    expect(routeArrows(cur, s1).map((r) => r.two)).toEqual([true]);
  });

  it("밀려난 수업과 고른 선생님의 다른 수업이 모두 겹치면 둘 다 차례로 풀게 한다", () => {
    const x = L(1, 1, 1, 1), y = L(1, 2, 2, 1), yBusy = L(1, 1, 2, 3), mine = L(1, 2, 1, 2);
    const list = [x, y, yBusy, mine];
    const { base, ctx, stage } = start(list, x);
    const st = routeStages(base, list, stage, [{ d: MON, p: 2 }, { d: TUE, p: 1 }, { d: TUE, p: 2 }]);
    expect(st.map((s) => s.source?.[0].lessonId ?? null)).toEqual([x.id, y.id, mine.id, null]);
    expect(draftErrors(ctx, st[3].draft)).toEqual([]);
  });

  it("시작하기 전부터 있던 겹침은 이어 가지 않는다", () => {
    // z 를 먼저 월1 → 화1 로 옮겨 T7 의 2반 수업과 겹쳐 둔 상태
    const z = L(1, 3, 7, 4), zBusy = L(2, 1, 7, 5), x = L(1, 1, 1, 1), y = L(1, 2, 6, 1);
    const list = [z, zBusy, x, y];
    const draft: Draft = { [`${z.id}@${MON}`]: { lessonId: z.id, date: MON, targetDate: TUE, targetPeriod: 1 } };
    const { base, stage } = start(list, x, draft);
    expect(nextStage(base, list, stage, { d: MON, p: 2 }, draft).source).toBeNull();
  });
});
