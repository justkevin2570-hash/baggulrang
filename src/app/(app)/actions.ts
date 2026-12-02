"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { extendSession, logout, requireUser } from "@/lib/server/auth";

export async function logoutAction() {
  await logout();
  redirect("/login");
}

/** 쓰는 동안 로그인 기간을 늘린다(남은 기간이 15일보다 적을 때만 화면에서 부른다) */
export async function keepSessionAction() {
  await extendSession();
}

/** 시간표 위 '새 소식' 띠의 [확인했어요]: 안 본 소식을 모두 읽음으로 */
export async function readNewsAction() {
  const user = await requireUser();
  await db.update(schema.notifications).set({ readAt: new Date() }).where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
  revalidatePath("/", "layout");
}
