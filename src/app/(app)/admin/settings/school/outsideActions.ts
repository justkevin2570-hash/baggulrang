"use server";

import { revalidatePath } from "next/cache";
import { done, failed, type FormResult } from "@/lib/formResult";
import { requireAdmin } from "@/lib/server/auth";
import { disableOutsideView, enableOutsideView, GitHubError, replaceToken, uploadIfNeeded } from "@/lib/server/outsideView";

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

export async function enableOutside(f: FormData): Promise<FormResult> {
  return run(async () => {
    const url = await enableOutsideView(String(f.get("org") ?? ""), String(f.get("token") ?? ""));
    return done(`학교 밖 보기를 켰습니다. 주소가 처음 열리기까지 1~2분쯤 걸립니다: ${url}`);
  });
}

export async function replaceOutsideToken(f: FormData): Promise<FormResult> {
  return run(async () => {
    await replaceToken(String(f.get("token") ?? ""));
    await uploadIfNeeded(true);
    return done("열쇠를 바꾸고 시간표를 새로 올렸습니다.");
  });
}

export async function uploadOutsideNow(): Promise<FormResult> {
  return run(async () => {
    await uploadIfNeeded(true);
    return done("시간표를 올렸습니다. 1~2분 뒤 주소에 반영됩니다.");
  });
}

export async function disableOutside(f: FormData): Promise<FormResult> {
  return run(async () => {
    const del = f.get("delete") === "1";
    const err = await disableOutsideView(del);
    if (err) return done(`학교 밖 보기를 껐습니다. 다만 GitHub 저장소는 지우지 못했습니다(GitHub 에서 직접 지워 주세요): ${err}`);
    return done(del ? "학교 밖 보기를 끄고 GitHub 저장소도 지웠습니다." : "학교 밖 보기를 껐습니다. GitHub 저장소와 주소는 마지막 시간표로 남아 있습니다.");
  });
}
