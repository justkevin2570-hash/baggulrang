"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type FormResult } from "@/lib/formResult";
import { requireAdmin } from "@/lib/server/auth";
import { backupToUsb } from "@/lib/server/usbBackup";
import { guardDb } from "@/lib/server/dbGuard";

/** 관리 › USB 백업: 고른 USB 에 지금 백업하고, 다음부터 자동 백업이 복사할 곳으로 정한다 */
async function backupToUsbNowImpl(f: FormData): Promise<FormResult> {
  await requireAdmin();
  try {
    const file = await backupToUsb(String(f.get("root") ?? ""));
    return done(`USB 에 백업했습니다: ${file}. 이 USB 가 꽂혀 있으면 자동 백업 때마다 복사합니다.`);
  } catch (e) {
    return failed(`USB 에 백업하지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    revalidatePath("/admin", "layout");
  }
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const backupToUsbNow = guardDb(backupToUsbNowImpl);
