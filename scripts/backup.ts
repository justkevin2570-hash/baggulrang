/**
 * DB 백업: 지금 DB 를 파일 하나로 그대로 복사한다(VACUUM INTO). 서버가 켜져 있어도 된다(복사하는 순간의 상태).
 * 실행: node scripts/backup.cjs <백업 파일 경로> [--prune] [--usb]   (scripts/backup.ps1 이 부른다)
 *   --prune : 그 폴더의 오래된 백업을 세대별로 정리(src/lib/backupFiles.ts)
 *   --usb   : '바꿀랑 백업' 폴더가 있는 USB 에도 복사(src/lib/usbBackup.ts). USB 가 없거나 실패해도 백업은 성공
 * 성공하면 settings.last_backup_at 에 시각을 적는다(관리 첫 화면의 '마지막 백업').
 */
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createClient } from "@libsql/client";
import { backupsToDelete } from "../src/lib/backupFiles";
import { copyToReadyUsb } from "../src/lib/usbBackup";

/** 이보다 오래된 .partial 만 지운다(백업 하나는 몇 초면 끝난다) */
const PARTIAL_KEEP_MS = 10 * 60_000;

/** 만든 백업이 온전한지 연다(따로 띄운 node 에서: 아래 checkInChild). 문제가 있으면 throw */
async function checkFile(f: string) {
  const check = createClient({ url: "file:" + f.split("\\").join("/") });
  try {
    const r = await check.execute("PRAGMA quick_check");
    if (String(Object.values(r.rows[0])[0]) !== "ok") throw new Error("백업 파일 검사에 실패했습니다.");
    await check.execute("select count(*) from settings");
  } finally {
    check.close();
  }
}

/**
 * 검사는 새 node 에서 한다: libsql 은 close() 뒤에도 파일을 바로 놓지 않아(GC 때 놓음),
 * Windows 에서는 검사한 파일의 이름을 바꾸거나 지울 수 없다(EPERM). 따로 띄운 node 는 끝나면 파일을 놓는다.
 */
function checkInChild(f: string) {
  const r = spawnSync(process.execPath, [...process.execArgv, process.argv[1], "--check", f], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || "").trim() || "백업 파일 검사에 실패했습니다.");
}

/** Windows 보안(백신)이 새 파일을 잠깐 잡고 있을 수 있어 몇 번 다시 하고, 그래도 안 되면 복사한다 */
function moveInto(from: string, to: string) {
  for (let i = 0; i < 10; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    }
  }
  fs.copyFileSync(from, to);
}

/** 지우지 못해도(잠겨 있음) 백업은 성공: 남은 .partial 은 다음 백업 때 지운다 */
function removeQuietly(f: string) {
  try {
    fs.rmSync(f, { force: true });
  } catch {}
}

async function main() {
  if (process.argv[2] === "--check") {
    await checkFile(process.argv[3]);
    return;
  }
  const file = path.resolve(process.env.DB_FILE || path.join(process.cwd(), "data", "timetable.db"));
  const out = process.argv[2];
  if (!out) throw new Error("사용법: node scripts/backup.cjs <백업 파일 경로>");
  if (!fs.existsSync(file)) throw new Error(`DB 파일이 없습니다: ${file}`);
  const target = path.resolve(out);
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });
  // 임시 이름(.partial)에 만들고 검사를 통과하면 정식 이름으로 바꾼다: 도중에 PC 가 꺼져도 반쪽 파일이
  // 백업 이름으로 남아 '가장 최근 백업'으로 뽑히거나 정리 때 좋은 백업을 밀어내지 않게(10차 점검 AE13)
  // 남은 임시 파일은 10분 넘게 지난 것만 지운다: 같은 때 도는 다른 백업(매시 자동 백업 · 업데이트)이 만들고 있는 것은 건드리지 않게
  for (const n of fs.readdirSync(dir)) {
    if (!n.endsWith(".partial")) continue;
    try {
      if (Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > PARTIAL_KEEP_MS) removeQuietly(path.join(dir, n));
    } catch {}
  }
  const partial = `${target}.partial`;

  const client = createClient({ url: "file:" + file.split("\\").join("/") });
  try {
    await client.execute("PRAGMA busy_timeout = 30000");
    await client.execute({ sql: "VACUUM INTO ?", args: [partial] });
    // 만든 백업이 온전한지 한 번 열어 본다
    checkInChild(partial);
    moveInto(partial, target);
    try {
      await client.execute({ sql: "update settings set last_backup_at = ? where id = 1", args: [Date.now()] });
    } catch {
      // 못 적어도 백업은 성공
    }
  } finally {
    client.close();
    removeQuietly(partial);
  }
  console.log(`백업했습니다: ${target} (${Math.round(fs.statSync(target).size / 1024)}KB)`);

  if (process.argv.includes("--prune")) {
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
