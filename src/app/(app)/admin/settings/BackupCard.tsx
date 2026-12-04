import Link from "next/link";
import path from "node:path";
import ActionForm from "@/components/ActionForm";
import SubmitButton from "@/components/SubmitButton";
import { DB_FILE } from "@/db";
import { USB_FOLDER } from "@/lib/backupFiles";
import { listUsbDrives, readUsbStatus } from "@/lib/usbBackup";
import { backupToUsbNow } from "./backupActions";

/** "2026-12-03T05:10:00Z" → "12월 3일 오후 2:10" (한국 시각) */
export function koWhen(iso: string) {
  const t = new Date(Date.parse(iso) + 9 * 3600_000);
  const h = t.getUTCHours();
  return `${t.getUTCMonth() + 1}월 ${t.getUTCDate()}일 ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, "0")}`;
}

const gb = (n: number | null) => (n == null ? "?" : (n / 1024 ** 3).toFixed(1));

/** 관리 화면 맨 아래: 백업 폴더와 USB 백업 */
export default function BackupCard() {
  const backupDir = path.join(path.dirname(DB_FILE), "backups");
  const usb = readUsbStatus(DB_FILE);
  const drives = listUsbDrives(DB_FILE);
  return (
    <section id="backup" className="space-y-3 border-t border-line pt-4 text-sm">
      <p className="text-muted">
        <b className="font-semibold text-ink">백업</b>은 교무실 서버 PC가 9시~19시 매시 정각과 업데이트 직전에 저절로 합니다. 최근 2일은 모두, 30일까지는 하루 하나, 그 전은 달마다 하나씩
        남깁니다. 백업 파일은 그 PC의 <span className="mono rounded bg-faint px-1.5 py-0.5 text-ink">{backupDir}</span> 폴더에 있습니다. 되살리기는{" "}
        <Link href="/help#backup" className="underline underline-offset-2">
          도움말
        </Link>
        을 보세요.
      </p>
      <div className="rounded-md border border-line p-3">
        <div className="font-semibold">USB 백업 (PC가 고장 나도 살릴 수 있게)</div>
        <p className="mt-1 text-muted">
          마지막 USB 백업: {usb ? <b className="text-ink">{koWhen(usb.at)}</b> : <b className="text-red-700">아직 없음</b>}
          {usb && <span className="mono"> ({usb.file})</span>}
        </p>
        <p className="mt-1 text-muted">
          교무실 서버 PC에 USB를 꽂고 아래에서 고르면, 그 USB에 &lsquo;{USB_FOLDER}&rsquo; 폴더를 만들어 지금 백업합니다. 그다음부터는 그 USB가 꽂혀 있을 때마다 자동 백업이 그 날
          백업을 복사합니다. 늘 꽂아 두지 않아도 되지만, <b className="text-ink">일주일에 한 번은 꽂아 두세요</b>(7일 넘게 없으면 &lsquo;오늘&rsquo; 화면에 알림이 뜹니다).
        </p>
        {drives.length ? (
          <ul className="mt-2 space-y-2">
            {drives.map((d) => (
              <li key={d.root} className="flex flex-wrap items-center gap-2">
                <span className="mono font-semibold">{d.root}</span>
                <span className="text-muted">
                  ({gb(d.totalBytes)}GB 중 {gb(d.freeBytes)}GB 남음){d.ready ? " · 자동 복사하는 USB" : ""}
                </span>
                <ActionForm action={backupToUsbNow}>
                  <input type="hidden" name="root" value={d.root} />
                  <SubmitButton className={d.ready ? "btn" : "btn-primary"}>{d.ready ? "지금 백업" : "이 USB에 백업"}</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 box-warn">USB가 보이지 않습니다. 교무실 서버 PC에 USB를 꽂은 뒤 이 화면을 새로 고쳐 주세요.</p>
        )}
      </div>
    </section>
  );
}
