import { describe, expect, it } from "vitest";
import { formatStamp, isDateStr } from "@/lib/timetable/dates";
import { buildOccurrences } from "@/lib/timetable/effective";
import { absenceSlots, loadWarnings } from "@/lib/timetable/requests";
import type { BaseLesson } from "@/lib/timetable/types";

describe("날짜 확인", () => {
  it("실제로 있는 날짜만 받는다", () => {
    expect(isDateStr("2026-11-24")).toBe(true);
    expect(isDateStr("2028-02-29")).toBe(true);
    expect(isDateStr("2026-02-31")).toBe(false);
    expect(isDateStr("2026-13-45")).toBe(false);
    expect(isDateStr("2026-2-3")).toBe(false);
    expect(isDateStr("abc")).toBe(false);
    expect(isDateStr(undefined)).toBe(false);
  });

  it("시각은 한국 시간으로 영어 없이 적는다", () => {
    expect(formatStamp(new Date("2026-11-23T15:59:00Z"))).toBe("11/24 00:59");
    expect(formatStamp(new Date("2026-03-05T00:05:00Z"))).toBe("3/5 09:05");
    expect(formatStamp(null)).toBe("");
  });
});

/* 화요일(2026-11-24): 교사 1 이 1·2·3교시, 교사 2 가 4교시. 수요일: 교사 1 이 1교시 */
const TUE = "2026-11-24";
const WED = "2026-11-25";
const lesson = (id: number, weekday: number, period: number, teacherId: number, classId: number): BaseLesson => ({
  id,
  weekday,
  period,
  teacherId,
  subjectId: 1,
  roomId: null,
  groupName: null,
  classIds: [classId],
  validFrom: null,
  validTo: null,
});
const lessons = [lesson(1, 2, 1, 1, 10), lesson(2, 2, 2, 1, 11), lesson(3, 2, 3, 1, 12), lesson(4, 2, 4, 2, 10), lesson(5, 3, 1, 1, 10), lesson(6, 3, 2, 2, 11)];
const byId = new Map(lessons.map((l) => [l.id, l]));
const before = buildOccurrences(lessons, [], [TUE, WED]);
const name = (id: number) => `T${id}`;

describe("복무를 적을 칸", () => {
  it("대강으로 넘긴 수업 시간에 적는다", () => {
    expect(absenceSlots(before, [{ lessonId: 1, date: TUE, teacherId: 2 }], byId, 1)).toEqual([{ date: TUE, period: 1 }]);
  });

  it("다른 날로 옮긴 수업의 원래 시간에 적는다", () => {
    expect(absenceSlots(before, [{ lessonId: 2, date: TUE, targetDate: WED, targetPeriod: 3 }], byId, 1)).toEqual([{ date: TUE, period: 2 }]);
  });

  it("그 선생님 수업이 빠지지 않으면 적을 칸이 없다", () => {
    expect(absenceSlots(before, [{ lessonId: 4, date: TUE, teacherId: 1 }], byId, 1)).toEqual([]);
  });
});

describe("주의(하루 수업 수·연속 수업)", () => {
  const settings = { maxDailyLessons: 3, maxConsecutiveLessons: 3 };

  it("기준을 넘게 되면 알려 준다", () => {
    // 교사 1 이 화요일 4교시 대강까지 맡으면 4시간 · 4시간 연속
    const w = loadWarnings(before, [{ lessonId: 4, date: TUE, teacherId: 1 }], byId, settings, name);
    expect(w).toHaveLength(2);
    expect(w[0]).toContain("T1 선생님");
    expect(w[0]).toContain("수업 4시간(기준 3시간)");
    expect(w[1]).toContain("4시간 연속 수업(기준 3시간)");
  });

  it("기준 안이면 아무 말도 하지 않는다", () => {
    expect(loadWarnings(before, [{ lessonId: 6, date: WED, teacherId: 1 }], byId, settings, name)).toEqual([]);
  });

  it("이미 넘어 있던 것이 늘지 않으면 적지 않는다", () => {
    // 기준이 2시간이면 화요일은 원래부터 넘는다: 수요일 수업 하나를 넘겨도 화요일 얘기는 하지 않는다
    expect(loadWarnings(before, [{ lessonId: 5, date: WED, teacherId: 2 }], byId, { maxDailyLessons: 2, maxConsecutiveLessons: 2 }, name)).toEqual([]);
  });
});
