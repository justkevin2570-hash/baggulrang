import "server-only";

/**
 * 저장 중 DB 오류(잠김·읽기 전용·디스크)를 오류 화면 대신 한국어 실패 결과로 바꾼다(10차 점검 AE5).
 * 결과는 { ok: false, error, errors: [error] } — FormResult·{ ok, error }·{ ok, errors } 와 useActionState 상태(error?: string)에 맞는다.
 * 모양이 다른 결과는 fallback 으로 만든다.
 * 원문(SQL 등)은 서버 기록에만 남긴다.
 */
const BUSY = /^SQLITE_(BUSY|LOCKED)/;
const DISK = /^SQLITE_(READONLY|IOERR|FULL|CANTOPEN|CORRUPT|NOTADB)/;

export const DB_BUSY_MESSAGE = "다른 프로그램(백업·업데이트 등)이 자료를 쓰고 있어 지금 저장하지 못했습니다. 적은 내용은 그대로 있으니 잠시 뒤 다시 눌러 주세요.";
export const DB_DISK_MESSAGE = "자료 파일에 쓸 수 없어 저장하지 못했습니다(디스크 공간·백신·폴더 권한 문제일 수 있음). 적은 내용은 그대로 있으니 관리자에게 알려 주세요.";

/** DB 잠김·디스크 오류면 사용자에게 보여 줄 글, 아니면 null */
export function dbErrorMessage(e: unknown): string | null {
  for (let x: unknown = e, i = 0; x && i < 5; x = (x as { cause?: unknown }).cause, i++) {
    const { code, message } = x as { code?: unknown; message?: unknown };
    const c = typeof code === "string" ? code : "";
    const m = typeof message === "string" ? message : "";
    if (BUSY.test(c) || /database is locked|database table is locked/i.test(m)) return DB_BUSY_MESSAGE;
    if (DISK.test(c) || /readonly database|disk I\/O error|database or disk is full|unable to open database/i.test(m)) return DB_DISK_MESSAGE;
  }
  return null;
}

/** 서버 액션을 감싼다: DB 잠김·디스크 오류면 { ok: false, error } 를 돌려주고, 그 밖의 오류(이동 포함)는 그대로 던진다 */
export function guardDb<A extends unknown[], R>(fn: (...a: A) => Promise<R>, fallback?: (error: string) => R): (...a: A) => Promise<R> {
  return async (...a: A) => {
    try {
      return await fn(...a);
    } catch (e) {
      const msg = dbErrorMessage(e);
      if (!msg) throw e;
      console.error(`[저장 실패] ${fn.name || "action"}:`, e);
      return fallback ? fallback(msg) : ({ ok: false, error: msg, errors: [msg] } as R);
    }
  };
}
