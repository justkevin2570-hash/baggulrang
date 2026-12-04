/**
 * 백업 고르기: 받은 백업 파일들을 앞에서부터 검사해 온전한 첫 파일을 고른다(10차 점검 AE13).
 * 실행: node scripts/checkdb.cjs <파일> [<파일> …]   (새것부터 넘긴다. restore.ps1 · install.ps1 이 부른다)
 * 온전함: SQLite 파일이고 PRAGMA integrity_check 가 ok, settings 표를 읽을 수 있음.
 * 찍는 것(영문·숫자만: Windows PowerShell 5.1 은 node 의 한글 출력을 깨뜨린다): 망가진 파일은 "bad <번호>", 온전한 첫 파일은 "good <번호>"(0부터).
 * 하나도 없으면 끝 번호 1.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";

export async function checkDb(file: string): Promise<string | null> {
  try {
    const fd = fs.openSync(file, "r");
    const head = Buffer.alloc(16);
    try {
      fs.readSync(fd, head, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (head.toString("latin1", 0, 15) !== "SQLite format 3") return "SQLite 파일이 아닙니다";
    const c = createClient({ url: "file:" + path.resolve(file).split("\\").join("/") });
    try {
      const r = await c.execute("PRAGMA integrity_check");
      const v = String(Object.values(r.rows[0] ?? {})[0] ?? "");
      if (v !== "ok") return `검사 실패(${v.slice(0, 80)})`;
      await c.execute("select count(*) from settings");
      return null;
    } finally {
      c.close();
    }
  } catch (e) {
    return e instanceof Error ? e.message.split("\n")[0] : String(e);
  }
}

async function main() {
  const files = process.argv.slice(2);
  for (const [i, f] of files.entries()) {
    const bad = await checkDb(f);
    if (!bad) {
      console.log(`good ${i}`);
      return;
    }
    console.log(`bad ${i}`);
  }
  process.exitCode = 1;
}

if (process.argv[1] && /checkdb\.(c?js|ts)$/.test(process.argv[1])) void main();
