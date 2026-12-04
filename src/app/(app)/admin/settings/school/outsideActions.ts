"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type FormResult } from "@/lib/formResult";
import { requireAdmin } from "@/lib/server/auth";
import { disableOutsideView, enableOutsideView, GitHubError, replaceToken, uploadIfNeeded } from "@/lib/server/outsideView";
import { guardDb } from "@/lib/server/dbGuard";

/** GitHub 오류는 알림으로, 그 밖의 오류는 그대로 */
async function run(fn: () => Promise<FormResult>): Promise<FormResult> {
  await requireAdmin();
  try {
    return await fn();
  } catch (e) {
    if (e instanceof GitHubError) return failed(e.message);
    throw e;
  } finally {
    revalidatePath("/admin", "layout");
  }
}

async function enableOutsideImpl(f: FormData): Promise<FormResult> {
  return run(async () => {
    const url = await enableOutsideView(String(f.get("org") ?? ""), String(f.get("token") ?? ""));
    return done(`학교 밖 보기를 켰습니다. 주소가 처음 열리기까지 1~2분쯤 걸립니다: ${url}`);
  });
}

async function replaceOutsideTokenImpl(f: FormData): Promise<FormResult> {
  return run(async () => {
    await replaceToken(String(f.get("token") ?? ""));
    await uploadIfNeeded(true);
    return done("열쇠를 바꾸고 시간표를 새로 올렸습니다.");
  });
}

async function uploadOutsideNowImpl(): Promise<FormResult> {
  return run(async () => {
    await uploadIfNeeded(true);
    return done("시간표를 올렸습니다. 1~2분 뒤 주소에 반영됩니다.");
  });
}

async function disableOutsideImpl(f: FormData): Promise<FormResult> {
  return run(async () => {
    const del = f.get("delete") === "1";
    const err = await disableOutsideView(del);
    if (err) return done(`학교 밖 보기를 껐습니다. 다만 GitHub 저장소는 지우지 못했습니다(GitHub 에서 직접 지워 주세요): ${err}`);
    return done(del ? "학교 밖 보기를 끄고 GitHub 저장소도 지웠습니다." : "학교 밖 보기를 껐습니다. GitHub 저장소와 주소는 마지막 시간표로 남아 있습니다.");
  });
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const enableOutside = guardDb(enableOutsideImpl);
export const replaceOutsideToken = guardDb(replaceOutsideTokenImpl);
export const uploadOutsideNow = guardDb(uploadOutsideNowImpl);
export const disableOutside = guardDb(disableOutsideImpl);
