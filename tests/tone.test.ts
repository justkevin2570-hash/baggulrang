import { describe, expect, it } from "vitest";
import { showsChanges, toneOf } from "@/lib/tone";
import type { Occurrence } from "@/lib/timetable/types";

const occ = (o: Partial<Occurrence> = {}): Occurrence => ({
  key: "1@2026-11-16", lessonId: 1, origDate: "2026-11-16", origPeriod: 1, origTeacherId: 7,
  date: "2026-11-16", period: 1, teacherId: 7, subjectId: 1, roomId: null, groupName: null, classIds: [1],
  status: "normal", moved: false, substituted: false, ...o,
});
const none = new Set<string>();

describe("교체 표시: 내 시간표·관리자에게만", () => {
  it("관리자는 어디서나, 선생님은 내 선생님 시간표에서만", () => {
    const admin = { role: "admin", teacherId: null };
    const me = { role: "teacher", teacherId: 7 };
    expect(showsChanges(admin, "teacher", 3)).toBe(true);
    expect(showsChanges(admin, "class", 1)).toBe(true);
    expect(showsChanges(me, "teacher", 7)).toBe(true);
    expect(showsChanges(me, "teacher", 8)).toBe(false); // 다른 선생님 시간표
    expect(showsChanges(me, "class", 7)).toBe(false); // 학급 시간표(번호가 같아도)
    expect(showsChanges({ role: "teacher", teacherId: null }, "teacher", 7)).toBe(false);
  });

  it("옮겨진 교체는 숨기면 평소 수업, 보이면 '교체'", () => {
    expect(toneOf(occ({ moved: true }), none)).toBe("swap");
    expect(toneOf(occ({ moved: true }), none, false)).toBe("normal");
  });

  it("대강·자습·결강·처리 필요는 숨겨도 그대로", () => {
    expect(toneOf(occ({ moved: true, substituted: true }), none, false)).toBe("substitute");
    expect(toneOf(occ({ status: "self_study" }), none, false)).toBe("self_study");
    expect(toneOf(occ({ status: "cancel" }), none, false)).toBe("cancel");
    expect(toneOf(occ({ moved: true }), new Set(["1@2026-11-16"]), false)).toBe("vacant");
  });
});
