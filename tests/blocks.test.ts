import { afterEach, describe, expect, it } from "vitest";
import { setDayPlans } from "@/lib/timetable/dates";
import { buildOccurrences } from "@/lib/timetable/effective";
import { blockAt, blockWarnings, formatBlocks, parseBlockText, type TeacherBlock } from "@/lib/timetable/blocks";
import type { SchoolEvent } from "@/lib/timetable/events";
import type { BaseLesson } from "@/lib/timetable/types";

// 2026-11-30 = 월, 12-01 = 화
const MON = "2026-11-30";
const TUE = "2026-12-01";
const L = (id: number, weekday: number, period: number, teacherId: number, classIds = [1]): BaseLesson => ({ id, weekday, period, teacherId, subjectId: teacherId, classIds, roomId: null, groupName: null });
const lessons = [L(1, 1, 1, 10), L(2, 1, 2, 11, [2]), L(3, 2, 5, 12)];
const byId = new Map(lessons.map((l) => [l.id, l]));
const before = buildOccurrences(lessons, [], [MON, TUE]);
const blocks: TeacherBlock[] = [
  { teacherId: 11, weekday: 1, period: 1, label: "겸임" },
  { teacherId: 12, weekday: 2, period: 5, label: null },
];
const ctx = { blocks, gradeOf: () => 1, teacherName: (id: number) => `T${id}` };
const exam: SchoolEvent = { id: 1, name: "기말고사", dateFrom: MON, dateTo: MON, periods: [2], scope: "all", grades: [], classIds: [], cancelsLessons: false, locksSwaps: true, note: null, createdBy: null, createdByName: null };

afterEach(() => setDayPlans({}));

describe("교체 불가 시간 글로 적기", () => {
  it("여러 모양을 읽는다", () => {
    expect(parseBlockText("화5-7, 목5·6").slots).toEqual([
      { weekday: 2, period: 5 },
      { weekday: 2, period: 6 },
      { weekday: 2, period: 7 },
      { weekday: 4, period: 5 },
      { weekday: 4, period: 6 },
    ]);
    expect(parseBlockText("월요일 3 금 1,2").slots).toEqual([
      { weekday: 1, period: 3 },
      { weekday: 5, period: 1 },
      { weekday: 5, period: 2 },
    ]);
    expect(parseBlockText("  ").slots).toEqual([]);
  });
  it("틀린 것은 알린다", () => {
    expect(parseBlockText("토5").error).toBeTruthy();
    expect(parseBlockText("화7-5").error).toBeTruthy();
    expect(parseBlockText("화5-7 오후").error).toBeTruthy();
    expect(parseBlockText("금7", [7, 7, 7, 7, 6]).error).toContain("금요일은 6교시까지");
  });
  it("다시 글로 만든다", () => {
    expect(formatBlocks(parseBlockText("목5·6, 화7,5,6").slots)).toBe("화5-7, 목5·6");
    expect(formatBlocks(parseBlockText("월1,3").slots)).toBe("월1·3");
  });
});

describe("교체 불가 시간 경고", () => {
  it("요일 바꾸기를 따른다", () => {
    expect(blockAt(blocks, 12, TUE, 5)).toBeTruthy();
    setDayPlans({ [TUE]: 1 });
    expect(blockAt(blocks, 12, TUE, 5)).toBeUndefined();
    expect(blockAt(blocks, 11, TUE, 1)?.label).toBe("겸임");
  });

  it("교체 불가 시간으로 수업을 옮겨 오면 경고(막지는 않음)", () => {
    // T11 수업(월2)을 월1로: T11은 월1이 겸임
    const w = blockWarnings(before, [{ lessonId: 2, date: MON, targetPeriod: 1 }], byId, ctx);
    expect(w).toEqual([expect.stringContaining("T11 선생님은 월 1교시가 교체 불가 시간(겸임)")]);
  });

  it("교체 불가 시간에 대강을 맡겨도 경고", () => {
    const w = blockWarnings(before, [{ lessonId: 1, date: MON, teacherId: 11 }], byId, ctx);
    expect(w.join()).toContain("T11");
  });

  it("상관없는 교체·원래 그 시간 수업은 경고하지 않는다", () => {
    expect(blockWarnings(before, [{ lessonId: 1, date: MON, teacherId: 13 }], byId, ctx)).toEqual([]);
    // T12 의 원래 화5 수업을 다른 반 표시만 바꾸는 것처럼 자리가 그대로면 경고 없음
    expect(blockWarnings(before, [{ lessonId: 3, date: TUE, subjectId: 99 }], byId, ctx)).toEqual([]);
  });

  it("이 날만 교체 불가: 그 날에만 걸리고, 다른 주 같은 요일은 상관없다", () => {
    const day: TeacherBlock[] = [{ teacherId: 13, weekday: 1, period: 1, label: "연수", date: MON }];
    expect(blockAt(day, 13, MON, 1)?.label).toBe("연수");
    expect(blockAt(day, 13, "2026-12-07", 1)).toBeUndefined();
    expect(blockAt(day, 13, MON, 2)).toBeUndefined();
    // 요일 바꾸기와 상관없이 그 날짜
    setDayPlans({ [MON]: 3 });
    expect(blockAt(day, 13, MON, 1)).toBeTruthy();
    setDayPlans({});
    const w = blockWarnings(before, [{ lessonId: 1, date: MON, teacherId: 13 }], byId, { ...ctx, blocks: day });
    expect(w).toEqual([expect.stringContaining("T13 선생님은 11/30(월) 1교시가 교체 불가 시간(연수)입니다(이 날만)")]);
  });

  it("교체 불가 행사 시간의 수업을 옮기거나, 그 시간으로 옮겨 넣으면 경고", () => {
    const c = { ...ctx, blocks: [], events: [exam] };
    expect(blockWarnings(before, [{ lessonId: 2, date: MON, targetPeriod: 4 }], byId, c)).toEqual([expect.stringContaining("'기말고사' 교체 불가 시간")]);
    expect(blockWarnings(before, [{ lessonId: 1, date: MON, targetPeriod: 2 }], byId, c).join()).toContain("기말고사");
    expect(blockWarnings(before, [{ lessonId: 1, date: MON, targetPeriod: 4 }], byId, c)).toEqual([]);
    // 교체 불가를 켜지 않은 행사는 상관없다
    expect(blockWarnings(before, [{ lessonId: 2, date: MON, targetPeriod: 4 }], byId, { ...c, events: [{ ...exam, locksSwaps: false }] })).toEqual([]);
  });
});
