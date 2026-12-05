/** HTTPS 를 켠 학교에서 예전 http 주소 막기(10차 점검 AE10) */
import { describe, expect, it } from "vitest";
import { httpsOrigin, isLocalHost, isPlainHttp, movedPage } from "@/lib/httpsOnly";

const on = { DOMAIN: "tt.example.kr", INSECURE_COOKIES: "" };
const off = { DOMAIN: "tt.example.kr", INSECURE_COOKIES: "1" };

describe("httpsOnly", () => {
  it("DOMAIN 이 있고 INSECURE_COOKIES 가 비어 있을 때만 켜진 것으로 본다", () => {
    expect(httpsOrigin(on)).toBe("https://tt.example.kr");
    expect(httpsOrigin(off)).toBeNull();
    expect(httpsOrigin({})).toBeNull();
  });

  it("켜져 있으면 PC 주소로 바로 들어온 요청만 막고, 새 주소·localhost 는 그대로", () => {
    expect(isPlainHttp("192.168.0.10:3000", on)).toBe(true);
    expect(isPlainHttp("teacher-pc:3000", on)).toBe(true);
    expect(isPlainHttp("tt.example.kr", on)).toBe(false);
    expect(isPlainHttp("TT.example.kr:443", on)).toBe(false);
    expect(isPlainHttp("localhost:3000", on)).toBe(false);
    expect(isPlainHttp("127.0.0.1:3000", on)).toBe(false);
    expect(isPlainHttp("[::1]:3000", on)).toBe(false);
    expect(isPlainHttp("192.168.0.10:3000", off)).toBe(false);
  });

  it("안내 페이지는 주소를 이스케이프한다", () => {
    expect(movedPage('https://x/"><script>')).not.toContain("<script>");
  });
});

describe("로그인 화면 설명서 안내: 관리자 아이콘(localhost)으로 열었는가", () => {
  it("localhost·127.0.0.1·::1 은 관리자 PC, 교무실 PC 주소·도메인은 아님", () => {
    for (const h of ["localhost:3000", "LOCALHOST", "127.0.0.1:3000", "[::1]:3000"]) expect(isLocalHost(h)).toBe(true);
    for (const h of ["192.168.1.16:3000", "baggulrang.school.kr", "", null, undefined]) expect(isLocalHost(h)).toBe(false);
  });
});
