import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readXlsx } from "@/lib/import/xlsx";
import { writeXlsx } from "@/lib/import/xlsxWrite";
import { parseTeacherSheet, splitSetLabel, type ImportLesson } from "@/lib/import/teacherSheet";
import { buildImportPlan, type ExistingData } from "@/lib/import/plan";
import { buildTeacherSheet, termLabel } from "@/lib/import/exportSheet";
import { subjectHint } from "@/lib/import/subjectNames";

// 실제 학교 양식에서 이름만 바꾼 파일(교사01…, 겸임 표기 "(겸)")
const fixture = () => readXlsx(new Uint8Array(readFileSync(path.join(__dirname, "fixtures", "teacher-timetable.xlsx"))))[0];

describe("전체 교사 시간표 양식 읽기", () => {
  const r = parseTeacherSheet(fixture());

  it("머리글·교사·학급", () => {
    expect(r.title).toBe("전체 교사 시간표");
    expect(r.term).toBe("2026학년도 2학기");
    expect(r.periodsPerDay).toEqual([7, 7, 7, 7, 6]);
    expect(r.teachers).toHaveLength(43);
    expect(r.teachers[0]).toMatchObject({ name: "교사01", order: 1, homeroom: "1-6", hours: 15 });
    expect(r.classes).toHaveLength(18);
  });

  it("모든 반이 동아리 2시간을 빼고 빈칸 없이 32시간(반 없는 동아 칸은 넣지 않음)", () => {
    for (const c of r.classes) {
      const slots = new Set(r.lessons.filter((l) => l.classes.includes(c)).map((l) => `${l.weekday}|${l.period}`));
      expect(slots.size, c).toBe(32);
      expect(slots.has("3|6") || slots.has("3|7"), c).toBe(false);
    }
  });

  it("세트수업: 같은 시간·학년·세트는 그 학년 반을 함께 맡는다", () => {
    const set = r.lessons.filter((l) => l.groupName === "3학년 A세트" && l.weekday === 1 && l.period === 7);
    expect(set.length).toBeGreaterThan(1);
    for (const l of set) expect(l.classes).toEqual(["3-1", "3-2", "3-3", "3-4", "3-5", "3-6"]);
    expect(new Set(set.map((l) => l.displayClass)).size).toBe(set.length);
    expect(set.map((l) => l.subject)).toContain("세계사");
  });

  it("코티칭은 같은 반 영어 수업과 묶는다", () => {
    const co = r.lessons.filter((l) => l.groupName?.endsWith("코티칭"));
    expect(co.length).toBeGreaterThan(0);
    for (const l of co) {
      const partner = r.lessons.filter((x) => x !== l && x.weekday === l.weekday && x.period === l.period && x.classes[0] === l.classes[0]);
      expect(partner.length).toBe(1);
      expect(partner[0].groupName).toBe(l.groupName);
    }
  });

  it("자율·진로는 담임 반 수업, 반 없는 동아는 넣지 않고, 괄호 칸(겸임)은 교체 불가 시간으로", () => {
    const self = r.lessons.find((l) => l.teacher === "교사01" && l.subject === "자율");
    expect(self).toMatchObject({ classes: ["1-6"], displayClass: null });
    expect(r.warnings.some((w) => w.includes("'동아' 칸"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("교체 불가 시간으로 넣습니다(교사30)"))).toBe(true);
    expect(r.teachers.find((t) => t.name === "교사30")).toMatchObject({ blockLabel: "겸임", blocks: expect.arrayContaining([{ weekday: 2, period: 5 }]) });
    expect(r.lessons.some((l) => l.subject.startsWith("("))).toBe(false);
    expect(r.lessons.some((l) => l.subject === "공강")).toBe(true);
  });

  it("점검표(엑셀이 계산해 저장한 값)와 시수로 읽은 칸을 확인한다", () => {
    // 점검표는 COUNTIF 수식이라, 엑셀에서 한 번 저장한 파일에만 값이 들어 있다(없으면 이 확인은 건너뜀)
    expect(r.checks).toEqual(["선생님 43명의 시수 칸과 시간표 칸 수가 모두 맞습니다."]);
    const saved = () => readXlsx(new Uint8Array(readFileSync(path.join(__dirname, "fixtures", "teacher-timetable-saved.xlsx"))))[0];
    expect(parseTeacherSheet(saved()).checks).toEqual(["선생님 43명의 시수 칸과 시간표 칸 수가 모두 맞습니다.", "점검표(반 18개 × 34시간)와 읽은 칸이 모두 일치합니다."]);
    expect(r.warnings.some((w) => w.includes("시수 칸은"))).toBe(false);
    // 한 칸을 일부러 지우면 점검표와 시수 둘 다 잡아낸다
    const s = saved();
    const row = s.rows.findIndex((x) => x[1] === "교사01");
    s.rows[row][3] = "";
    s.rows[row + 1][3] = "";
    const broken = parseTeacherSheet(s);
    expect(broken.checks?.some((c) => c.includes("점검표"))).toBe(false);
    expect(broken.warnings).toContainEqual(expect.stringContaining("점검표(맨 아래 0·1·2 표)와 다른 곳 1칸: 1-1 월 2교시(점검표 1, 읽은 칸 0)"));
    expect(broken.warnings).toContainEqual(expect.stringContaining("교사01: 시수 칸은 15시간인데 시간표 칸을 세면 14시간"));
  });

  it("코티칭 칸은 짝 수업 과목명 그대로 적는다", () => {
    const co = r.lessons.filter((l) => l.groupName?.endsWith("코티칭"));
    expect(new Set(co.map((l) => l.subject))).toEqual(new Set(["공통영어", "영어Ⅱ"]));
    expect(r.lessons.some((l) => l.subject === "코티칭")).toBe(false);
  });

  it("잘린 과목 이름의 정식 이름 후보", () => {
    expect(subjectHint("사회문")).toMatchObject({ preset: null, needsChoice: true, candidates: ["사회·문화", "사회문제 탐구"] });
    expect(subjectHint("음악감")).toMatchObject({ preset: "음악 감상과 비평", needsChoice: false });
    expect(subjectHint("통합사회")).toMatchObject({ preset: "통합사회", needsChoice: false });
    expect(subjectHint("자율")).toMatchObject({ preset: "자율활동", needsChoice: false });
    expect(subjectHint("공통영어(코티칭)").candidates).toEqual(["공통영어1(코티칭)", "공통영어2(코티칭)"]);
    expect(subjectHint("공강")).toMatchObject({ preset: null, needsChoice: false, candidates: [] });
  });

  it("세트 표기", () => {
    expect(splitSetLabel("A세계사")).toEqual({ set: "A", subject: "세계사" });
    expect(splitSetLabel("D")).toEqual({ set: "D", subject: "" });
    expect(splitSetLabel("AI기초")).toEqual({ set: null, subject: "AI기초" });
    expect(splitSetLabel("통합사회")).toEqual({ set: null, subject: "통합사회" });
  });

  it("내려받은 엑셀을 다시 읽으면 같은 시간표", () => {
    const ids = new Map(r.teachers.map((t, i) => [t.name, i + 1]));
    const sheet = buildTeacherSheet({
      term: r.term!,
      periodsPerDay: r.periodsPerDay,
      teachers: r.teachers.map((t) => ({ id: ids.get(t.name)!, name: t.name, homeroom: t.homeroom, note: t.note, blocks: t.blocks?.map((b) => ({ ...b, label: t.blockLabel ?? null })) })),
      lessons: r.lessons.map((l) => ({ ...l, teacherId: ids.get(l.teacher)! })),
      classes: r.classes,
    });
    const again = parseTeacherSheet(readXlsx(writeXlsx(sheet))[0]);
    const norm = (ls: ImportLesson[]) => ls.map((l) => JSON.stringify([l.weekday, l.period, l.teacher, l.subject, l.classes, l.groupName, l.displayClass])).sort();
    expect(norm(again.lessons)).toEqual(norm(r.lessons));
    expect(again.teachers).toEqual(r.teachers.map((t) => ({ ...t, hours: again.teachers.find((x) => x.name === t.name)!.hours })));
    expect(again.periodsPerDay).toEqual(r.periodsPerDay);
    expect(again.term).toBe(r.term);
  });

  it("붙여 넣은 제어문자가 섞여도 엑셀이 깨지지 않는다", () => {
    const bad = "사유"+"\u000b"+"<병가>&"+"\u0001";
    const back = readXlsx(writeXlsx({ name: "기록", rows: [[{ v: bad }]] }))[0];
    expect(back.rows[0][0]).toBe("사유<병가>&");
  });

  it("학기 표기", () => {
    expect(termLabel("2026-08-15")).toBe("2026학년도 2학기");
    expect(termLabel("2027-03-02")).toBe("2027학년도 1학기");
    expect(termLabel("2027-01-10")).toBe("2026학년도 2학기");
  });
});

const L = (cls: string | string[], weekday: number, period: number, subject: string, teacher: string, groupName: string | null = null): ImportLesson => {
  const classes = Array.isArray(cls) ? cls : [cls];
  return { weekday, period, subject, teacher, classes, groupName, displayClass: classes[0] };
};

const existing = (): ExistingData => ({
  teachers: [
    { id: 1, name: "김국어", active: true },
    { id: 2, name: "박물리", active: true },
    { id: 3, name: "최화학", active: true },
    { id: 4, name: "이수학", active: true },
  ],
  subjects: [
    { id: 1, name: "국어", shortName: null },
    { id: 2, name: "물리학Ⅰ", shortName: "물리학" },
    { id: 3, name: "화학Ⅰ", shortName: null },
    { id: 4, name: "수학", shortName: null },
  ],
  classes: [
    { id: 1, grade: 2, number: 1 },
    { id: 2, grade: 2, number: 2 },
    { id: 3, grade: 2, number: 3 },
  ],
  lessons: [
    { id: 10, weekday: 1, period: 1, subjectId: 1, teacherId: 1, roomId: 7, groupName: null, displayClassId: 1, classIds: [1] },
    { id: 11, weekday: 1, period: 2, subjectId: 2, teacherId: 2, roomId: null, groupName: "2학년 A세트", displayClassId: 1, classIds: [1, 2, 3] },
    { id: 12, weekday: 1, period: 2, subjectId: 3, teacherId: 3, roomId: null, groupName: "2학년 A세트", displayClassId: 2, classIds: [1, 2, 3] },
    { id: 13, weekday: 2, period: 1, subjectId: 4, teacherId: 4, roomId: null, groupName: null, displayClassId: 1, classIds: [1] },
    { id: 14, weekday: 2, period: 1, subjectId: 1, teacherId: 1, roomId: null, groupName: null, displayClassId: 3, classIds: [3] },
  ],
  periodsPerDay: [7, 7, 7, 7, 7],
});

const scope = ["2-1", "2-2"];

describe("가져오기 계획", () => {
  it("같은 수업은 그대로 두고(특별실 유지), 없어진 수업은 지우고, 파일 밖 학급은 지키고, 새 수업은 넣는다", () => {
    const plan = buildImportPlan(
      [
        L("2-1", 1, 1, "국어", "김국어"),
        L(["2-1", "2-2"], 1, 2, "물리학", "박물리", "2학년 A세트"),
        { ...L(["2-1", "2-2"], 1, 2, "화학Ⅰ", "최화학", "2학년 A세트"), displayClass: "2-2" },
        L("2-2", 1, 1, "음악", "윤음악"),
      ],
      scope,
      existing(),
    );
    expect(plan.errors).toEqual([]);
    expect(plan.deleteIds).toEqual([13]);
    expect(plan.newTeachers).toEqual(["윤음악"]);
    expect(plan.newSubjects).toEqual(["음악"]); // "물리학"은 짧은 이름으로 기존 과목과 맞춰짐
    const byId = new Map(plan.lessons.filter((l) => l.id).map((l) => [l.id, l]));
    expect(byId.get(10)).toMatchObject({ roomId: 7, classes: ["#1"] });
    expect([...byId.get(11)!.classes].sort()).toEqual(["#1", "#2", "#3"]);
    expect(byId.get(11)!.groupName).toBe("2학년 A세트");
    expect(byId.get(14)!.classes).toEqual(["#3"]);
    expect(plan.updateIds).toEqual([]);
    expect(plan.insertCount).toBe(1);
  });

  it("파일의 세트 이름을 쓰고, 표시 반이 바뀌면 수정으로 센다", () => {
    const plan = buildImportPlan(
      [L(["2-1", "2-2"], 1, 2, "물리학", "박물리", "2학년 B세트"), { ...L(["2-1", "2-2"], 1, 2, "화학Ⅰ", "최화학", "2학년 B세트"), displayClass: "2-1" }],
      scope,
      existing(),
    );
    expect(plan.lessons.find((l) => l.id === 11)!.groupName).toBe("2학년 B세트");
    expect(plan.lessons.find((l) => l.id === 12)!.displayClass).toBe("#1");
    expect(plan.updateIds.sort()).toEqual([11, 12]);
  });

  it("같은 시간 교사가 겹치면 반영하지 않는다", () => {
    const plan = buildImportPlan([L("2-1", 1, 3, "국어", "김국어"), L("2-2", 1, 3, "독서", "김국어")], scope, existing());
    expect(plan.errors[0]).toContain("김국어");
  });

  it("파일의 요일별 교시 수를 쓴다", () => {
    const plan = buildImportPlan([L("2-1", 2, 1, "국어", "김국어")], scope, existing(), [7, 7, 7, 7, 6]);
    expect(plan.periodsPerDay).toEqual([7, 7, 7, 7, 6]);
    expect(plan.warnings.some((w) => w.includes("금요일"))).toBe(true);
  });
});
