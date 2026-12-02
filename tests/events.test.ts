import { describe, expect, it } from "vitest";
import { affectedOccurrences, canEditEvent, eventDatesLabel, eventOnSlot, eventPeriodsLabel, eventScopeLabel, eventsForCell, eventTooltip, type SchoolEvent } from "@/lib/timetable/events";

// 학급 id → 학년: 1~3 = 1학년, 4~6 = 2학년
const gradeOf = (c: number) => (c <= 3 ? 1 : c <= 6 ? 2 : undefined);
const E = (over: Partial<SchoolEvent>): SchoolEvent => ({
  id: 1,
  name: "체육대회",
  dateFrom: "2026-11-26",
  dateTo: "2026-11-27",
  periods: [5, 6, 7],
  scope: "all",
  grades: [],
  classIds: [],
  cancelsLessons: false,
  note: null,
  createdBy: null,
  createdByName: null,
  ...over,
});

describe("행사 범위", () => {
  it("관리자가 뺀 칸(skips)에는 걸리지 않는다", () => {
    const ev = E({ skips: [{ date: "2026-11-26", period: 6 }] });
    expect(eventOnSlot(ev, "2026-11-26", 6)).toBe(false);
    expect(eventOnSlot(ev, "2026-11-26", 5)).toBe(true);
    expect(eventOnSlot(ev, "2026-11-27", 6)).toBe(true);
    expect(eventsForCell([ev], "2026-11-26", 6, [1], gradeOf)).toHaveLength(0);
  });
  it("기간 안 날짜와 고른 교시에만 걸린다", () => {
    const ev = E({});
    expect(eventOnSlot(ev, "2026-11-26", 5)).toBe(true);
    expect(eventOnSlot(ev, "2026-11-27", 7)).toBe(true);
    expect(eventOnSlot(ev, "2026-11-26", 4)).toBe(false);
    expect(eventOnSlot(ev, "2026-11-25", 5)).toBe(false);
    expect(eventOnSlot(ev, "2026-11-30", 5)).toBe(false);
  });
  it("교시가 비어 있으면 종일", () => {
    const ev = E({ periods: [] });
    expect(eventOnSlot(ev, "2026-11-26", 1)).toBe(true);
    expect(eventOnSlot(ev, "2026-11-27", 9)).toBe(true);
  });
});

describe("칸에 적을 행사", () => {
  const all = E({ id: 1 });
  const grade1 = E({ id: 2, name: "1학년 수련회", scope: "grade", grades: [1] });
  const class5 = E({ id: 3, name: "2-2 진로 체험", scope: "class", classIds: [5] });
  const events = [all, grade1, class5];

  it("학급 칸: 그 학급이 대상인 행사만", () => {
    expect(eventsForCell(events, "2026-11-26", 5, [2], gradeOf).map((e) => e.id)).toEqual([1, 2]);
    expect(eventsForCell(events, "2026-11-26", 5, [5], gradeOf).map((e) => e.id)).toEqual([1, 3]);
    expect(eventsForCell(events, "2026-11-26", 5, [6], gradeOf).map((e) => e.id)).toEqual([1]);
  });
  it("선생님 빈 칸: 전체 행사만", () => {
    expect(eventsForCell(events, "2026-11-26", 6, [], gradeOf).map((e) => e.id)).toEqual([1]);
  });
  it("세트수업처럼 여러 반이면 하나라도 대상이면 적는다", () => {
    expect(eventsForCell(events, "2026-11-26", 6, [4, 5], gradeOf).map((e) => e.id)).toEqual([1, 3]);
  });
  it("범위 밖이면 없음", () => {
    expect(eventsForCell(events, "2026-11-26", 1, [2], gradeOf)).toEqual([]);
  });
});

describe("표시 문구", () => {
  it("교시", () => {
    expect(eventPeriodsLabel([])).toBe("종일");
    expect(eventPeriodsLabel([7, 5, 6])).toBe("5~7교시");
    expect(eventPeriodsLabel([1, 3])).toBe("1·3교시");
    expect(eventPeriodsLabel([3])).toBe("3교시");
  });
  it("기간·대상", () => {
    expect(eventDatesLabel(E({}))).toBe("11.26~11.27");
    expect(eventDatesLabel(E({ dateTo: "2026-11-26" }))).toBe("11.26");
    const cls = (ids: number[]) => ids.map((i) => `C${i}`).join(",");
    expect(eventScopeLabel(E({}), cls)).toBe("전체");
    expect(eventScopeLabel(E({ scope: "grade", grades: [2, 1] }), cls)).toBe("1·2학년");
    expect(eventScopeLabel(E({ scope: "class", classIds: [4, 5] }), cls)).toBe("C4,C5");
    expect(eventTooltip(E({ note: "우천 시 강당", createdByName: "오혜진" }), cls)).toBe("행사: 체육대회 · 11.26~11.27 · 5~7교시 · 전체 · 수업과 함께 · 우천 시 강당 · 등록 오혜진");
  });
});

describe("걸리는 수업 · 수정 권한", () => {
  it("대상 학급 수업만 센다(세트수업은 한 반이라도 대상이면)", () => {
    const occs = [
      { date: "2026-11-26", period: 5, classIds: [1] },
      { date: "2026-11-26", period: 5, classIds: [4, 5] },
      { date: "2026-11-26", period: 4, classIds: [1] },
      { date: "2026-11-26", period: 6, classIds: [6] },
    ];
    expect(affectedOccurrences(E({ scope: "all" }), occs, gradeOf)).toHaveLength(3);
    expect(affectedOccurrences(E({ scope: "grade", grades: [1] }), occs, gradeOf)).toHaveLength(1);
    expect(affectedOccurrences(E({ scope: "class", classIds: [5] }), occs, gradeOf)).toHaveLength(1);
  });
  it("관리자는 모든 행사, 권한 교사는 본인 행사만", () => {
    const admin = { id: 1, role: "admin" as const, canManageEvents: false };
    const t = { id: 2, role: "teacher" as const, canManageEvents: true };
    const plain = { id: 3, role: "teacher" as const, canManageEvents: false };
    expect(canEditEvent(admin, { createdBy: 2 })).toBe(true);
    expect(canEditEvent(t, { createdBy: 2 })).toBe(true);
    expect(canEditEvent(t, { createdBy: 1 })).toBe(false);
    expect(canEditEvent(plain, { createdBy: 3 })).toBe(false);
  });
});

describe("조사", () => {
  it("받침에 맞춰 을/를", async () => {
    const { quoteEul } = await import("@/lib/timetable/events");
    expect(quoteEul("체육대회")).toBe("'체육대회'를");
    expect(quoteEul("학부모 공개수업")).toBe("'학부모 공개수업'을");
    expect(quoteEul("학생 안전교육(방송)")).toBe("'학생 안전교육(방송)'을");
  });
});

describe("신청이 행사에 걸리는지", () => {
  it("옮기는 수업의 원래 자리나 옮겨 갈 자리가 행사 시간이면", async () => {
    const { opsHitEvent } = await import("@/lib/timetable/events");
    const lessons = new Map([
      [1, { period: 5, classIds: [1] }],
      [2, { period: 1, classIds: [1] }],
      [3, { period: 1, classIds: [5] }],
    ]);
    const ev = E({ scope: "grade", grades: [1] }); // 11.26~27 5~7교시 1학년
    expect(opsHitEvent([{ lessonId: 1, date: "2026-11-26", targetPeriod: 2 }], ev, lessons, gradeOf)).toBe(true);
    expect(opsHitEvent([{ lessonId: 2, date: "2026-11-26", targetPeriod: 6 }], ev, lessons, gradeOf)).toBe(true);
    expect(opsHitEvent([{ lessonId: 2, date: "2026-11-26", targetPeriod: 3 }], ev, lessons, gradeOf)).toBe(false);
    expect(opsHitEvent([{ lessonId: 3, date: "2026-11-26", targetPeriod: 6 }], ev, lessons, gradeOf)).toBe(false);
  });
});
