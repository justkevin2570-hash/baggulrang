import { describe, expect, it } from "vitest";
import { notifyHintKind } from "@/lib/notifyHint";

const now = new Date("2026-12-02T09:00:00").getTime();
const ago = (h: number) => new Date(now - h * 3_600_000);

describe("notifyHintKind", () => {
  it("내려받은 적 없으면 설치 안내", () => expect(notifyHintKind(null, now)).toBe("none"));
  it("방금 내려받았으면 설치할 시간을 준다", () => expect(notifyHintKind({ createdAt: ago(2), lastSeenAt: null }, now)).toBeNull());
  it("하루 넘게 연결이 없으면 연결 안내", () => expect(notifyHintKind({ createdAt: ago(30), lastSeenAt: null }, now)).toBe("never"));
  it("최근에 확인했으면 안내 없음", () => expect(notifyHintKind({ createdAt: ago(500), lastSeenAt: ago(60) }, now)).toBeNull());
  it("일주일 넘게 확인이 없으면 다시 설치 안내", () => expect(notifyHintKind({ createdAt: ago(500), lastSeenAt: ago(24 * 8) }, now)).toBe("idle"));
});
