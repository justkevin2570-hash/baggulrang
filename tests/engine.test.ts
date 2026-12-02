import { describe, expect, it } from "vitest";
import { buildOccurrences, findVacancies, validateOps } from "@/lib/timetable/effective";
import { chainShapeErrors, evaluateChain, recommend, type RecommendContext } from "@/lib/timetable/recommend";
import type { BaseLesson, Override } from "@/lib/timetable/types";

// 2026-11-16 = 월요일
const MON = "2026-11-16";
const TUE = "2026-11-17";

const names = {
  teacher: (id: number | null) => `T${id}`,
  subject: (id: number) => `S${id}`,
  classes: (ids: number[]) => ids.map((c) => `C${c}`).join(","),
};
const settings = { periodsPerDay: [3, 3, 3, 3, 3], maxDailyLessons: 5, maxConsecutiveLessons: 3 };

let nextId = 1;
const L = (weekday: number, period: number, teacherId: number, subjectId: number, classIds: number[], groupName: string | null = null): BaseLesson => ({
  id: nextId++, weekday, period, teacherId, subjectId, classIds, roomId: null, groupName,
});

function ctx(lessons: BaseLesson[], extra: Partial<RecommendContext> = {}): RecommendContext {
  return {
    lessons, overrides: [], absences: [], settings, names,
    substituteCounts: new Map(), activeTeacherIds: [1, 2, 3, 4, 5, 6], ...extra,
  };
}

describe("실제 시간표 계산", () => {
  it("이동된 수업은 원래 자리에서 빠지고 새 자리에 나타난다", () => {
    const a = L(1, 1, 1, 1, [1]);
    const ov: Override = { id: 1, bundleId: 1, lessonId: a.id, date: MON, targetDate: TUE, targetPeriod: 2, teacherId: null, status: "normal" };
    expect(buildOccurrences([a], [ov], [MON])).toHaveLength(0);
    const tue = buildOccurrences([a], [ov], [TUE]);
    expect(tue).toHaveLength(1);
    expect(tue[0]).toMatchObject({ date: TUE, period: 2, moved: true, origDate: MON });
  });

  it("관리자가 삭제한 수업은 결강처럼 빠지고 removed 로 표시되며, 그 칸으로 다른 수업을 옮길 수 있다", () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 1, [1]);
    const ov: Override = { id: 1, bundleId: 1, lessonId: a.id, date: MON, targetDate: null, targetPeriod: null, teacherId: null, status: "cancel", removed: true };
    const occs = buildOccurrences([a, b], [ov], [MON]);
    expect(occs.find((o) => o.lessonId === a.id)).toMatchObject({ status: "cancel", removed: true });
    expect(validateOps(ctx([a, b], { overrides: [ov] }), [{ lessonId: b.id, date: MON, targetDate: MON, targetPeriod: 1 }])).toEqual([]);
    // 그냥 결강은 removed 가 아니다
    const plain = buildOccurrences([a], [{ ...ov, removed: false }], [MON]);
    expect(plain[0].removed).toBeUndefined();
  });

  it("복무 중인 교사의 수업을 결원으로 찾는다", () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const occs = buildOccurrences([a, b], [], [MON]);
    const v = findVacancies(occs, [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 3, type: "출장" }]);
    expect(v.map((o) => o.lessonId)).toEqual([a.id]);
  });
});

describe("변경 검증", () => {
  it("교사가 같은 시간에 두 수업을 맡으면 거부", () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 1, 2, 2, [2]);
    const errors = validateOps(ctx([a, b]), [{ lessonId: a.id, date: MON, teacherId: 2 }]);
    expect(errors.join()).toContain("T2");
  });
  it("같은 이동수업 묶음은 학급이 겹쳐도 허용", () => {
    const a = L(1, 1, 1, 1, [1, 2], "선택A");
    const b = L(1, 2, 2, 2, [1, 2], "선택A");
    expect(validateOps(ctx([a, b]), [{ lessonId: b.id, date: MON, targetDate: MON, targetPeriod: 1 }])).toEqual([]);
  });
});

describe("순환 교체(1:1:1)", () => {
  // C1 월요일: 1교시 T1(출장), 2교시 T2, 3교시 T3
  // T2는 1교시에 C3 수업, T1은 3교시에 C2 수업 → 1:1 맞교환은 모두 막힘
  // 1교시 수업 → 2교시, 2교시 수업 → 3교시, 3교시 수업 → 1교시 로 돌리면 가능
  const setup = () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const c = L(1, 3, 3, 3, [1]);
    const t2busy = L(1, 1, 2, 2, [3]);
    const t1busy = L(1, 3, 1, 1, [2]);
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    return { a, b, c, lessons: [a, b, c, t2busy, t1busy], absences };
  };

  it("1:1 맞교환이 막히면 3자 순환 교체를 찾는다", () => {
    const { a, b, c, lessons, absences } = setup();
    const cands = recommend(ctx(lessons, { absences }), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    expect(cands.filter((x) => x.kind === "swap")).toHaveLength(0);
    const cycles = cands.filter((x) => x.kind === "cycle");
    expect(cycles).toHaveLength(1);
    const to = new Map(cycles[0].moves.map((m) => [m.occ.lessonId, m.to.period]));
    expect(to.get(a.id)).toBe(2);
    expect(to.get(b.id)).toBe(3);
    expect(to.get(c.id)).toBe(1);
    expect(validateOps(ctx(lessons, { absences }), cycles[0].ops)).toEqual([]);
    expect(cycles[0].warnings).toContain("선생님 3명이 함께 바뀜");
  });

  it("1:1이 가능하면 1:1이 순환 교체보다 먼저 나온다", () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const c = L(1, 3, 3, 3, [1]);
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    const cands = recommend(ctx([a, b, c], { absences }), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    const firstSwap = cands.findIndex((x) => x.kind === "swap");
    const firstCycle = cands.findIndex((x) => x.kind === "cycle");
    expect(firstSwap).toBeGreaterThanOrEqual(0);
    expect(firstCycle).toBeGreaterThan(firstSwap);
  });

  it("4자 순환 교체도 찾는다", () => {
    // 4교시 하루: 1교시 T1(출장). 1:1, 3자 순환은 모두 막고 4자만 가능하게
    const s4 = { periodsPerDay: [4, 4, 4, 4, 4], maxDailyLessons: 5, maxConsecutiveLessons: 4 };
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const c = L(1, 3, 3, 3, [1]);
    const d = L(1, 4, 4, 4, [1]);
    // 4자 순환: a→2, b→3, c→4, d→1. 다른 고리를 막는다:
    // T2·T3는 1교시에 다른 반 수업(1교시로 못 감), T1은 3·4교시에 다른 반 수업, T4는 2·3교시에 다른 반 수업
    const blocks = [L(1, 1, 2, 2, [2]), L(1, 1, 3, 3, [3]), L(1, 3, 1, 1, [4]), L(1, 4, 1, 1, [5]), L(1, 2, 4, 4, [6]), L(1, 3, 4, 4, [7])];
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    const c4 = { ...ctx([a, b, c, d, ...blocks], { absences }), settings: s4 };
    const cands = recommend(c4, { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    const cycles = cands.filter((x) => x.kind === "cycle");
    expect(cands.some((x) => x.kind === "swap")).toBe(false);
    expect(cycles.some((x) => x.moves.length === 4)).toBe(true);
    const four = cycles.find((x) => x.moves.length === 4)!;
    expect(validateOps(c4, four.ops)).toEqual([]);
  });
});

describe("세트수업은 시간을 옮기지 않는다", () => {
  it("대상이 세트 수업이면 대강·자습만 낸다", () => {
    const g1 = [L(1, 1, 1, 1, [1, 2], "G"), L(1, 1, 2, 2, [1, 2], "G")];
    const other = [L(1, 2, 3, 3, [1]), L(1, 2, 4, 4, [2])];
    const departments = new Map<number, string | null>([[1, "과학"], [2, "과학"], [3, "국어"], [4, "영어"], [5, "과학"], [6, null]]);
    const cands = recommend(ctx([...g1, ...other], { departments }), { lessonId: g1[0].id, origDate: MON }, { includeNextWeek: false });
    expect([...new Set(cands.map((c) => c.kind))].sort()).toEqual(["self_study", "substitute"]);
  });

  it("상대 시간에 세트 수업이 있으면 맞교환·순환 후보에서 뺀다", () => {
    // C1: 월 1교시 일반(T1 출장), 월 2교시 세트, 월 3교시 일반
    const a = L(1, 1, 1, 1, [1]);
    const set = [L(1, 2, 2, 2, [1, 2], "G"), L(1, 2, 3, 3, [1, 2], "G")];
    const c = L(1, 3, 4, 4, [1]);
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    const cands = recommend(ctx([a, ...set, c], { absences }), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    const touchesSet = cands.filter((x) => x.moves.some((m) => set.some((l) => l.id === m.occ.lessonId)));
    expect(touchesSet).toEqual([]);
    expect(cands.some((x) => x.kind === "swap" && x.moves.some((m) => m.occ.lessonId === c.id))).toBe(true);
  });
});

describe("직접 교체 고리(evaluateChain)", () => {
  const setup = () => {
    // 순환 교체 테스트와 같은 판: 1:1은 막히고 1:1:1은 됨
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const c = L(1, 3, 3, 3, [1]);
    const t2busy = L(1, 1, 2, 2, [3]);
    const t1busy = L(1, 3, 1, 1, [2]);
    const other = L(1, 2, 5, 5, [2]);
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    const lessons = [a, b, c, t2busy, t1busy, other];
    const vctx = ctx(lessons, { absences });
    const occs = buildOccurrences(lessons, [], [MON]);
    const occ = (l: { id: number }) => occs.find((o) => o.lessonId === l.id)!;
    const chain = { ctx: vctx, occs, lessonMap: new Map(lessons.map((l) => [l.id, l])), targetWeek: [MON], targetDate: MON, skipTeacher: 1 };
    return { a, b, c, other, occ, chain };
  };

  it("1:1이 막히면 이유를 알려 준다", () => {
    const { a, b, occ, chain } = setup();
    const ev = evaluateChain(chain, [occ(a), occ(b)]);
    expect(ev.ok).toBe(false);
    expect(ev.kind).toBe("swap");
    expect(ev.errors.join(" ")).toContain("T2");
  });

  it("세 명이 돌리면 되는 고리는 확정 가능하고, 고른 순서대로 옮긴다", () => {
    const { a, b, c, occ, chain } = setup();
    const ev = evaluateChain(chain, [occ(a), occ(b), occ(c)]);
    expect(ev.ok).toBe(true);
    expect(ev.kind).toBe("cycle");
    expect(ev.moves.map((m) => [m.occ.lessonId, m.to.period])).toEqual([
      [a.id, 2],
      [b.id, 3],
      [c.id, 1],
    ]);
    expect(ev.warnings).toContain("선생님 3명이 함께 바뀜");
  });

  it("고리 모양이 잘못되면 거부한다", () => {
    const { a, b, c, other, occ } = setup();
    expect(chainShapeErrors([occ(a)])).toEqual(["바꿀 수업을 하나 이상 더 고르세요."]);
    expect(chainShapeErrors([occ(a), occ(a)])).toContain("같은 수업을 두 번 고를 수 없습니다.");
    expect(chainShapeErrors([occ(a), occ(other)])).toContain("같은 학급 수업끼리만 바꿀 수 있습니다.");
    expect(chainShapeErrors([occ(a), occ(b), occ(c), occ(b), occ(a)])[0]).toContain("4개");
  });

  it("세트 수업을 고르면 거부한다", () => {
    const lessons = [L(1, 1, 1, 1, [1]), L(1, 2, 2, 2, [1, 2], "G")];
    const occs = buildOccurrences(lessons, [], [MON]);
    expect(chainShapeErrors(occs)).toContain("세트수업은 시간을 옮길 수 없습니다(대강·자습만 가능).");
  });
});

describe("교체 추천", () => {
  it("같은 날 맞교환을 가장 먼저 추천", () => {
    // C1: 1교시 T1(수학), 2교시 T2(영어). T1이 1교시 출장.
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const c = L(1, 3, 3, 3, [1]);
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    const cands = recommend(ctx([a, b, c], { absences }), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    expect(cands[0].kind).toBe("swap");
    expect(cands[0].ops).toHaveLength(2);
    // 결과 적용 후 결원 없어야 함
    const errors = validateOps(ctx([a, b, c], { absences }), cands[0].ops);
    expect(errors).toEqual([]);
    // 대강, 자습도 후보에 포함
    expect(cands.some((c) => c.kind === "substitute")).toBe(true);
    expect(cands.at(-1)?.kind).toBe("self_study");
  });

  it("상대 교사가 비어 있지 않으면 맞교환하지 않음", () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const busy = L(1, 1, 2, 2, [2]); // T2는 1교시에 C2 수업
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    const cands = recommend(ctx([a, b, busy], { absences }), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    expect(cands.find((c) => c.kind === "swap" && c.moves.some((m) => m.occ.lessonId === b.id))).toBeUndefined();
  });

  it("대강은 같은 교과 교사만 후보로 낸다", () => {
    // T1(국어) 출장. T2(국어), T3(수학)은 1교시 비어 있음
    const a = L(1, 1, 1, 1, [1]);
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    const departments = new Map<number, string | null>([[1, "국어"], [2, "국어"], [3, "수학"], [4, null], [5, null], [6, null]]);
    const cands = recommend(ctx([a], { absences, departments }), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    const subs = cands.filter((c) => c.kind === "substitute").map((c) => c.substituteTeacherId);
    expect(subs).toEqual([2]);
    expect(cands.some((c) => c.kind === "self_study")).toBe(true);
  });

  it("맞교환 후보에는 '담당 교사가 직접 수업' 문구를 붙이지 않는다", () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 1, type: "출장" }];
    const cands = recommend(ctx([a, b], { absences }), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    expect(cands.filter((c) => c.kind === "swap").flatMap((c) => c.merits).some((x) => x.includes("직접 수업"))).toBe(false);
  });

  it("같은 교사·과목·학급 수업끼리는 맞교환 후보로 내지 않음(바뀌는 것이 없음)", () => {
    // 복무 없는 교사가 신청할 때: 월 1교시와 화 1교시 모두 T1의 C1 수학
    const a = L(1, 1, 1, 1, [1]);
    const same = L(2, 1, 1, 1, [1]);
    const other = L(2, 2, 2, 2, [1]);
    const cands = recommend(ctx([a, same, other]), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    expect(cands.find((c) => c.kind === "swap" && c.moves.some((m) => m.occ.lessonId === same.id))).toBeUndefined();
    expect(cands.find((c) => c.kind === "swap" && c.moves.some((m) => m.occ.lessonId === other.id))).toBeDefined();
  });

  it("종일 출장이면 다른 날과 교체", () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = L(1, 2, 2, 2, [1]);
    const tue = L(2, 1, 2, 2, [1]); // 화 1교시 T2 수업
    const absences = [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 3, type: "출장" }];
    const cands = recommend(ctx([a, b, tue], { absences }), { lessonId: a.id, origDate: MON }, { includeNextWeek: false });
    const swaps = cands.filter((c) => c.kind === "swap");
    expect(swaps.length).toBeGreaterThan(0);
    expect(swaps.every((c) => c.moves.find((m) => m.occ.lessonId === a.id)!.to.date !== MON)).toBe(true);
  });
});

describe("없는 교시", () => {
  it("그날 없는 교시로는 기본적으로 옮길 수 없고, 허용하면 한 주 최대 교시까지 옮길 수 있다", () => {
    const a = L(1, 1, 1, 1, [1]);
    const short = { ...settings, periodsPerDay: [2, 3, 3, 3, 3] };
    const op = [{ lessonId: a.id, date: MON, targetDate: MON, targetPeriod: 3 }];
    expect(validateOps(ctx([a], { settings: short }), op).join()).toContain("수업이 없는 교시");
    expect(validateOps(ctx([a], { settings: { ...short, allowExtraSlots: true } }), op)).toEqual([]);
  });
});

describe("'수업 하지 않음' 행사", () => {
  // 학급 1 = 1학년, 학급 2 = 2학년. 월요일 2교시 1학년 행사(수업 하지 않음)
  const gradeOf = (c: number) => c;
  const ev = { id: 9, name: "1학년 수련회", dateFrom: MON, dateTo: MON, periods: [2], scope: "grade" as const, grades: [1], classIds: [], cancelsLessons: true, note: null, createdBy: null, createdByName: null };

  it("행사 시간 수업은 결원으로 치지 않는다", async () => {
    const { markEventOff } = await import("@/lib/timetable/events");
    const a = L(1, 2, 1, 1, [1]);
    const occs = markEventOff(buildOccurrences([a], [], [MON]), [ev], gradeOf);
    expect(occs[0].eventOff).toBe("1학년 수련회");
    expect(findVacancies(occs, [{ id: 1, teacherId: 1, date: MON, periodFrom: 1, periodTo: 3, type: "출장" }])).toEqual([]);
  });

  it("행사 시간 수업은 옮길 수 없고, 그 시간으로 옮겨 올 수도 없다", () => {
    const inEvent = L(1, 2, 1, 1, [1]);
    const other = L(1, 1, 2, 2, [1]);
    const grade2 = L(1, 1, 3, 3, [2]);
    const c = { ...ctx([inEvent, other, grade2]), events: [ev], gradeOf };
    expect(validateOps(c, [{ lessonId: inEvent.id, date: MON, targetDate: MON, targetPeriod: 3 }])[0]).toContain("행사로 수업이 없는 시간의 수업");
    expect(validateOps(c, [{ lessonId: other.id, date: MON, targetDate: MON, targetPeriod: 3 }])).toEqual([]);
    expect(validateOps(c, [{ lessonId: other.id, date: MON, targetDate: MON, targetPeriod: 2 }]).join()).toContain("그 시간은 '1학년 수련회' 행사로 수업이 없습니다");
    // 2학년 반은 대상이 아니어서 그 시간으로 옮길 수 있다
    expect(validateOps(c, [{ lessonId: grade2.id, date: MON, targetDate: MON, targetPeriod: 2 }])).toEqual([]);
  });

  it("함께 적기 행사는 아무것도 막지 않는다", () => {
    const inEvent = L(1, 2, 1, 1, [1]);
    const c = { ...ctx([inEvent]), events: [{ ...ev, cancelsLessons: false }], gradeOf };
    expect(validateOps(c, [{ lessonId: inEvent.id, date: MON, targetDate: MON, targetPeriod: 3 }])).toEqual([]);
  });
});

describe("관리자 수업 편집(이 날만 과목·특별실)", () => {
  it("덮어쓴 과목·특별실로 보이고 edited 표시", () => {
    const a = L(1, 1, 1, 1, [1]);
    const ov: Override = { id: 1, bundleId: 1, lessonId: a.id, date: MON, targetDate: null, targetPeriod: null, teacherId: null, status: "normal", subjectId: 7, roomId: 3 };
    const [o] = buildOccurrences([a], [ov], [MON]);
    expect(o).toMatchObject({ subjectId: 7, roomId: 3, edited: true, moved: false, substituted: false });
  });
  it("과목을 원래대로 두면 edited 아님", () => {
    const a = L(1, 1, 1, 1, [1]);
    const ov: Override = { id: 1, bundleId: 1, lessonId: a.id, date: MON, targetDate: null, targetPeriod: 2, teacherId: null, status: "normal", subjectId: null, roomId: null };
    const [o] = buildOccurrences([a], [ov], [MON]);
    expect(o.subjectId).toBe(1);
    expect(o.edited).toBeUndefined();
  });
  it("특별실을 바꿔 같은 시간 특별실이 겹치면 검사에서 잡힌다", () => {
    const a = L(1, 1, 1, 1, [1]);
    const b = { ...L(1, 1, 2, 2, [2]), roomId: 5 };
    const errs = validateOps(ctx([a, b]), [{ lessonId: a.id, date: MON, roomId: 5 }]);
    expect(errs.join()).toContain("특별실");
  });
});
