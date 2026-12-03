import { describe, expect, it } from "vitest";
import { canCoverDept, deptOfSubject, guessDepartment, guessEmptyDepartments } from "@/lib/timetable/departments";
import { editKind } from "@/lib/timetable/subjects";
import { substituteErrors } from "@/lib/timetable/requests";

describe("대강할 수 있는 교과", () => {
  it("같은 교과는 된다(빈칸·가운뎃점 차이는 같게 본다)", () => {
    expect(canCoverDept("국어", "국어")).toBe(true);
    expect(canCoverDept("기술 가정", "기술·가정")).toBe(true);
  });
  it("사회 쪽(일반사회·역사·지리·도덕)끼리는 된다", () => {
    expect(canCoverDept("역사", "지리")).toBe(true);
    expect(canCoverDept("일반사회", "도덕")).toBe(true);
    expect(canCoverDept("사회", "역사")).toBe(true);
  });
  it("과학 쪽(물리·화학·생명과학·지구과학)끼리는 된다", () => {
    expect(canCoverDept("물리", "지구과학")).toBe(true);
    expect(canCoverDept("화학", "생명과학")).toBe(true);
  });
  it("그 밖에는 안 된다", () => {
    expect(canCoverDept("음악", "미술")).toBe(false);
    expect(canCoverDept("역사", "물리")).toBe(false);
    expect(canCoverDept("중국어", "일본어")).toBe(false);
    expect(canCoverDept("국어", "한문")).toBe(false);
    expect(canCoverDept(null, null)).toBe(false);
    expect(canCoverDept("", "")).toBe(false);
  });
  it("대강 점검과 과목/교사 수정도 같은 규칙", () => {
    const departments = new Map<number, string | null>([
      [1, "역사"],
      [2, "지리"],
      [3, "음악"],
      [4, "미술"],
    ]);
    const lessonTeacher = new Map([
      [10, 1],
      [20, 3],
    ]);
    const name = (id: number) => `T${id}`;
    expect(substituteErrors([{ lessonId: 10, date: "2026-12-01", teacherId: 2 }], lessonTeacher, departments, name)).toEqual([]);
    expect(substituteErrors([{ lessonId: 20, date: "2026-12-01", teacherId: 4 }], lessonTeacher, departments, name)).toHaveLength(1);
    const subjectDept = new Map([
      [100, "역사"],
      [200, "음악"],
    ]);
    expect(editKind(100, 2, subjectDept, departments)).toBe("substitute");
    expect(editKind(200, 4, subjectDept, departments)).toBe("self_study");
  });
});

describe("과목으로 교과 짐작", () => {
  it("정식 이름", () => {
    expect(deptOfSubject("공통국어1")).toBe("국어");
    expect(deptOfSubject("한국사2")).toBe("역사");
    expect(deptOfSubject("생활과 윤리")).toBe("도덕");
    expect(deptOfSubject("사회·문화")).toBe("일반사회");
    expect(deptOfSubject("물리학Ⅰ")).toBe("물리");
    expect(deptOfSubject("음악 감상과 비평")).toBe("음악");
  });
  it("잘린 이름은 앞글자가 같은 과목이 모두 한 교과일 때만", () => {
    expect(deptOfSubject("사회문")).toBe("일반사회");
    expect(deptOfSubject("음악감")).toBe("음악");
    expect(deptOfSubject("공통국")).toBe("국어");
    expect(deptOfSubject("생활과")).toBeNull(); // 생활과 윤리 / 생활과학 탐구
  });
  it("여러 교과가 가르치는 과목·창체는 모른다", () => {
    expect(deptOfSubject("통합사회1")).toBeNull();
    expect(deptOfSubject("통합과학")).toBeNull();
    expect(deptOfSubject("자율활동")).toBeNull();
    expect(deptOfSubject("공강")).toBeNull();
  });
  it("가장 많이 가르치는 교과, 1등이 둘이면 짐작하지 않음", () => {
    expect(guessDepartment(["통합사회1", "한국사1", "한국사1", "자율"])).toBe("역사");
    expect(guessDepartment(["통합과학1", "통합과학1"])).toBeNull();
    expect(guessDepartment(["국어", "한문"])).toBeNull();
  });
  it("교과가 빈 재직 선생님만", () => {
    const teachers = [
      { id: 1, name: "가", department: null, active: true },
      { id: 2, name: "나", department: "수학", active: true },
      { id: 3, name: "다", department: "", active: false },
      { id: 4, name: "라", department: " ", active: true },
    ];
    const subjects = new Map([
      [1, "미적분"],
      [2, "통합과학1"],
    ]);
    const lessons = [
      { teacherId: 1, subjectId: 1 },
      { teacherId: 2, subjectId: 1 },
      { teacherId: 3, subjectId: 1 },
      { teacherId: 4, subjectId: 2 },
    ];
    expect(guessEmptyDepartments(teachers, lessons, (id) => subjects.get(id)!)).toEqual([
      { id: 1, name: "가", dept: "수학" },
      { id: 4, name: "라", dept: null },
    ]);
  });
});
