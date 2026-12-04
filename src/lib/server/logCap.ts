/**
 * 서버 기록(server.log · server-error.log) 크기 상한(10차 점검 AE14).
 * 학교 PC 는 서버 출력을 파일로 받는데(run-server.ps1), 켜져 있는 동안에는 파일을 나눌 수 없어 끝없이 커질 수 있다.
 * 한 번 켜진 동안 출력마다 LOG_CAP_BYTES 까지만 쓰고, 넘으면 한 줄 알리고 그 뒤는 버린다(다시 켜면 새로 쓴다: 지난 기록은 .1 로).
 */
export const LOG_CAP_BYTES = 20 * 1024 * 1024;

type Writable = { write: (chunk: unknown, ...rest: unknown[]) => boolean };

/** stream.write 를 감싸 상한을 건다. 돌려주는 함수는 시험용(원래대로) */
export function capStream(stream: Writable, cap = LOG_CAP_BYTES): () => void {
  const orig = stream.write;
  let used = 0;
  let full = false;
  stream.write = function (chunk: unknown, ...rest: unknown[]) {
    if (full) {
      const cb = rest.find((r) => typeof r === "function") as (() => void) | undefined;
      cb?.();
      return true;
    }
    const n = typeof chunk === "string" ? Buffer.byteLength(chunk) : chunk instanceof Uint8Array ? chunk.byteLength : 0;
    used += n;
    if (used > cap) {
      full = true;
      return orig.call(stream, `\n[${new Date().toISOString()}] 서버 기록이 ${Math.round(cap / 1024 / 1024)}MB 를 넘어 이후 기록은 남기지 않습니다(서버를 다시 켜면 새로 남깁니다).\n`, ...rest);
    }
    return orig.call(stream, chunk, ...rest);
  } as Writable["write"];
  return () => {
    stream.write = orig;
  };
}

export function capOutput() {
  const g = globalThis as unknown as { __logCapped?: boolean };
  if (g.__logCapped) return;
  g.__logCapped = true;
  capStream(process.stdout as unknown as Writable);
  capStream(process.stderr as unknown as Writable);
}
