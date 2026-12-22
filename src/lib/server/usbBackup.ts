import "server-only";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@libsql/client";
import { client, DB_FILE, dbUrl } from "@/db";
import { backupName } from "@/lib/backupFiles";
import { copyBackupTo, listUsbDrives, writeUsbStatus } from "@/lib/usbBackup";
import { josa } from "@/lib/josa";

/**
 * 관리 화면 [이 USB 에 백업]: 지금 DB 를 자료 폴더 backups 에 백업한 뒤 고른 USB 의 '바꿀랑 백업' 폴더에 복사한다.
 * 그 폴더가 생기면 다음부터 자동 백업이 그 USB가 꽂혀 있을 때마다 복사한다.
 */
export async function backupToUsb(root: string): Promise<string> {
  const drive = listUsbDrives(DB_FILE).find((d) => d.root === root);
  if (!drive) throw new Error(`${josa(root, "을/를")} 찾지 못했습니다. USB가 꽂혀 있는지 확인하고 화면을 새로고침해 주세요.`);
  const dir = path.join(path.dirname(DB_FILE), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const now = new Date();
  const file = path.join(dir, backupName(now));
  await client.execute({ sql: "VACUUM INTO ?", args: [file] });
  // 만든 백업이 온전한지 열어 본다
  const check = createClient({ url: dbUrl(file) });
  try {
    const r = await check.execute("PRAGMA quick_check");
    if (String(Object.values(r.rows[0])[0]) !== "ok") throw new Error("백업 파일 검사에 실패했습니다.");
  } finally {
    check.close();
  }
  await client.execute({ sql: "update settings set last_backup_at = ? where id = 1", args: [now.getTime()] });
  const written = copyBackupTo(root, file, now);
  writeUsbStatus(DB_FILE, { at: now.toISOString(), file: written });
  return written;
}
