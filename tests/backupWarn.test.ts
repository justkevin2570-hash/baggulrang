/** 백업이 밀렸다는 알림: 수업하는 날 기준(주말 · 수업 없는 날은 세지 않음) */
import { describe, expect, it } from "vitest";
import { backupOverdue } from "@/lib/backupWarn";
import { weekdayOf } from "@/lib/timetable/dates";

const kst = (s: string) => new Date(`${s}+09:00`).getTime();
const weekday = (d: string) => weekdayOf(d) <= 5;

describe("backupOverdue", () => {
  it("오늘 백업이 있으면 알리지 않는다", () => {
    expect(backupOverdue(kst("2026-12-07T09:00:05"), kst("2026-12-07T18:00:00"), weekday)).toBe(false);
  });
  it("금요일 저녁 백업 뒤 월요일 아침(11시 전)에는 알리지 않고, 11시가 지나도록 없으면 알린다", () => {
    const fri = kst("2026-12-04T19:00:05");
    expect(backupOverdue(fri, kst("2026-12-07T08:40:00"), weekday)).toBe(false);
    expect(backupOverdue(fri, kst("2026-12-07T10:59:00"), weekday)).toBe(false);
    expect(backupOverdue(fri, kst("2026-12-07T11:00:00"), weekday)).toBe(true);
  });
  it("수업하는 날 하루가 백업 없이 지나갔으면 다음 날 아침부터 알린다", () => {
    expect(backupOverdue(kst("2026-12-07T10:00:05"), kst("2026-12-09T08:30:00"), weekday)).toBe(true);
  });
  it("주말에는 알리지 않는다", () => {
    expect(backupOverdue(kst("2026-12-04T19:00:05"), kst("2026-12-06T15:00:00"), weekday)).toBe(false);
  });
  it("수업 없는 날(방학 · 행사)은 세지 않는다", () => {
    const noClass = (d: string) => weekday(d) && !(d >= "2026-12-07" && d <= "2026-12-11");
    expect(backupOverdue(kst("2026-12-04T19:00:05"), kst("2026-12-11T15:00:00"), noClass)).toBe(false);
    expect(backupOverdue(kst("2026-12-04T19:00:05"), kst("2026-12-14T09:30:00"), noClass)).toBe(false);
    expect(backupOverdue(kst("2026-12-04T19:00:05"), kst("2026-12-14T11:30:00"), noClass)).toBe(true);
  });
  it("한 번도 백업하지 않았으면 수업하는 날 11시부터 알린다", () => {
    expect(backupOverdue(null, kst("2026-12-07T10:00:00"), weekday)).toBe(false);
    expect(backupOverdue(null, kst("2026-12-07T11:00:00"), weekday)).toBe(true);
    expect(backupOverdue(null, kst("2026-12-06T11:00:00"), weekday)).toBe(false);
  });
  it("아주 오래된 백업은 밀린 것으로 본다", () => {
    expect(backupOverdue(kst("2024-01-01T10:00:00"), kst("2026-12-06T10:00:00"), () => false)).toBe(true);
  });
});
