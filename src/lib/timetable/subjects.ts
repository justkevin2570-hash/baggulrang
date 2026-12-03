import { canCoverDept } from "./departments";

/* 과목의 교과·학년 과목: 교체 화면 '과목/교사 수정'과 대강 규칙에서 쓴다 */

/**
 * 과목의 교과: 그 과목을 가르치는 선생님들의 교과 가운데 가장 많은 것.
 * 교과를 적은 선생님이 가르치지 않는 과목은 목록에 없다(알 수 없음).
 */
export function subjectDepartments(lessons: { subjectId: number; teacherId: number }[], departments: Map<number, string | null>): Map<number, string> {
  const count = new Map<number, Map<string, number>>();
  for (const l of lessons) {
    const d = departments.get(l.teacherId);
    if (!d) continue;
    const m = count.get(l.subjectId) ?? new Map<string, number>();
    m.set(d, (m.get(d) ?? 0) + 1);
    count.set(l.subjectId, m);
  }
  const out = new Map<number, string>();
  for (const [sid, m] of count) out.set(sid, [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"))[0][0]);
  return out;
}

/**
 * 실제 과목이 아니라 묶음을 나타내는 이름(시간표 파일에서 묶음 칸에 붙는 이름).
 * '코티칭'은 같은 시간에 함께 하는 실제 과목 이름으로 바꿔 보여 주는 곳과 같은 이름이다.
 */
export const PLACEHOLDER_SUBJECTS = new Set(["세트수업", "코티칭"]);

/** 그 학년 반들의 수업에 있는 과목 */
export function gradeSubjects(lessons: { subjectId: number; classIds: number[] }[], gradeOf: (classId: number) => number | undefined, grades: number[]): Set<number> {
  const want = new Set(grades);
  return new Set(lessons.filter((l) => l.classIds.some((c) => want.has(gradeOf(c) ?? -1))).map((l) => l.subjectId));
}

/**
 * 과목/교사 수정: 고른 과목과 교사로 대강인지 자습인지.
 * 과목의 교과와 교사의 교과가 같으면(사회 쪽끼리·과학 쪽끼리 포함) 대강(그 선생님이 그 과목을 가르침), 아니면 자습.
 * @param subjectId null 이면 '자습' 과목
 * @param fallbackDept 과목의 교과를 알 수 없을 때 쓸 교과(원래 선생님의 교과)
 */
export function editKind(subjectId: number | null, teacherId: number, subjectDept: Map<number, string>, departments: Map<number, string | null>, fallbackDept?: string | null): "substitute" | "self_study" {
  if (subjectId == null) return "self_study";
  const sd = subjectDept.get(subjectId) ?? fallbackDept ?? null;
  const td = departments.get(teacherId) ?? null;
  return canCoverDept(sd, td) ? "substitute" : "self_study";
}
