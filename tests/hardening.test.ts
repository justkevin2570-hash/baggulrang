import { describe, expect, it } from "vitest";
import { buildOccurrences, lessonOn, slotConflicts, validateOps } from "@/lib/timetable/effective";
import type { BaseLesson, Occurrence } from "@/lib/timetable/types";

// 2026-11-16 = 월요일
const MON = "2026-11-16";
const NEXT_MON = "2026-11-23";
const TUE = "2026-11-17";

const names = {
  teacher: (id: number | null) => `T${id}`,
  subject: (id: number) => `S${id}`,
  classes: (ids: number[]) => ids.map((c) => `C${c}`).join(","),
};
const settings = { periodsPerDay: [3, 3, 3, 3, 3], maxDailyLessons: 5, maxConsecutiveLessons: 3 };
let nextId = 1000;
const L = (weekday: number, period: number, teacherId: number, classIds: number[], extra: Partial<BaseLesson> = {}): BaseLesson => ({
  id: nextId++, weekday, period, teacherId, subjectId: 1, classIds, roomId: null, groupName: null, ...extra,
});

describe("수업이 있는 기간(시간표가 학기 중에 바뀔 때)", () => {
  it("끝난 수업은 끝난 날까지만, 새 수업은 시작한 날부터 나온다", () => {
    const old = L(1, 1, 1, [1], { validTo: "2026-11-22" });
    const neu = L(1, 1, 2, [1], { validFrom: "2026-11-23" });
    expect(lessonOn(old, MON)).toBe(true);
    expect(lessonOn(old, NEXT_MON)).toBe(false);
    expect(buildOccurrences([old, neu], [], [MON]).map((o) => o.teacherId)).toEqual([1]);
    expect(buildOccurrences([old, neu], [], [NEXT_MON]).map((o) => o.teacherId)).toEqual([2]);
  });

  it("기간이 비어 있으면 언제나 있는 수업", () => {
    expect(lessonOn({}, MON)).toBe(true);
    expect(lessonOn({ validFrom: null, validTo: null }, MON)).toBe(true);
  });

  it("끝난 뒤 날짜로는 그 수업을 바꿀 수 없다", () => {
    const old = L(1, 1, 1, [1], { validTo: "2026-11-22" });
    const errors = validateOps({ lessons: [old], overrides: [], absences: [], settings, names }, [{ lessonId: old.id, date: NEXT_MON, targetDate: "2026-11-24", targetPeriod: 2 }]);
    expect(errors.join()).toContain("그 날짜에는 없는 수업");
  });
});

describe("지난 수업", () => {
  const a = L(1, 1, 1, [1]);
  const ctx = { lessons: [a], overrides: [], absences: [], settings, names };
  it("이미 지난 수업은 옮기기도 대강·자습도 할 수 없다", () => {
    const now = { date: MON, period: 2 };
    expect(validateOps({ ...ctx, now }, [{ lessonId: a.id, date: MON, targetDate: TUE, targetPeriod: 1 }]).join()).toContain("이미 지난 수업");
    expect(validateOps({ ...ctx, now }, [{ lessonId: a.id, date: MON, status: "self_study" }]).join()).toContain("이미 지난 수업");
  });
  it("아직 시작하지 않은 수업은 된다, now 없이(관리자 수업 편집)도 된다", () => {
    expect(validateOps({ ...ctx, now: { date: MON, period: 1 } }, [{ lessonId: a.id, date: MON, status: "self_study" }])).toEqual([]);
    expect(validateOps(ctx, [{ lessonId: a.id, date: MON, status: "self_study" }])).toEqual([]);
  });
});

describe("특별실 겹침", () => {
  const occ = (lesson: BaseLesson): Occurrence => buildOccurrences([lesson], [], [MON])[0];
  it("같은 묶음(코티칭·세트)이 한 특별실을 함께 쓰는 것은 겹침이 아니다", () => {
    const a = occ(L(1, 1, 1, [1], { roomId: 7, groupName: "1-1 코티칭" }));
    const b = occ(L(1, 1, 2, [1], { roomId: 7, groupName: "1-1 코티칭" }));
    expect(slotConflicts([a, b], names)).toEqual([]);
  });
  it("서로 다른 수업이 같은 특별실이면 겹침", () => {
    const a = occ(L(1, 1, 1, [1], { roomId: 7 }));
    const b = occ(L(1, 1, 2, [2], { roomId: 7 }));
    expect(slotConflicts([a, b], names).join()).toContain("특별실");
  });
});

