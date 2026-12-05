/**
 * HTTPS 를 켠 학교(scripts\https.ps1): 예전 http://(PC 주소):3000 으로 들어오는 요청은 받지 않는다(10차 점검 AE10).
 * 켰는지는 .env 의 DOMAIN 이 있고 INSECURE_COOKIES 가 비어 있는지로 안다(https.ps1 이 둘을 맞춘다).
 * 관리자 PC 의 localhost 주소와, HTTPS 문지기(Caddy)를 거쳐 DOMAIN 으로 들어온 요청만 그대로 받는다.
 */
export function httpsOrigin(env: Record<string, string | undefined> = process.env): string | null {
  const d = (env.DOMAIN ?? "").trim().toLowerCase();
  return d && env.INSECURE_COOKIES !== "1" ? `https://${d}` : null;
}

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Host 머리글의 이름(포트 뺌, 소문자) */
export function hostName(host: string | null | undefined): string {
  const h = (host ?? "").trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.replace(/:\d+$/, "");
}

/** 교무실 PC 자기 자신(localhost)으로 연 주소인가: 바탕화면 '바꿀랑 (관리자)' 아이콘이 여는 주소 */
export function isLocalHost(host: string | null | undefined): boolean {
  return LOCAL.has(hostName(host));
}

/** HTTPS 를 켰는데 http 로 바로 들어온 요청인가 */
export function isPlainHttp(host: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const origin = httpsOrigin(env);
  if (!origin) return false;
  const name = hostName(host);
  return name !== new URL(origin).hostname && !LOCAL.has(name);
}

/** 예전 주소로 들어온 사람에게 보여 줄 안내 */
export function movedPage(target: string): string {
  const esc = target.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="3;url=${esc}"><title>주소가 바뀌었습니다</title></head><body style="font-family:sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.6"><h1 style="font-size:1.3rem">바꿀랑 주소가 바뀌었습니다</h1><p>보안을 위해 이제 아래 https 주소로만 접속합니다. 잠시 뒤 저절로 넘어갑니다.</p><p><a href="${esc}" style="font-size:1.1rem">${esc}</a></p><p style="color:#666;font-size:.9rem">즐겨찾기·바탕화면 바로가기를 새 주소로 바꿔 주세요. PC 알림 프로그램을 쓰셨다면 새 주소의 내 계정에서 다시 내려받아 주세요.</p></body></html>`;
}
