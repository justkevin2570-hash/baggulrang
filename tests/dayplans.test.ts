import { afterEach, describe, expect, it } from "vitest";
import { lessonWeekday, setDayPlans, weekdayOf } from "@/lib/timetable/dates";
import { buildOccurrences, periodsOn, validateOps } from "@/lib/timetable/effective";
import type { BaseLesson } from "@/lib/timetable/types";

// 2026-11-30 = 월, 12-01 = 화
const MON = "2026-11-30";
const TUE = "2026-12-01";
const names = { teacher: (id: number | null) => `T${id}`, subject: (id: number) => `S${id}`, classes: (ids: number[]) => ids.join(",") };
const L = (id: number, weekday: number, period: number, teacherId: number, classIds = [1]): BaseLesson => ({ id, weekday, period, teacherId, subjectId: teacherId, classIds, roomId: null, groupName: null });
const lessons = [L(1, 1, 1, 10), L(2, 1, 2, 11), L(3, 2, 1, 12)];
const settings = { periodsPerDay: [7, 6, 7, 7, 5], maxDailyLessons: 5, maxConsecutiveLessons: 3 };

afterEach(() => setDayPlans({}));

describe("요일 바꾸기", () => {
  it("화요일을 월요일 시간표로 하면 화요일에 월요일 수업이 나온다(날짜 글자는 화요일 그대로)", () => {
    setDayPlans({ [TUE]: 1 });
    expect(lessonWeekday(TUE)).toBe(1);
    expect(weekdayOf(TUE)).toBe(2);
    const occs = buildOccurrences(lessons, [], [MON, TUE]);
    expect(occs.filter((o) => o.date === TUE).map((o) => o.lessonId).sort()).toEqual([1, 2]);
    expect(occs.filter((o) => o.date === MON).map((o) => o.lessonId).sort()).toEqual([1, 2]);
    expect(occs.some((o) => o.lessonId === 3)).toBe(false);
  });
  it("교시 수도 바꾼 요일을 따른다", () => {
    setDayPlans({ [TUE]: 5 });
    expect(periodsOn(settings, TUE)).toBe(5);
    setDayPlans({});
    expect(periodsOn(settings, TUE)).toBe(6);
  });
  it("그날 교체는 바꾼 요일 수업으로 검사한다", () => {
    setDayPlans({ [TUE]: 1 });
    const ctx = { lessons, overrides: [], absences: [], settings, names };
    // 월요일 수업(1)을 화요일 날짜로 대강: 통과
    expect(validateOps(ctx, [{ lessonId: 1, date: TUE, teacherId: 13 }])).toEqual([]);
    // 원래 화요일 수업(3)은 그날 없음
    expect(validateOps(ctx, [{ lessonId: 3, date: TUE, teacherId: 13 }]).join()).toContain("요일");
  });
});
