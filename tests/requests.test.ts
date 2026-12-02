import { describe, expect, it } from "vitest";
import { requestRuleErrors, setMoveErrors, substituteErrors } from "@/lib/timetable/requests";
import type { Occurrence } from "@/lib/timetable/types";

const TUE = "2026-11-17";

const occ = (extra: Partial<Occurrence> = {}): Occurrence => ({
  key: `10@${TUE}`,
  lessonId: 10,
  origDate: TUE,
  origPeriod: 3,
  origTeacherId: 1,
  date: TUE,
  period: 3,
  teacherId: 1,
  subjectId: 1,
  roomId: null,
  groupName: null,
  classIds: [3],
  status: "normal",
  moved: false,
  substituted: false,
  ...extra,
});

describe("교체 신청 규칙", () => {
  const swapOps = [
    { lessonId: 10, date: TUE, targetDate: "2026-11-20", targetPeriod: 4 },
    { lessonId: 20, date: "2026-11-20", targetDate: TUE, targetPeriod: 3 },
  ];

  it("본인 수업을 대상으로 한 맞교환은 통과한다(상대 수업은 다른 교사 것이어도 됨)", () => {
    expect(requestRuleErrors(occ(), swapOps, 1)).toEqual([]);
  });

  it("교사 계정이 아니면 막는다", () => {
    expect(requestRuleErrors(occ(), swapOps, null)).toEqual(["교사 계정만 교체를 신청할 수 있습니다."]);
  });

  it("다른 교사의 수업은 신청할 수 없다", () => {
    expect(requestRuleErrors(occ({ teacherId: 2 }), swapOps, 1)).toEqual(["본인 수업만 교체를 신청할 수 있습니다."]);
  });

  it("이미 바뀐 수업도 다시 신청할 수 있다(확정하면 이전 변경은 '다시 바뀜')", () => {
    expect(requestRuleErrors(occ({ overrideId: 5 }), swapOps, 1)).toEqual([]);
  });

  it("대상 수업이 없으면 막는다", () => {
    expect(requestRuleErrors(undefined, swapOps, 1)).toEqual(["대상 수업을 찾을 수 없습니다."]);
  });

  it("변경 내용에 대상 수업이 빠져 있으면 막는다(조작된 요청)", () => {
    expect(requestRuleErrors(occ(), [{ lessonId: 20, date: "2026-11-20", targetDate: TUE, targetPeriod: 3 }], 1)).toContain("신청 내용에 대상 수업이 들어 있지 않습니다.");
  });

  it("결강은 신청할 수 없다", () => {
    expect(requestRuleErrors(occ(), [{ lessonId: 10, date: TUE, status: "cancel" }], 1)).toContain("결강은 신청할 수 없습니다.");
  });
});

describe("대강 교과 제한", () => {
  const lessonTeacher = new Map([[10, 1]]);
  const departments = new Map<number, string | null>([[1, "국어"], [2, "국어"], [3, "수학"], [4, null]]);
  const name = (id: number) => `T${id}`;

  it("같은 교과 교사 대강은 허용", () => {
    expect(substituteErrors([{ lessonId: 10, date: TUE, teacherId: 2 }], lessonTeacher, departments, name)).toEqual([]);
  });

  it("다른 교과 교사 대강은 거부", () => {
    expect(substituteErrors([{ lessonId: 10, date: TUE, teacherId: 3 }], lessonTeacher, departments, name)).toHaveLength(1);
  });

  it("교과가 비어 있으면 같은 교과로 보지 않음", () => {
    expect(substituteErrors([{ lessonId: 10, date: TUE, teacherId: 4 }], lessonTeacher, departments, name)).toHaveLength(1);
  });

  it("자습 감독은 교과와 상관없이 허용, 맞교환(담당 교사 그대로)도 대상 아님", () => {
    expect(substituteErrors([{ lessonId: 10, date: TUE, status: "self_study", teacherId: 3 }], lessonTeacher, departments, name)).toEqual([]);
    expect(substituteErrors([{ lessonId: 10, date: TUE, targetDate: "2026-11-20", targetPeriod: 4 }], lessonTeacher, departments, name)).toEqual([]);
  });
});

describe("세트수업 이동 금지", () => {
  const groups = new Map([
    [10, { groupName: null, classIds: [1] }],
    [20, { groupName: "3학년 선택C", classIds: [13, 14, 15] }],
    [30, { groupName: "1-1 코티칭", classIds: [1] }],
  ]);
  it("세트 수업의 시간을 옮기면 막는다", () => {
    expect(setMoveErrors([{ lessonId: 20, date: TUE, targetDate: "2026-11-20", targetPeriod: 3 }], groups)).toHaveLength(1);
  });
  it("세트 수업의 대강·자습, 일반 수업 이동은 허용", () => {
    expect(setMoveErrors([{ lessonId: 20, date: TUE, teacherId: 5 }], groups)).toEqual([]);
    expect(setMoveErrors([{ lessonId: 20, date: TUE, status: "self_study" }], groups)).toEqual([]);
    expect(setMoveErrors([{ lessonId: 10, date: TUE, targetDate: "2026-11-20", targetPeriod: 3 }], groups)).toEqual([]);
  });
  it("한 반의 코티칭 묶음은 함께 옮길 수 있다", () => {
    expect(setMoveErrors([{ lessonId: 30, date: TUE, targetDate: "2026-11-20", targetPeriod: 3 }], groups)).toEqual([]);
  });
});

describe("신청 범위·기한", () => {
  // 수업 1: 내 수업(월 1교시), 2: 같은 반 다른 선생님(월 2교시), 3: 상관없는 수업(화 3교시), 4: 나와 코티칭(월 1교시)
  const occs: Record<string, { date: string; period: number; teacherId: number }> = {
    "1@2026-11-30": { date: "2026-11-30", period: 1, teacherId: 7 },
    "2@2026-11-30": { date: "2026-11-30", period: 2, teacherId: 8 },
    "3@2026-12-01": { date: "2026-12-01", period: 3, teacherId: 9 },
    "4@2026-11-30": { date: "2026-11-30", period: 1, teacherId: 8 },
  };
  const occOf = (id: number, d: string) => occs[`${id}@${d}`];
  const swap = [
    { lessonId: 1, date: "2026-11-30", targetDate: "2026-11-30", targetPeriod: 2 },
    { lessonId: 2, date: "2026-11-30", targetDate: "2026-11-30", targetPeriod: 1 },
  ];

  it("맞바꾸기·함께 움직이는 코티칭은 된다", async () => {
    const { requestScopeErrors } = await import("@/lib/timetable/requests");
    expect(requestScopeErrors(swap, occOf, 7)).toEqual([]);
    expect(requestScopeErrors([...swap, { lessonId: 4, date: "2026-11-30", targetDate: "2026-11-30", targetPeriod: 2 }], occOf, 7)).toEqual([]);
    expect(requestScopeErrors([{ lessonId: 1, date: "2026-11-30", teacherId: 8 }], occOf, 7)).toEqual([]);
  });
  it("남의 수업 대강·자습은 본인 수업과 함께면 된다", async () => {
    const { requestScopeErrors } = await import("@/lib/timetable/requests");
    expect(requestScopeErrors([...swap, { lessonId: 3, date: "2026-12-01", status: "self_study" as const, teacherId: 7 }], occOf, 7)).toEqual([]);
    expect(requestScopeErrors([...swap, { lessonId: 3, date: "2026-12-01", teacherId: 8, subjectId: 5 }], occOf, 7)).toEqual([]);
  });
  it("이어지지 않는 남의 수업, 바뀌는 것 없는 줄은 안 된다", async () => {
    const { requestScopeErrors } = await import("@/lib/timetable/requests");
    expect(requestScopeErrors([...swap, { lessonId: 3, date: "2026-12-01", targetDate: "2026-12-02", targetPeriod: 5 }], occOf, 7).join()).toContain("이어지지 않는");
    expect(requestScopeErrors([...swap, { lessonId: 3, date: "2026-12-01" }], occOf, 7).join()).toContain("바뀌는 것이 없는");
    expect(requestScopeErrors([{ lessonId: 99, date: "2026-12-01" }], occOf, 7).join()).toContain("없는 수업");
  });
  it("수업 시간이 지난 신청", async () => {
    const { isPastRequest } = await import("@/lib/timetable/requests");
    const periodOf = (id: number) => ({ 1: 1, 2: 2 })[id];
    expect(isPastRequest(swap, periodOf, { date: "2026-11-30", period: 1 })).toBe(false);
    expect(isPastRequest(swap, periodOf, { date: "2026-11-30", period: 2 })).toBe(true);
    expect(isPastRequest(swap, periodOf, { date: "2026-12-01", period: 0 })).toBe(true);
    expect(isPastRequest(swap, periodOf, { date: "2026-11-27", period: 99 })).toBe(false);
  });
});
