/**
 * 저장 버튼(서버 액션)의 결과. 화면을 옮기지 않고(맨 위로 튀지 않고) 아래쪽 알림으로 알려 준다.
 * - message: 잘 됐을 때 보여 줄 말(없으면 "저장했습니다.")
 * - error: 안 됐을 때 까닭(적던 값은 그대로 남는다)
 * - to: 주소를 바꿔야 할 때만(편집 칸 닫기 등). 스크롤은 그대로 둔다
 */
export type FormResult = { ok: true; message?: string; to?: string } | { ok: false; error: string; to?: string };

export const done = (message?: string, to?: string): FormResult => ({ ok: true, message, ...(to ? { to } : {}) });
export const failed = (error: string, to?: string): FormResult => ({ ok: false, error, ...(to ? { to } : {}) });
