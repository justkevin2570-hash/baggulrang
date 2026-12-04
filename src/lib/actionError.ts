import { unstable_rethrow } from "next/navigation";

/** 서버에 닿지 못했거나 알 수 없는 오류로 저장 결과를 받지 못했을 때(10차 점검 AE5) */
export const SAVE_FAILED = "저장하지 못했습니다(서버 연결 또는 서버 오류). 적은 내용은 그대로 있으니 잠시 뒤 다시 눌러 주세요.";

/** 화면에서 서버 액션 오류를 잡을 때: 이동(redirect)·notFound 같은 Next 신호는 그대로 던진다 */
export function actionErrorMessage(e: unknown): string {
  unstable_rethrow(e);
  console.error(e);
  return SAVE_FAILED;
}

/** useActionState 에 넘길 액션: 던져진 오류를 오류 화면 대신 { error } 상태로 바꾼다 */
export function safeStateAction<S extends { error?: string }>(fn: (prev: S, f: FormData) => Promise<S>) {
  return async (prev: S, f: FormData): Promise<S> => {
    try {
      return await fn(prev, f);
    } catch (e) {
      return { ...prev, error: actionErrorMessage(e) };
    }
  };
}
