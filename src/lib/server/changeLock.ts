import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/** 차례를 기다리다 이만큼 지나면 포기하고 다시 해 달라고 알린다 */
const WAIT_MS = 30_000;

export class ChangeBusyError extends Error {
  constructor() {
    super("다른 변경을 처리하느라 오래 걸리고 있습니다. 잠시 뒤에 다시 시도해 주세요.");
  }
}

const held = new AsyncLocalStorage<true>();

/*
 * 이 서버 안의 차례 줄.
 * Next 는 화면·기능마다 모듈을 따로 읽을 수 있으므로 globalThis 에 하나만 둔다.
 */
const g = globalThis as unknown as { changeQueue?: Promise<unknown> };

/**
 * 시간표를 바꾸는 일을 한 번에 하나씩 처리한다.
 * '검사 → 저장' 사이에 다른 사람이 같은 칸을 바꾸면 둘 다 검사를 통과해 겹칠 수 있으므로,
 * 차례를 잡은 채로 검사와 저장을 모두 끝낸다(안쪽 저장이 먼저 커밋되고, 그 뒤에 차례가 풀린다).
 * 이미 차례를 잡은 흐름 안에서 다시 부르면 그대로 실행한다.
 * (SQLite: 서버는 한 프로세스이고, 저장 묶음 자체도 db 연결에서 한 번에 하나씩이라 DB 잠금은 따로 잡지 않는다)
 */
export async function withChangeLock<T>(fn: () => Promise<T>): Promise<T> {
  if (held.getStore()) return fn();
  const before = g.changeQueue ?? Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => (release = r));
  g.changeQueue = before.then(() => mine);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([before, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new ChangeBusyError()), WAIT_MS)))]);
  } catch (e) {
    // 기다리다 포기: 내 차례가 오면 바로 넘겨 뒷사람이 막히지 않게 한다
    void before.then(release);
    throw e;
  } finally {
    clearTimeout(timer);
  }
  try {
    return await held.run(true, fn);
  } finally {
    release();
  }
}
