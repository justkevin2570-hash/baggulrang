/**
 * USB 백업: 서버 PC 에 꽂은 USB(다른 드라이브)의 '바꿀랑 백업' 폴더에 하루 하나씩 백업을 복사한다.
 *  - 처음 한 번: 관리 화면 맨 아래 'USB 백업'에서 USB 를 골라 [이 USB 에 백업] → 그 USB 에 '바꿀랑 백업' 폴더가 생김
 *  - 그다음: 자동 백업(9~19시 매시)·업데이트 때마다, '바꿀랑 백업' 폴더가 있는 드라이브에 그 날 백업을 덮어써 둔다
 *  - USB 를 늘 꽂아 두지 않아도 된다. 꽂혀 있을 때 복사하고, 마지막으로 복사한 때를 자료 폴더의 usb-backup.json 에 적는다
 * 서버(관리 화면 버튼)와 scripts/backup.ts(자동 백업) 가 함께 쓴다. 서버 전용 모듈을 들이지 않는다.
 */
import fs from "node:fs";
import path from "node:path";
import { backupsToDelete, USB_FOLDER, USB_STATUS_FILE, usbBackupName, type UsbStatus } from "./backupFiles";

export type UsbDrive = { root: string; ready: boolean; freeBytes: number | null; totalBytes: number | null };

/** USB 를 찾을 드라이브 뿌리들. Windows 는 D:~Z: 가운데 있는 것(자료 폴더 드라이브·시스템 드라이브 제외). 시험·다른 OS 는 BAGGULRANG_USB_ROOTS(경로를 ; 로) */
export function candidateRoots(dataFile: string): string[] {
  const override = process.env.BAGGULRANG_USB_ROOTS;
  if (override != null) return override.split(";").map((x) => x.trim()).filter(Boolean);
  if (process.platform !== "win32") return [];
  const skip = new Set([path.parse(path.resolve(dataFile)).root.slice(0, 1).toUpperCase(), (process.env.SystemDrive ?? "C:").slice(0, 1).toUpperCase(), "A", "B"]);
  const out: string[] = [];
  for (let c = 68; c <= 90; c++) {
    const L = String.fromCharCode(c);
    if (skip.has(L)) continue;
    const root = `${L}:\\`;
    try {
      if (fs.existsSync(root)) out.push(root);
    } catch {
      // 카드 리더처럼 꽂힌 것이 없는 드라이브
    }
  }
  return out;
}

function space(root: string): { freeBytes: number | null; totalBytes: number | null } {
  try {
    const s = fs.statfsSync(root);
    return { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
  } catch {
    return { freeBytes: null, totalBytes: null };
  }
}

/** 지금 보이는 드라이브(USB 등). ready = 이미 '바꿀랑 백업' 폴더가 있어 자동 백업이 복사하는 곳 */
export function listUsbDrives(dataFile: string): UsbDrive[] {
  return candidateRoots(dataFile).map((root) => ({ root, ready: isDir(path.join(root, USB_FOLDER)), ...space(root) }));
}

function isDir(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 만들어 둔 백업 파일(src)을 USB 폴더에 그 날 이름으로 복사한다(임시 이름으로 다 쓴 뒤 바꿔, 중간에 뽑아도 옛 파일이 망가지지 않게).
 * 복사한 뒤 그 폴더의 오래된 백업을 세대별 규칙으로 정리한다. 복사한 파일 경로를 돌려준다.
 */
export function copyBackupTo(root: string, src: string, now = new Date()): string {
  const dir = path.join(root, USB_FOLDER);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, usbBackupName(now));
  const tmp = `${target}.tmp`;
  fs.copyFileSync(src, tmp);
  // 다 썼는지 크기로 한 번 더 본다
  if (fs.statSync(tmp).size !== fs.statSync(src).size) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`${root} 에 다 쓰지 못했습니다(남은 공간을 확인하세요).`);
  }
  fs.renameSync(tmp, target);
  for (const name of backupsToDelete(fs.readdirSync(dir))) fs.rmSync(path.join(dir, name), { force: true });
  return target;
}

/** '바꿀랑 백업' 폴더가 있는 모든 드라이브에 복사한다(실패한 곳은 errors 에). 하나라도 되면 기록을 남긴다 */
export function copyToReadyUsb(src: string, dataFile: string, now = new Date()): { written: string[]; errors: string[] } {
  const written: string[] = [];
  const errors: string[] = [];
  for (const d of listUsbDrives(dataFile).filter((x) => x.ready)) {
    try {
      written.push(copyBackupTo(d.root, src, now));
    } catch (e) {
      errors.push(`${d.root}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (written.length) writeUsbStatus(dataFile, { at: now.toISOString(), file: written[written.length - 1] });
  return { written, errors };
}

const statusPath = (dataFile: string) => path.join(path.dirname(path.resolve(dataFile)), USB_STATUS_FILE);

export function writeUsbStatus(dataFile: string, s: UsbStatus) {
  const p = statusPath(dataFile);
  fs.writeFileSync(`${p}.tmp`, JSON.stringify(s));
  fs.renameSync(`${p}.tmp`, p);
}

/** 마지막 USB 백업(없으면 null) */
export function readUsbStatus(dataFile: string): UsbStatus | null {
  try {
    const s = JSON.parse(fs.readFileSync(statusPath(dataFile), "utf8")) as UsbStatus;
    return typeof s.at === "string" && typeof s.file === "string" ? s : null;
  } catch {
    return null;
  }
}
