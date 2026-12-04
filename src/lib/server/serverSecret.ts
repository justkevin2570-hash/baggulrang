import "server-only";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DB_FILE } from "@/db";

/**
 * 서버 비밀값: DB 옆(자료 폴더)의 server-secret.key 에 처음 쓸 때 만들어 둔다(10차 점검 AE14).
 * DB · 백업 · USB 복사 · 학교 밖 보기 사본에는 들어가지 않는다. 그래서 DB 파일만 가진 사람은 서명을 만들 수 없다.
 * 파일이 없어지면(다른 PC 로 옮김 등) 새로 만들며, 그때 이 값으로 서명한 것(아는 기기 표시)만 처음부터 다시 쌓인다.
 */
let cached: { file: string; key: Buffer } | null = null;

export function serverSecret(): Buffer {
  const file = path.join(path.dirname(DB_FILE), "server-secret.key");
  if (cached?.file === file) return cached.key;
  let key: Buffer | null = null;
  try {
    const hex = fs.readFileSync(file, "utf8").trim();
    if (/^[0-9a-f]{64}$/.test(hex)) key = Buffer.from(hex, "hex");
  } catch {
    // 없으면 아래에서 만든다
  }
  if (!key) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const hex = randomBytes(32).toString("hex");
    try {
      // 둘이 동시에 만들면 먼저 쓴 것을 쓴다
      fs.writeFileSync(file, hex, { flag: "wx", mode: 0o600 });
      key = Buffer.from(hex, "hex");
    } catch {
      const again = fs.readFileSync(file, "utf8").trim();
      if (!/^[0-9a-f]{64}$/.test(again)) {
        fs.writeFileSync(file, hex, { mode: 0o600 });
        key = Buffer.from(hex, "hex");
      } else key = Buffer.from(again, "hex");
    }
  }
  cached = { file, key };
  return key;
}
