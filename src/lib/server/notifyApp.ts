import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { notifyCard, type NotifyCard } from "@/lib/timetable/notifyCard";
import { getMaster } from "./data";

/**
 * PC 알림 프로그램(작업 표시줄 트레이)과 화면 안 자동 새로 고침이 함께 쓰는 '새 소식 확인'.
 * 프로그램은 선생님별 연결 코드(Bearer)로, 화면은 로그인 쿠키로 묻는다.
 */

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** 알림 프로그램 버전: 응답 형식을 바꾸면 올리고, 프로그램이 이보다 낮으면 다시 내려받으라고 알린다 */
export const NOTIFY_API_VERSION = 3; // 2: 누를 때까지 남는 알림 상자, 화면에서 이미 읽은 소식도 띄움 · 3: 수업마다 한 줄(card)

/** 알림 프로그램이 띄울 소식의 나이: 이보다 오래된 소식은 (꺼져 있던 동안 쌓인 것이니) 하나씩 띄우지 않는다 */
const NOTIFY_RECENT_MS = 10 * 60_000;

/** 새 연결 코드를 만든다(이전 코드는 끊김). 코드는 이때 한 번만 돌려준다 */
export async function issueNotifyToken(userId: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const T = schema.notifyTokens;
  await db
    .insert(T)
    .values({ userId, tokenHash: hash(token) })
    .onConflictDoUpdate({ target: T.userId, set: { tokenHash: hash(token), createdAt: new Date(), lastSeenAt: null } });
  return token;
}

export async function revokeNotifyToken(userId: number) {
  await db.delete(schema.notifyTokens).where(eq(schema.notifyTokens.userId, userId));
}

export async function notifyTokenStatus(userId: number): Promise<{ createdAt: Date; lastSeenAt: Date | null } | null> {
  const [row] = await db.select({ createdAt: schema.notifyTokens.createdAt, lastSeenAt: schema.notifyTokens.lastSeenAt }).from(schema.notifyTokens).where(eq(schema.notifyTokens.userId, userId));
  return row ?? null;
}

export type NotifyUser = { id: number; role: "admin" | "teacher"; teacherId: number | null; name: string };

/** 연결 코드 → 사용자. 재직 해제된 선생님은 끊는다. 마지막 확인 시각은 5분에 한 번만 적는다 */
export async function userFromNotifyToken(token: string): Promise<NotifyUser | null> {
  if (!token || token.length > 100) return null;
  const T = schema.notifyTokens;
  const U = schema.users;
  const [row] = await db
    .select({ id: U.id, role: U.role, teacherId: U.teacherId, name: U.name, active: schema.teachers.active, lastSeenAt: T.lastSeenAt })
    .from(T)
    .innerJoin(U, eq(U.id, T.userId))
    .leftJoin(schema.teachers, eq(schema.teachers.id, U.teacherId))
    .where(eq(T.tokenHash, hash(token)));
  if (!row || (row.teacherId != null && row.active === false)) return null;
  if (!row.lastSeenAt || row.lastSeenAt.getTime() < Date.now() - 5 * 60_000)
    await db.update(T).set({ lastSeenAt: new Date() }).where(and(eq(T.userId, row.id), or(isNull(T.lastSeenAt), lt(T.lastSeenAt, new Date(Date.now() - 5 * 60_000)))));
  return { id: row.id, role: row.role, teacherId: row.teacherId, name: row.name };
}

/** card: 알림 상자 모양(버전 3부터). 옛 프로그램은 title·body 를 그대로 쓴다 */
export type NotifyItem = { id: number; title: string; body: string; url: string | null; at: string; card: NotifyCard };

/**
 * 새 소식 확인.
 * - badge: 위 메뉴 숫자와 같은 뜻(관리자는 처리할 신청 + 내 수업이 바뀜, 선생님은 안 본 소식)
 * - latest: 이 사람의 가장 최근 소식 번호(바뀌면 화면을 새로 고친다)
 * - items: since 보다 뒤에 온 최근(10분 안) 소식(오래된 것부터, 최대 5건).
 *   화면(신청 내역)이 열려 있으면 소식이 오자마자 '읽음'이 되므로, 읽음 여부와 상관없이 보낸다(알림을 놓치지 않게)
 */
export async function pollNotifications(u: Pick<NotifyUser, "id" | "role" | "teacherId">, since: number) {
  const N = schema.notifications;
  const [{ latest }] = await db.select({ latest: sql<number>`coalesce(max(${N.id}), 0)` }).from(N).where(eq(N.userId, u.id));
  const items = since >= 0
    ? await db
        .select({ id: N.id, title: N.title, body: N.body, url: N.url, at: N.createdAt })
        .from(N)
        .where(and(eq(N.userId, u.id), gt(N.id, since), gt(N.createdAt, new Date(Date.now() - NOTIFY_RECENT_MS))))
        .orderBy(asc(N.id))
        .limit(5)
    : [];
  let badge: number;
  if (u.role === "admin") {
    const [{ open }] = await db.select({ open: sql<number>`count(*)` }).from(schema.changeRequests).where(inArray(schema.changeRequests.status, ["pending", "approved"]));
    const [{ mine }] = u.teacherId
      ? await db.select({ mine: sql<number>`count(*)` }).from(N).where(and(eq(N.userId, u.id), isNull(N.readAt), sql`${N.url} like '/timetable%'`))
      : [{ mine: 0 }];
    badge = open + mine;
  } else {
    const [{ unread }] = await db.select({ unread: sql<number>`count(*)` }).from(N).where(and(eq(N.userId, u.id), isNull(N.readAt)));
    badge = unread;
  }
  // 관리자: 처리할 신청이 바뀌면(다른 관리자가 승인 등) 화면을 새로 고치려고 함께 돌려준다
  const [{ lastRequest }] =
    u.role === "admin" ? await db.select({ lastRequest: sql<number>`coalesce(max(${schema.changeRequests.id}), 0)` }).from(schema.changeRequests) : [{ lastRequest: 0 }];
  // 알림 상자 모양: 받는 선생님 수업을 먼저, 과목은 약칭으로
  let cardOf = (x: { title: string; body: string }) => notifyCard(x.title, x.body, null);
  if (items.length) {
    const m = await getMaster();
    const shorts = new Map(m.subjects.filter((x) => x.shortName).map((x) => [x.name, x.shortName!]));
    const me = u.teacherId ? m.names.teacher(u.teacherId) : null;
    cardOf = (x) => notifyCard(x.title, x.body, me, (name) => shorts.get(name) ?? name);
  }
  return {
    v: NOTIFY_API_VERSION,
    badge,
    latest,
    sig: `${latest}:${badge}:${lastRequest}`,
    items: items.map((x) => ({ ...x, url: safeNotifyUrl(x.url), at: x.at.toISOString(), card: cardOf(x) })) satisfies NotifyItem[],
  };
}

/** 소식 화면 주소만 허용(알림을 눌렀을 때 우리 사이트 안만 열리게) */
export const safeNotifyUrl = (url: string | null) => (url && url.startsWith("/") && !url.startsWith("//") && !url.includes("\\") ? url : "/requests");

