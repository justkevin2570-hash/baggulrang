import { describe, expect, it } from "vitest";
import { outsideTerms } from "@/lib/timetable/dates";

describe("outsideTerms: 학기 밖(방학) 기간", () => {
  it("학기 하나: 앞뒤만 방학", () => {
    expect(outsideTerms("2026-08-01", "2027-03-10", [{ start: "2026-08-17", end: "2027-02-12" }])).toEqual([
      { from: "2026-08-01", to: "2026-08-16" },
      { from: "2027-02-13", to: "2027-03-10" },
    ]);
  });
  it("새 학기로 바꾸고 지난 학기를 남기면: 지난 학기는 방학이 아니고 사이만 방학", () => {
    const terms = [
      { start: "2027-03-02", end: null },
      { start: "2026-08-17", end: "2027-02-12" },
    ];
    expect(outsideTerms("2027-02-01", "2027-03-31", terms)).toEqual([{ from: "2027-02-13", to: "2027-03-01" }]);
    expect(outsideTerms("2026-11-23", "2026-11-27", terms)).toEqual([]);
  });
  it("학기 끝이 비어 있으면 그 뒤로 계속 학기", () => {
    expect(outsideTerms("2027-05-01", "2027-05-31", [{ start: "2027-03-02", end: null }])).toEqual([]);
  });
  it("범위 전체가 학기 밖", () => {
    expect(outsideTerms("2027-02-15", "2027-02-19", [{ start: "2026-08-17", end: "2027-02-12" }])).toEqual([{ from: "2027-02-15", to: "2027-02-19" }]);
  });
});
