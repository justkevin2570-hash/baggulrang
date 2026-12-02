import { describe, expect, it } from "vitest";
import { notifyCard } from "@/lib/timetable/notifyCard";

const SUMMARY = [
  "12/3(목) 2교시 2-4 대수(한지수) → 12/8(화) 6교시로 이동",
  "12/3(목) 5교시 2-2 대수(한지수) → 12/9(수) 7교시로 이동",
  "12/3(목) 6교시 2-1 대수(한지수) → 12/7(월) 4교시로 이동",
  "12/7(월) 4교시 2-1 영어 I(김유진) → 12/3(목) 6교시로 이동",
].join(" / ");

describe("PC 알림 상자 모양", () => {
  it("수업이 바뀜: 수업마다 한 줄, 내 수업 먼저, 남는 수는 more", () => {
    const c = notifyCard("수업이 바뀌었습니다", SUMMARY, "김유진");
    expect(c.tone).toBe("change");
    expect(c.badge).toBe("내 수업 바뀜");
    expect(c.heading).toBe("수업 4개가 옮겨졌습니다");
    expect(c.lines[0]).toEqual({ what: "2-1 영어 I", from: "12/7(월) 4교시", to: "12/3(목) 6교시", mine: true });
    expect(c.lines).toHaveLength(3);
    expect(c.more).toBe(1);
    expect(c.note).toBe("한지수 선생님 수업 포함");
    expect(c.text).toBeNull();
  });

  it("약칭이 있으면 약칭으로", () => {
    const c = notifyCard("수업이 바뀌었습니다", "12/3(목) 2교시 3-2 인공지능 기초(박하늘) → 12/4(금) 1교시로 이동", "박하늘", (s) => (s === "인공지능 기초" ? "인공지능" : s));
    expect(c.lines[0].what).toBe("3-2 인공지능");
    expect(c.note).toBeNull();
  });

  it("관리자에게 온 새 신청: 앞말(신청한 선생님)이 제목이 되고 주의는 아래 줄로", () => {
    const c = notifyCard("교체 신청", `한지수 선생님(출장): ${SUMMARY} / 주의: 겸임 시간`, null);
    expect(c.tone).toBe("request");
    expect(c.heading).toBe("한지수 선생님(출장) 교체 신청");
    expect(c.lead).toBeNull();
    expect(c.lines[0].what).toBe("2-4 대수");
    expect(c.note).toBe("주의: 겸임 시간");
  });

  it("돌려보냄: 사유는 아래 줄로", () => {
    const c = notifyCard("교체 신청이 받아들여지지 않았습니다", "12/3(목) 2교시 2-4 대수(한지수) → 12/8(화) 6교시로 이동 (사유: 그날 행사)", "한지수");
    expect(c.tone).toBe("bad");
    expect(c.badge).toBe("안 됨");
    expect(c.lines[0].to).toBe("12/8(화) 6교시");
    expect(c.note).toBe("사유: 그날 행사");
  });

  it("무효: 까닭은 표 위 한 줄", () => {
    const c = notifyCard("교체 신청 무효", "관리자가 같은 수업을 먼저 바꿔 신청이 무효가 되었습니다: 12/3(목) 2교시 2-4 대수(한지수) → 자습", "한지수");
    expect(c.lead).toBe("관리자가 같은 수업을 먼저 바꿔 신청이 무효가 되었습니다");
    expect(c.lines[0].to).toBe("자습");
  });

  it("옮기기와 대강이 섞이면 '바뀌었습니다', 옮기며 대강이면 함께 적음", () => {
    const c = notifyCard("수업이 바뀌었습니다", "12/3(목) 2교시 2-4 대수(한지수) → 김유진 대강 / 12/3(목) 5교시 2-2 대수(한지수) → 12/9(수) 7교시로 이동, 박하늘 대강", "한지수");
    expect(c.heading).toBe("수업 2개가 바뀌었습니다");
    expect(c.lines[0].to).toBe("김유진 대강");
    expect(c.lines[1].to).toBe("12/9(수) 7교시 · 박하늘 대강");
  });

  it("수업 글이 아니면 글 그대로", () => {
    const c = notifyCard("행사로 수업 없음", "행사 '체육대회'(12/5)로 그 시간 수업은 하지 않습니다.", "한지수");
    expect(c.lines).toHaveLength(0);
    expect(c.text).toContain("체육대회");
    expect(c.badge).toBe("알림");
  });
});
