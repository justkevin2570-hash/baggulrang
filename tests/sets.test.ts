import { describe, expect, it } from "vitest";
import { describeSet, groupBySet, setMembersOf } from "@/lib/timetable/sets";
import type { Occurrence } from "@/lib/timetable/types";

const MON = "2026-11-16";
let k = 0;
const occ = (lessonId: number, teacherId: number, subjectId: number, classIds: number[], groupName: string | null, period = 5): Occurrence => ({
  key: `${lessonId}@${MON}#${k++}`,
  lessonId,
  origDate: MON,
  origPeriod: period,
  origTeacherId: teacherId,
  date: MON,
  period,
  teacherId,
  subjectId,
  roomId: null,
  groupName,
  classIds,
  status: "normal",
  moved: false,
  substituted: false,
});

const names = {
  teacher: (id: number | null) => `T${id}`,
  subject: (id: number) => `S${id}`,
  classes: (ids: number[]) => ids.map((c) => `C${c}`).join(", "),
};

describe("세트수업", () => {
  const phys = occ(1, 1, 1, [1, 2, 3], "3학년 선택C");
  const chem = occ(2, 2, 2, [1, 2, 3], "3학년 선택C");
  const earth = occ(3, 3, 3, [1, 2, 3], "3학년 선택C");
  const other = occ(4, 4, 4, [4], null);
  const otherTime = occ(5, 1, 1, [1, 2, 3], "3학년 선택C", 6);
  const all = [phys, chem, earth, other, otherTime];

  it("같은 이름·같은 시간 수업만 세트로 묶는다", () => {
    expect(setMembersOf(all, chem).map((o) => o.lessonId)).toEqual([1, 2, 3]);
    expect(setMembersOf(all, other)).toEqual([other]);
  });

  it("세트 구성을 한 줄로 설명한다", () => {
    expect(describeSet([phys, chem, earth], names)).toBe("S1(T1) · S2(T2) · S3(T3) / C1, C2, C3");
  });

  it("같은 칸의 수업을 세트끼리 묶고 일반 수업은 따로 둔다", () => {
    const g = groupBySet([phys, other, chem]);
    expect(g.map((x) => [x.set, x.items.length])).toEqual([
      ["3학년 선택C", 2],
      [null, 1],
    ]);
  });
});
