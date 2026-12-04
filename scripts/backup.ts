/**
 * DB 백업: 지금 DB 를 파일 하나로 그대로 복사한다(VACUUM INTO). 서버가 켜져 있어도 된다(복사하는 순간의 상태).
 * 실행: node scripts/backup.cjs <백업 파일 경로> [--prune] [--usb]   (scripts/backup.ps1 이 부른다)
 *   --prune : 그 폴더의 오래된 백업을 세대별로 정리(src/lib/backupFiles.ts)
 *   --usb   : '바꿀랑 백업' 폴더가 있는 USB 에도 복사(src/lib/usbBackup.ts). USB 가 없거나 실패해도 백업은 성공
 * 성공하면 settings.last_backup_at 에 시각을 적는다(관리 첫 화면의 '마지막 백업').
 */
import path from "node:path";
import fs from "node:fs";
import { createClient } from "@libsql/client";
import { backupsToDelete } from "../src/lib/backupFiles";
import { copyToReadyUsb } from "../src/lib/usbBackup";

async function main() {
  const file = path.resolve(process.env.DB_FILE || path.join(process.cwd(), "data", "timetable.db"));
  const out = process.argv[2];
  if (!out) throw new Error("사용법: node scripts/backup.cjs <백업 파일 경로>");
  if (!fs.existsSync(file)) throw new Error(`DB 파일이 없습니다: ${file}`);
  const target = path.resolve(out);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target)) fs.rmSync(target);

  const client = createClient({ url: "file:" + file.split("\\").join("/") });
  try {
    await client.execute("PRAGMA busy_timeout = 30000");
    await client.execute({ sql: "VACUUM INTO ?", args: [target] });
    // 만든 백업이 온전한지 한 번 열어 본다
    const check = createClient({ url: "file:" + target.split("\\").join("/") });
    try {
      const r = await check.execute("PRAGMA quick_check");
      if (String(Object.values(r.rows[0])[0]) !== "ok") throw new Error("백업 파일 검사에 실패했습니다.");
      await check.execute("select count(*) from settings");
    } finally {
      check.close();
    }
    try {
      await client.execute({ sql: "update settings set last_backup_at = ? where id = 1", args: [Date.now()] });
    } catch {
      // 못 적어도 백업은 성공
    }
  } finally {
    client.close();
  }
  console.log(`백업했습니다: ${target} (${Math.round(fs.statSync(target).size / 1024)}KB)`);

  if (process.argv.includes("--prune")) {
    const dir = path.dirname(target);
    const gone = backupsToDelete(fs.readdirSync(dir)).filter((n) => path.join(dir, n) !== target);
    for (const n of gone) fs.rmSync(path.join(dir, n), { force: true });
    if (gone.length) console.log(`오래된 백업 ${gone.length}개를 정리했습니다(최근 2일 모두 · 30일은 하루 하나 · 그 전은 달마다 하나 남김).`);
  }
  if (process.argv.includes("--usb")) {
    try {
      const { written, errors } = copyToReadyUsb(target, file);
      for (const w of written) console.log(`USB 에도 복사했습니다: ${w}`);
      for (const e of errors) console.warn(`USB 에 복사하지 못했습니다: ${e}`);
    } catch (e) {
      console.warn("USB 복사 중 문제:", e instanceof Error ? e.message : e);
    }
  }
}

main().catch((e) => {
  console.error("백업에 실패했습니다:", e instanceof Error ? e.message : e);
  process.exit(1);
});
