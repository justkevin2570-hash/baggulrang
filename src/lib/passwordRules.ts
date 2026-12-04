/**
 * 비밀번호·아이디 규칙(10차 점검 AE9). 선생님이 바꿀 때·관리자가 정해 줄 때·설치 스크립트 모두 같은 규칙.
 *  - 8자 이상, 72바이트까지(bcrypt 는 72바이트 뒤를 버린다: 영문 72자, 한글 24자)
 *  - 앞뒤 공백 안 됨(지우지 않고 거절한다: 지우면 본인이 적은 것과 달라진다)
 *  - 아이디와 같으면 안 됨
 * 이미 쓰는 비밀번호는 그대로 로그인된다(정할 때만 검사).
 */
export const LOGIN_ID_MAX = 50;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX_BYTES = 72;
/** 로그인 칸에서 받는 최대 길이(예전 규칙으로 정한 긴 비밀번호도 들어오게 넉넉히) */
export const LOGIN_PASSWORD_MAX = 200;

const bytes = (s: string) => new TextEncoder().encode(s).length;

export function passwordRuleError(pw: string, loginId?: string | null): string | null {
  if (pw.length < PASSWORD_MIN) return `비밀번호는 ${PASSWORD_MIN}자 이상으로 정하세요.`;
  if (bytes(pw) > PASSWORD_MAX_BYTES) return `비밀번호가 너무 깁니다(영문 ${PASSWORD_MAX_BYTES}자, 한글 ${PASSWORD_MAX_BYTES / 3}자까지).`;
  if (pw !== pw.trim()) return "비밀번호 앞뒤에 띄어쓰기를 넣을 수 없습니다.";
  if (loginId && pw.trim().toLowerCase() === loginId.trim().toLowerCase()) return "아이디와 같은 비밀번호는 쓸 수 없습니다.";
  return null;
}
