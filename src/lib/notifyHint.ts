/** 선생님 화면의 'PC 알림 프로그램 설치' 안내를 띄울지 정한다(서버·화면 양쪽에서 씀) */

/** '나중에'를 누르면 이 브라우저에서 NOTIFY_HINT_HIDE_DAYS 일 동안 안내를 숨기는 쿠키 */
export const NOTIFY_HINT_COOKIE = "notify_hint_off";
export const NOTIFY_HINT_HIDE_DAYS = 14;

/** none: 내려받은 적 없음 · never: 내려받았지만 한 번도 연결 안 됨 · idle: 오래 확인 없음 */
export type NotifyHintKind = "none" | "never" | "idle";

const DAY = 86_400_000;
/** 내려받은 뒤 이만큼은 설치할 시간을 준다 */
const INSTALL_GRACE = DAY;
/** 이보다 오래 확인이 없으면 꺼졌거나 지워진 것으로 본다(방학·출장 주를 생각해 넉넉히) */
const IDLE_AFTER = 7 * DAY;

export function notifyHintKind(token: { createdAt: Date; lastSeenAt: Date | null } | null, now = Date.now()): NotifyHintKind | null {
  if (!token) return "none";
  if (!token.lastSeenAt) return now - token.createdAt.getTime() > INSTALL_GRACE ? "never" : null;
  return now - token.lastSeenAt.getTime() > IDLE_AFTER ? "idle" : null;
}
