import { describe, expect, it } from "vitest";
import { looksCreative } from "@/lib/timetable/creative";

describe("창체 과목 짐작", () => {
  it("자율·진로·동아리(활동)와 '창체'가 든 이름은 창체", () => {
    for (const n of ["자율활동", "진로활동", "동아리활동", "자율", "진로", "동아리", "동아", "봉사활동", "창체(자율)", "자율 활동"]) expect(looksCreative(n)).toBe(true);
  });
  it("일반 과목은 아니다", () => {
    for (const n of ["진로와 직업", "동아시아사", "국어", "자율주행 프로그래밍"]) expect(looksCreative(n)).toBe(false);
  });
});
