import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { eq, and, gt, lt, ne, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db, schema } from "@/db";

export const SESSION_COOKIE = "tt_session";
const SESSION_DAYS = 30;
/** 함께 쓰는 PC에서 로그인했을 때: 브라우저를 닫으면 끝나고, 열어 두어도 이 시간이 지나면 끝난다 */
const SHARED_HOURS = 12;

export type SessionUser = {
  id: number;
  loginId: string;
  name: string;
  role: "admin" | "teacher";
  teacherId: number | null;
  /** 행사 처리 권한(관리자는 이 값과 상관없이 가능) */
  canManageEvents: boolean;
  /** 관리자가 정해 준 비밀번호라 본인이 바꿔야 함 */
  mustChangePassword: boolean;
  /** 이 로그인이 끝나는 때(공용 PC 로그인은 12시간 안) */
  sessionExpires?: Date;
  /** 여럿이 함께 쓰는 PC에서 한 로그인 */
  sharedSession?: boolean;
};

/** 공용 PC 로그인인지(로그인할 때 '여럿이 함께 쓰는 PC입니다'에 체크한 경우) */
export const isSharedSession = (u: Pick<SessionUser, "sharedSession">) => !!u.sharedSession;

/** 행사 처리(등록·수정·취소)를 할 수 있는지: 관리자이거나 행사 권한을 받은 교사 */
export const canManageEvents = (u: Pick<SessionUser, "role" | "canManageEvents">) => u.role === "admin" || u.canManageEvents;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/*
 * 로그인 시도 제한(서버를 다시 켜면 풀림).
 *  - 같은 PC(주소)에서 같은 아이디로 10분 안에 5번 틀리면 그 PC에서만 10분 잠근다
 *    → 다른 사람이 자기 자리에서 내 아이디를 틀려도 내 PC는 잠기지 않는다
 *  - 여러 PC에서 돌아가며 맞혀 보는 것을 막으려고, 아이디 하나에 10분 동안 30번 틀리면 10분 잠근다.
 *    주소는 보내는 쪽이 꾸밀 수 있으므로(X-Forwarded-For) 이 잠금이 실제로 맞혀 보기를 막는 장치다.
 *  - 단, 그 아이디로 로그인에 성공한 적 있는 브라우저(아래 '아는 기기' 쿠키)는 위 두 잠금을 받지 않는다.
 *    → 누가 남의 아이디를 일부러 30번 틀려도 본인은 늘 쓰던 PC·휴대폰에서 그대로 들어온다.
 *    아는 기기는 그 기기에서 5번 틀렸을 때만 10분 잠긴다(쿠키는 남이 만들 수 없어 남이 잠글 수 없다).
 */
const MAX_FAILS = 5;
const MAX_FAILS_ANYWHERE = 30;
const LOCK_MS = 10 * 60_000;
const fails = ((globalThis as unknown as { loginFails?: Map<string, { n: number; first: number; until: number }> }).loginFails ??= new Map());

export type LoginResult = "ok" | "bad" | "locked" | "inactive";

/** 아이디는 대소문자를 가리지 않는다(휴대폰 자판이 첫 글자를 대문자로 바꾸는 일이 잦다) */
export const sameLoginId = (loginId: string) => sql`lower(${schema.users.loginId}) = ${loginId.trim().toLowerCase()}`;

/** 그 아이디의 로그인 잠금을 푼다(관리자가 '잠금 풀기'를 누르거나 비밀번호를 다시 정해 줄 때) */
export function clearLoginFails(loginId: string) {
  const id = loginId.trim().toLowerCase();
  for (const k of [...fails.keys()]) if (k === id || k.endsWith(`|${id}`)) fails.delete(k);
}

/** 지금 잠겨 있는 아이디(소문자). 교사 · 계정 화면에서 '잠금 풀기'를 보여 주는 데 쓴다 */
export function lockedLoginIds(): Set<string> {
  const now = Date.now();
  const out = new Set<string>();
  for (const [k, v] of fails) if (v.until > now) out.add(k.includes("|") ? k.slice(k.indexOf("|") + 1) : k);
  return out;
}

/** 아는 기기 쿠키: 이 브라우저에서 그 아이디로 로그인에 성공한 적이 있다는 표시(로그인 자체를 대신하지는 않는다) */
const DEVICE_COOKIE = "tt_dev";
const DEVICE_DAYS = 365;
/** 서명 열쇠로 비밀번호 해시를 쓴다: 비밀번호가 바뀌면 예전 기기 표시는 저절로 무효가 된다 */
const deviceSign = (user: { id: number; passwordHash: string }, nonce: string) => createHmac("sha256", user.passwordHash).update(`${user.id}.${nonce}`).digest("base64url");

/** 아는 기기면 그 기기의 표식(nonce), 아니면 null */
async function knownDevice(user: { id: number; passwordHash: string }): Promise<string | null> {
  const [uid, nonce, sig] = ((await cookies()).get(DEVICE_COOKIE)?.value ?? "").split(".");
  if (!nonce || !sig || Number(uid) !== user.id || !/^[\w-]{16,64}$/.test(nonce)) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(deviceSign(user, nonce));
  return a.length === b.length && timingSafeEqual(a, b) ? nonce : null;
}

async function rememberDevice(user: { id: number; passwordHash: string }) {
  const nonce = randomBytes(18).toString("base64url");
  (await cookies()).set(DEVICE_COOKIE, `${user.id}.${nonce}.${deviceSign(user, nonce)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    maxAge: DEVICE_DAYS * 86400,
  });
}

/** 없는 아이디도 같은 시간만큼 걸리게 견줄 가짜 해시(응답 시간으로 아이디가 있는지 알 수 없게) */
const DUMMY_HASH = bcrypt.hashSync("-", 10);

async function clientAddress(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "-";
}

export async function login(loginId: string, password: string, shared = false): Promise<LoginResult> {
  const id = loginId.trim().toLowerCase();
  const [user] = await db.select().from(schema.users).where(sameLoginId(id));
  // 아는 기기는 그 기기만의 횟수로 센다(남이 틀린 횟수와 상관없음)
  const device = user ? await knownDevice(user) : null;
  const keys: [string, number][] = device
    ? [[`dev:${device}|${id}`, MAX_FAILS]]
    : [
        [`${await clientAddress()}|${id}`, MAX_FAILS],
        [id, MAX_FAILS_ANYWHERE],
      ];
  const now = Date.now();
  if (keys.some(([k]) => (fails.get(k)?.until ?? 0) > now)) return "locked";
  const right = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !right) {
    let locked = false;
    for (const [k, max] of keys) {
      const f = fails.get(k);
      const cur = f && now - f.first < LOCK_MS ? f : { n: 0, first: now, until: 0 };
      cur.n++;
      if (cur.n >= max) cur.until = now + LOCK_MS;
      fails.set(k, cur);
      locked ||= cur.until > now;
    }
    if (fails.size > 5000) for (const [k, v] of fails) if (now - v.first > LOCK_MS && v.until < now) fails.delete(k);
    return locked ? "locked" : "bad";
  }
  fails.delete(keys[0][0]);
  // 재직 해제한 선생님은 로그인할 수 없다
  if (user.teacherId != null) {
    const [t] = await db.select({ active: schema.teachers.active }).from(schema.teachers).where(eq(schema.teachers.id, user.teacherId));
    if (t && !t.active) return "inactive";
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (shared ? SHARED_HOURS * 3600_000 : SESSION_DAYS * 86400_000));
  await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date()));
  await db.insert(schema.sessions).values({ id: hash(token), userId: user.id, expiresAt, shared });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    // 함께 쓰는 PC: 날짜를 주지 않아 브라우저를 닫으면 지워지게 한다
    ...(shared ? {} : { expires: expiresAt }),
  });
  // 내 기기로 기억(함께 쓰는 PC는 기억하지 않는다)
  if (!shared && !device) await rememberDevice(user);
  return "ok";
}

/**
 * 쓰는 동안 로그인을 늘린다: 남은 기간이 절반(15일)보다 적으면 오늘부터 다시 30일로.
 * 매일 쓰는 선생님이 로그인한 날부터 30일째에 갑자기 끊기지 않게 한다. 공용 PC 로그인은 늘리지 않는다.
 * 쿠키를 고쳐 써야 하므로 서버 액션에서만 부른다.
 */
export async function extendSession(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const u = await userFromToken(token);
  if (!u || !token || u.sharedSession || !u.sessionExpires) return;
  if (u.sessionExpires.getTime() - Date.now() > (SESSION_DAYS / 2) * 86400_000) return;
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.update(schema.sessions).set({ expiresAt }).where(eq(schema.sessions.id, hash(token)));
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    path: "/",
    expires: expiresAt,
  });
}

/** 로그인을 늘릴 때가 됐는지(화면에서 extendSession 을 부를지 정하는 데 쓴다) */
export const needsExtend = (u: Pick<SessionUser, "sharedSession" | "sessionExpires">) => !u.sharedSession && !!u.sessionExpires && u.sessionExpires.getTime() - Date.now() < (SESSION_DAYS / 2) * 86400_000;

/** 그 사용자의 로그인을 모두 끊는다(비밀번호 재설정·재직 해제·계정 삭제 때) */
export async function endSessions(userId: number) {
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
  // PC 알림 프로그램 연결도 함께 끊는다
  await db.delete(schema.notifyTokens).where(eq(schema.notifyTokens.userId, userId));
}

/** 돌아갈 주소: 우리 사이트 안의 경로만 허용 */
export function safeBack(v: unknown, fallback: string): string {
  const s = String(v ?? "");
  // 탭·줄바꿈 같은 제어문자는 브라우저가 지우고 읽어 "/\t/남의사이트"가 "//남의사이트"가 될 수 있다
  return s.startsWith("/") && !s.startsWith("//") && !s.includes("\\") && !/[\x00-\x1f\x7f]/.test(s) ? s : fallback;
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.id, hash(token)));
  jar.delete(SESSION_COOKIE);
}

export async function userFromToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const [row] = await db
    .select({
      id: schema.users.id,
      loginId: schema.users.loginId,
      name: schema.users.name,
      role: schema.users.role,
      teacherId: schema.users.teacherId,
      canManageEvents: schema.users.canManageEvents,
      mustChangePassword: schema.users.mustChangePassword,
      sessionExpires: schema.sessions.expiresAt,
      sharedSession: schema.sessions.shared,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, hash(token)), gt(schema.sessions.expiresAt, new Date())));
  return row ?? null;
}

export const getUser = cache(async (): Promise<SessionUser | null> => {
  return userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
});

/**
 * 로그인한 사용자. 관리자가 정해 준 비밀번호를 아직 안 바꿨으면 어떤 화면·기능도 쓰지 못하고
 * 비밀번호 바꾸기로 보낸다(화면뿐 아니라 서버 기능·내려받기도 여기서 막힌다).
 * 비밀번호 바꾸기 화면·기능과 바깥 틀만 allowTemporaryPassword 로 예외.
 */
export async function requireUser(opts: { allowTemporaryPassword?: boolean } = {}): Promise<SessionUser> {
  const u = await getUser();
  if (!u) {
    // 로그인이 끝났으면 보던 화면 주소를 붙여 보내, 다시 로그인하면 그 화면으로 돌아오게 한다
    const back = safeBack((await headers()).get("x-tt-path"), "/");
    redirect(back === "/" ? "/login" : `/login?next=${encodeURIComponent(back)}`);
  }
  if (u.mustChangePassword && !opts.allowTemporaryPassword) redirect("/account");
  return u;
}

export async function requireAdmin(): Promise<SessionUser> {
  const u = await requireUser();
  if (u.role !== "admin") redirect("/");
  return u;
}

/** 행사 처리 화면·서버 액션용 가드 */
export async function requireEventManager(): Promise<SessionUser> {
  const u = await requireUser();
  if (!canManageEvents(u)) redirect("/");
  return u;
}

export function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}

/**
 * 내 비밀번호 바꾸기: 지금 비밀번호를 확인한 뒤 바꾸고, 지금 쓰는 곳을 뺀 다른 곳의 로그인은 끊는다.
 * 실패하면 이유(문장)를, 성공하면 null을 돌려준다.
 */
export async function changeOwnPassword(userId: number, current: string, next: string): Promise<string | null> {
  if (next.length < 8) return "새 비밀번호는 8자 이상으로 정하세요.";
  const [user] = await db.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, userId));
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) return "지금 비밀번호가 맞지 않습니다.";
  if (await bcrypt.compare(next, user.passwordHash)) return "지금과 다른 비밀번호로 정하세요.";
  // 아는 기기 표시는 비밀번호에 묶여 있으므로, 이 기기가 아는 기기였다면 새 비밀번호로 다시 적어 둔다
  const wasKnown = await knownDevice({ id: userId, passwordHash: user.passwordHash });
  const passwordHash = await hashPassword(next);
  await db.update(schema.users).set({ passwordHash, mustChangePassword: false }).where(eq(schema.users.id, userId));
  if (wasKnown) await rememberDevice({ id: userId, passwordHash });
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  await db.delete(schema.sessions).where(token ? and(eq(schema.sessions.userId, userId), ne(schema.sessions.id, hash(token))) : eq(schema.sessions.userId, userId));
  return null;
}
