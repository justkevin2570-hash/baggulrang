import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverSecret } from "./serverSecret";

/**
 * 주소에 실어 보내는 안내 글(?done= · ?error= · ?note= · ?left=)에 서버 서명(&sig=)을 붙인다(10차 점검 AE14).
 * 화면은 서명이 맞는 글만 보여 준다: 남이 만든 주소(…?error=비밀번호가 새었으니 OO로 연락하세요)의 글은 공식 안내 상자에 나오지 않는다.
 */
export const FLASH_KEYS = ["done", "error", "note", "left"] as const;
export type FlashKey = (typeof FLASH_KEYS)[number];
export type Flash = Partial<Record<FlashKey, string>>;

const canon = (f: Flash) =>
  FLASH_KEYS.filter((k) => f[k] != null)
    .map((k) => `${k}=${f[k]}`)
    .join("\n");
const sign = (f: Flash) => createHmac("sha256", serverSecret()).update(`flash\n${canon(f)}`).digest("base64url").slice(0, 32);

/** path(이미 ?… 가 있어도 됨)에 안내 글과 서명을 붙인 주소 */
export function flashUrl(path: string, flash: Flash): string {
  const f: Flash = {};
  for (const k of FLASH_KEYS) if (flash[k] != null && flash[k] !== "") f[k] = flash[k];
  if (!Object.keys(f).length) return path;
  const q = new URLSearchParams();
  for (const k of FLASH_KEYS) if (f[k] != null) q.set(k, f[k]!);
  q.set("sig", sign(f));
  const [base, hash] = path.split("#");
  return `${base}${base.includes("?") ? "&" : "?"}${q}${hash != null ? `#${hash}` : ""}`;
}

/** 주소의 안내 글 가운데 서명이 맞는 것만(아니면 빈 것) */
export function readFlash(sp: Record<string, string | string[] | undefined>): Flash {
  const f: Flash = {};
  for (const k of FLASH_KEYS) {
    const v = sp[k];
    if (typeof v === "string" && v !== "") f[k] = v;
  }
  const sig = sp.sig;
  if (!Object.keys(f).length || typeof sig !== "string") return {};
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(f));
  return a.length === b.length && timingSafeEqual(a, b) ? f : {};
}
