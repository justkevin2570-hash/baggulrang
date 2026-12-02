import { describe, expect, it } from "vitest";
import { editKind, gradeSubjects, subjectDepartments } from "@/lib/timetable/subjects";
import { substituteErrors } from "@/lib/timetable/requests";

// 교사 1·2 국어, 3 수학, 4 교과 없음 / 과목 10 독서(국어 선생님이 가르침), 20 미적분(수학), 30 진로(교과 없는 선생님만)
const departments = new Map<number, string | null>([[1, "국어"], [2, "국어"], [3, "수학"], [4, null]]);
const lessons = [
  { subjectId: 10, teacherId: 1, classIds: [1] },
  { subjectId: 10, teacherId: 2, classIds: [2] },
  { subjectId: 20, teacherId: 3, classIds: [1] },
  { subjectId: 30, teacherId: 4, classIds: [5] },
];
const dept = subjectDepartments(lessons, departments);
const gradeOf = (c: number) => (c <= 2 ? 1 : 3);

describe("과목의 교과·학년 과목", () => {
  it("과목의 교과는 가르치는 선생님들의 교과", () => {
    expect(dept.get(10)).toBe("국어");
    expect(dept.get(20)).toBe("수학");
    expect(dept.has(30)).toBe(false);
  });
  it("그 학년 반 수업에 있는 과목만", () => {
    expect([...gradeSubjects(lessons, gradeOf, [1])].sort()).toEqual([10, 20]);
    expect([...gradeSubjects(lessons, gradeOf, [3])]).toEqual([30]);
  });
});

describe("과목/교사 수정: 대강·자습 판정", () => {
  it("과목 교과와 선생님 교과가 같으면 대강, 다르면 자습", () => {
    expect(editKind(10, 2, dept, departments)).toBe("substitute");
    expect(editKind(10, 3, dept, departments)).toBe("self_study");
    expect(editKind(20, 3, dept, departments)).toBe("substitute");
  });
  it("자습 과목을 고르면 자습, 교과 없는 선생님은 자습", () => {
    expect(editKind(null, 2, dept, departments)).toBe("self_study");
    expect(editKind(10, 4, dept, departments)).toBe("self_study");
  });
  it("과목의 교과를 모르면 원래 선생님 교과로 본다", () => {
    expect(editKind(30, 1, dept, departments, "국어")).toBe("substitute");
  });
});

describe("서버 대강 규칙: 고른 과목의 교과", () => {
  // 수업 100: 원래 국어 선생님(1)의 독서(10)
  const lessonTeacher = new Map([[100, 1]]);
  const subject = { ofLesson: new Map([[100, 10]]), dept, name: (id: number) => `S${id}` };
  const name = (id: number) => `T${id}`;
  it("같은 과목 그대로면 그 과목 교과 선생님만", () => {
    expect(substituteErrors([{ lessonId: 100, date: "2026-11-30", teacherId: 2 }], lessonTeacher, departments, name, subject)).toEqual([]);
    expect(substituteErrors([{ lessonId: 100, date: "2026-11-30", teacherId: 3 }], lessonTeacher, departments, name, subject)).toHaveLength(1);
  });
  it("과목을 바꾸면 바꾼 과목의 교과 선생님이 대강할 수 있다", () => {
    expect(substituteErrors([{ lessonId: 100, date: "2026-11-30", teacherId: 3, subjectId: 20 }], lessonTeacher, departments, name, subject)).toEqual([]);
    expect(substituteErrors([{ lessonId: 100, date: "2026-11-30", teacherId: 2, subjectId: 20 }], lessonTeacher, departments, name, subject)).toHaveLength(1);
  });
  it("자습은 어느 선생님이든", () => {
    expect(substituteErrors([{ lessonId: 100, date: "2026-11-30", teacherId: 3, status: "self_study" }], lessonTeacher, departments, name, subject)).toEqual([]);
  });
});
