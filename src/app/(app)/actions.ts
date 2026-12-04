"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { extendSession, logout, requireUser } from "@/lib/server/auth";
import { guardDb } from "@/lib/server/dbGuard";

async function logoutActionImpl() {
  await logout();
  redirect("/login");
}

/** 쓰는 동안 로그인 기간을 늘린다(남은 기간이 15일보다 적을 때만 화면에서 부른다) */
async function keepSessionActionImpl() {
  await extendSession();
}

/** 시간표 위 '새 소식' 띠의 [확인했어요]: 안 본 소식을 모두 읽음으로 */
async function readNewsActionImpl() {
  const user = await requireUser();
  await db.update(schema.notifications).set({ readAt: new Date() }).where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
  revalidatePath("/", "layout");
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const logoutAction = guardDb(logoutActionImpl);
export const keepSessionAction = guardDb(keepSessionActionImpl);
export const readNewsAction = guardDb(readNewsActionImpl);
