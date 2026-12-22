import { describe, expect, it } from "vitest";
import { josa } from "@/lib/josa";

describe("josa", () => {
  it("받침에 맞춘다", () => {
    expect(josa("영어", "을/를")).toBe("영어를");
    expect(josa("국어", "을/를")).toBe("국어를");
    expect(josa("수학", "을/를")).toBe("수학을");
    expect(josa("'체육대회'", "을/를")).toBe("'체육대회'를");
    expect(josa("아이디, 이름", "이/가")).toBe("아이디, 이름이");
    expect(josa("수업", "이/가")).toBe("수업이");
    expect(josa("3/5(목)", "은/는")).toBe("3/5(목)은");
    expect(josa("1-2", "은/는")).toBe("1-2는");
  });
  it("으로/로는 ㄹ 받침이면 로", () => {
    expect(josa("6", "으로/로")).toBe("6으로");
    expect(josa("7", "으로/로")).toBe("7로");
    expect(josa("5", "으로/로")).toBe("5로");
    expect(josa("교실", "으로/로")).toBe("교실로");
    expect(josa("수업", "으로/로")).toBe("수업으로");
  });
});
