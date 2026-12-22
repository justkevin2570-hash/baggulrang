"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { done, type FormResult } from "@/lib/formResult";
import { looksCreative } from "@/lib/timetable/creative";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { db, schema } from "@/db";
import { addDays, dateRange, formatDateShort, isDateStr, isSchoolDay, todayKST, weekdayOf } from "@/lib/timetable/dates";
import { ABSENCE_TYPES, type AbsenceType } from "@/db/schema";
import { lessonOn } from "@/lib/timetable/effective";
import { ChangeBusyError, withChangeLock } from "@/lib/server/changeLock";
import { parseBlockText } from "@/lib/timetable/blocks";
import { guessEmptyDepartments } from "@/lib/timetable/departments";
import { publicNameError } from "@/lib/timetable/publicNames";
import { setPublicName, syncPublicNames } from "@/lib/server/publicNames";
import { getMaster } from "@/lib/server/data";
import { blockLessonClash, replaceTeacherBlocks } from "@/lib/server/teacherBlocks";
import { clearLoginFails, endSessions, hashPassword, requireAdmin, safeBack, sameLoginId } from "@/lib/server/auth";
import { LOGIN_ID_MAX, passwordRuleError } from "@/lib/passwordRules";
import { phoneRefusal } from "@/lib/server/device";
import { flashUrl } from "@/lib/server/flash";
import { guardDb } from "@/lib/server/dbGuard";
import { josa } from "@/lib/josa";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => Number(f.get(k));
/** 저장하지 못한 까닭을 알리고 멈춘다(화면은 그대로, 적던 값도 그대로). path 는 예전 호출 모양을 남겨 둔 것 */
function fail(_path: string, msg: string): never {
  throw new FormError(msg);
}

/** 저장 버튼 공통: FormError 는 화면에 보일 까닭으로 돌려주고, 나머지 오류는 그대로 던진다 */
async function guard(run: () => Promise<FormResult>): Promise<FormResult> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof FormError || e instanceof ChangeBusyError) return { ok: false, error: e.message };
    throw e;
  }
}

/** "1400", "9:05", "14:00" → "14:00". 알아볼 수 없으면 null */
function hhmm(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2}):?(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

/* 학교 설정 */

/** 저장하지 못한 까닭. 화면에 그대로 보여 주고, 적던 값은 남긴다 */
class FormError extends Error {}

async function saveSettingsImpl(f: FormData): Promise<FormResult> {
  await requireAdmin();
  return guard(async () => {
    // 교시 수를 줄일 때 검사(그 교시의 수업·교체)와 저장 사이에 교체가 끼어들지 않게 변경 잠금 안에서(10차 점검 AE14)
    await withChangeLock(() => writeSettings(f));
    revalidatePath("/", "layout");
    return done("학교 설정을 저장했습니다.");
  });
}

async function writeSettings(f: FormData) {
  const stop = (msg: string): never => {
    throw new FormError(msg);
  };
  const WD = ["월", "화", "수", "목", "금"];
  const periodsPerDay = [1, 2, 3, 4, 5].map((d) => Math.max(0, Math.min(10, Math.floor(num(f, `ppd${d}`)) || 0)));
  const maxP = Math.max(...periodsPerDay);
  const [termStart, termEnd] = [str(f, "termStart") || null, str(f, "termEnd") || null];
  if ((termStart && !isDateStr(termStart)) || (termEnd && !isDateStr(termEnd))) stop("학기 시작·끝 날짜를 다시 골라 주세요.");
  if (termStart && termEnd && termStart > termEnd) stop("학기 시작이 학기 끝보다 늦습니다. 날짜를 확인해 주세요.");
  // 교시 수를 줄일 때: 그 교시에 아직 수업·옮겨 둔 교체가 있으면 막는다
  const today = todayKST();
  const [current] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  const oldPpd = current?.periodsPerDay ?? [7, 7, 7, 7, 7];
  const gone = (weekday: number, period: number) => period > (periodsPerDay[weekday - 1] ?? 0);
  const slotName = (weekday: number, period: number) => `${WD[weekday - 1]}요일 ${period}교시`;
  const over = (await db.select({ weekday: schema.lessons.weekday, period: schema.lessons.period, validTo: schema.lessons.validTo }).from(schema.lessons)).filter((l) => (l.validTo == null || l.validTo >= today) && gone(l.weekday, l.period));
  if (over.length) stop(`교시 수를 줄일 수 없습니다. ${[...new Set(over.map((l) => slotName(l.weekday, l.period)))].sort().join(", ")}에 수업 ${over.length}개가 있습니다. 기본 시간표에서 먼저 옮기거나 지우세요.`);
  // 지금은 있는 교시로 옮겨 둔 앞으로의 교체가, 줄이고 나면 없는 교시가 되는 경우
  const moved = (await db.select({ date: schema.lessonOverrides.date, targetDate: schema.lessonOverrides.targetDate, targetPeriod: schema.lessonOverrides.targetPeriod }).from(schema.lessonOverrides).where(and(eq(schema.lessonOverrides.active, true), isNotNull(schema.lessonOverrides.targetPeriod))))
    .map((o) => ({ date: o.targetDate ?? o.date, period: o.targetPeriod! }))
    .filter((o) => o.date >= today && weekdayOf(o.date) <= 5 && o.period <= (oldPpd[weekdayOf(o.date) - 1] ?? 0) && gone(weekdayOf(o.date), o.period));
  if (moved.length) stop(`교시 수를 줄일 수 없습니다. 그 교시로 옮겨 둔 교체가 ${moved.length}건 있습니다(${[...new Set(moved.map((o) => `${formatDateShort(o.date)} ${o.period}교시`))].slice(0, 5).join(", ")}). 기록 메뉴에서 먼저 취소하세요.`);
  // 교시 시간: 적은 것은 14:00 꼴이어야 하고 시작이 끝보다 빨라야 한다(둘 다 비우면 그대로 둔다)
  const times: { p: number; startTime: string; endTime: string }[] = [];
  for (let p = 1; p <= maxP; p++) {
    const [rawS, rawE] = [str(f, `start${p}`), str(f, `end${p}`)];
    if (!rawS && !rawE) continue;
    const [startTime, endTime] = [hhmm(rawS), hhmm(rawE)];
    if (!startTime || !endTime) stop(`${p}교시 시간을 09:00처럼 적어 주세요(시작과 끝 모두).`);
    if (startTime! >= endTime!) stop(`${p}교시는 시작 시각이 끝 시각보다 빨라야 합니다.`);
    times.push({ p, startTime: startTime!, endTime: endTime! });
  }
  const approvalLine = str(f, "approvalLine")
    .split(/[,，·]/)
    .map((x) => x.trim().slice(0, 12))
    .filter(Boolean)
    .slice(0, 6);
  // 하루 최대·연속 수업: 1~12 사이로
  const within = (v: number, fallback: number) => (Number.isFinite(v) && v >= 1 ? Math.min(12, Math.floor(v)) : fallback);
  // 학교급과 한 교시 수업 시간(분): 교시 시간을 적을 때 끝 시각을 채우는 데만 쓴다
  const schoolLevel = str(f, "schoolLevel") === "middle" ? "middle" : "high";
  const values = {
    schoolName: str(f, "schoolName").slice(0, 100) || "우리고등학교",
    termStart,
    termEnd,
    periodsPerDay,
    maxDailyLessons: within(num(f, "maxDailyLessons"), 5),
    maxConsecutiveLessons: within(num(f, "maxConsecutiveLessons"), 3),
    schoolLevel,
    lessonMinutes: Math.max(1, Math.min(180, num(f, "lessonMinutes") || (schoolLevel === "middle" ? 45 : 50))),
    allowExtraSlots: f.get("allowExtraSlots") === "1",
    showAbsenceType: f.get("showAbsenceType") === "1",
    autoApply: f.get("autoApply") === "1",
    ...(approvalLine.length ? { approvalLine } : {}),
  };
  await db.insert(schema.settings).values({ id: 1, ...values }).onConflictDoUpdate({ target: schema.settings.id, set: values });
  for (const t of times) {
    await db.insert(schema.periods).values({ number: t.p, startTime: t.startTime, endTime: t.endTime }).onConflictDoUpdate({ target: schema.periods.number, set: { startTime: t.startTime, endTime: t.endTime } });
  }
  // 줄어든 교시의 시간 줄은 지운다
  await db.delete(schema.periods).where(sql`${schema.periods.number} > ${maxP}`);
}

/* 교사 */
type TeacherInput = { id: number; name: string; department: string; active: boolean; homeroom?: number | null; loginId: string; password: string; /** 학교 밖 보기 공개 이름(undefined 면 그대로, 빈칸이면 교과명으로) */ publicName?: string };

/**
 * 교사 한 명 저장(추가·수정). 문제가 있으면 FormError 를 던지고 아무것도 바꾸지 않는다.
 * @returns 재직을 해제했는데 남은 일(앞으로의 기본 수업·맡은 대강·감독·진행 중 신청)을 알리는 말. 없으면 ""
 */
async function writeTeacher(t: TeacherInput, meId: number): Promise<string> {
  const stop = (msg: string): never => {
    throw new FormError(msg);
  };
  const values = { name: t.name.trim().slice(0, 50), department: t.department.replace(/\s+/g, "").slice(0, 50) || null, active: t.active };
  if (!values.name) stop("이름을 입력하세요.");
  // 비밀번호는 지우지 않고 규칙으로 검사한다(공백만 적었으면 안 바꿈)
  const password = t.password.trim() ? t.password : "";
  const [existing] = t.id ? await db.select().from(schema.users).where(eq(schema.users.teacherId, t.id)) : [];
  // 아이디를 비우고 비밀번호만 넣으면 이름을 아이디로. 표에 미리 채운 이름(계정 없는 선생님)은 비밀번호를 넣을 때만 계정이 된다
  let loginId = t.loginId.trim().slice(0, 50);
  if (!existing && !loginId && password) loginId = values.name;
  if (!existing && !password && loginId) {
    const [before] = t.id ? await db.select({ name: schema.teachers.name }).from(schema.teachers).where(eq(schema.teachers.id, t.id)) : [];
    if (loginId === values.name || loginId === before?.name) loginId = "";
  }
  const pwRule = password ? passwordRuleError(password, loginId || existing?.loginId) : null;
  if (pwRule) stop(`${values.name}: ${pwRule} (선생님은 처음 로그인할 때 본인 비밀번호로 바꿉니다.)`);
  // 본인 줄의 재직을 끄면 바로 로그아웃되고 다시 들어올 수 없게 된다(관리자가 혼자면 풀 방법이 없음)
  if (existing && existing.id === meId && !values.active) stop("지금 로그인한 본인 계정은 재직을 해제할 수 없습니다. 다른 관리자 계정으로 해 주세요.");
  if (loginId) {
    const [dup] = await db.select().from(schema.users).where(and(sameLoginId(loginId), existing ? ne(schema.users.id, existing.id) : undefined));
    if (dup) stop(`${values.name}: 아이디 ${josa(loginId, "은/는")} 이미 사용 중입니다(대소문자는 가리지 않습니다).`);
    if (!existing && !password) stop(`${values.name}: 새 계정은 비밀번호가 필요합니다.`);
  }
  // 공개 이름: 바뀐 것만, 저장하기 전에 검사(실명·남이 쓰는 이름·5자)
  const pubRows = await db.select({ id: schema.teachers.id, name: schema.teachers.name, publicName: schema.teachers.publicName, auto: schema.teachers.publicNameAuto }).from(schema.teachers);
  const mine = pubRows.find((r) => r.id === t.id);
  const pubRaw = t.publicName?.trim();
  const pubChange = pubRaw !== undefined && !!mine && (mine.auto ? pubRaw !== "" : pubRaw !== (mine.publicName ?? ""));
  if (pubChange) {
    const err = publicNameError(pubRaw, t.id, pubRows.map((r) => (r.id === t.id ? { ...r, name: values.name } : r)));
    if (err) stop(`${values.name}: ${err}`);
  }
  // 담임 반(목록의 줄에서만 고친다)
  const homeroom = t.homeroom !== undefined ? { homeroomClassId: t.homeroom || null } : {};
  let teacherId = t.id;
  if (t.id) await db.update(schema.teachers).set({ ...values, ...homeroom }).where(eq(schema.teachers.id, t.id));
  else teacherId = (await db.insert(schema.teachers).values(values).returning({ id: schema.teachers.id }))[0].id;

  // 로그인 계정
  if (loginId) {
    // 비밀번호를 다시 정해 주면 로그인 잠금도 푼다
    if (password) clearLoginFails(existing?.loginId ?? loginId);
    if (existing) {
      await db.update(schema.users).set({ loginId, name: values.name, ...(password ? { passwordHash: await hashPassword(password), mustChangePassword: true } : {}) }).where(eq(schema.users.id, existing.id));
      // 비밀번호를 다시 정했거나 재직을 해제했으면 이미 로그인된 기기는 끊는다
      if (password || !values.active) await endSessions(existing.id);
    } else {
      await db.insert(schema.users).values({ loginId, name: values.name, passwordHash: await hashPassword(password), role: "teacher", teacherId, mustChangePassword: true });
    }
  } else if (!values.active && existing) await endSessions(existing.id);
  if (pubChange) {
    const err = await setPublicName(teacherId, pubRaw);
    if (err) stop(`${values.name}: ${err}`);
  }
  // 교과가 바뀌었으면 앱이 정하는 공개 이름(교과명·번호)도 맞춘다
  await syncPublicNames();
  if (values.active) return "";
  return leftAfterLeave(teacherId, values.name);
}

/** 재직을 해제한 선생님에게 남은 일: 앞으로의 기본 수업, 맡기로 확정된 대강·자습 감독, 진행 중 교체 신청 */
async function leftAfterLeave(teacherId: number, name: string): Promise<string> {
  const today = todayKST();
  const lessons = (await db.select({ validTo: schema.lessons.validTo }).from(schema.lessons).where(eq(schema.lessons.teacherId, teacherId))).filter((l) => l.validTo == null || l.validTo >= today).length;
  const o = schema.lessonOverrides;
  const covers = (await db.select({ date: o.date, lessonTeacher: schema.lessons.teacherId }).from(o).innerJoin(schema.lessons, eq(schema.lessons.id, o.lessonId)).where(and(eq(o.active, true), eq(o.teacherId, teacherId)))).filter((x) => x.date >= today && x.lessonTeacher !== teacherId).length;
  const open = (await db.select({ teacherId: schema.changeRequests.teacherId, ops: schema.changeRequests.ops }).from(schema.changeRequests).where(inArray(schema.changeRequests.status, ["pending", "approved"]))).filter(
    (r) => r.teacherId === teacherId || r.ops.some((op) => op.teacherId === teacherId),
  ).length;
  const parts = [lessons && `앞으로의 기본 수업 ${lessons}시간`, covers && `맡기로 한 대강·자습 ${covers}건`, open && `진행 중 교체 신청 ${open}건`].filter(Boolean);
  return parts.length ? `${name} 선생님의 재직을 해제했지만 ${josa(parts.join(", "), "이/가")} 남아 있습니다. 수업은 '수업 넘기기'나 기본 시간표 편집으로, 대강·자습은 교체 화면에서 다른 선생님으로, 신청은 신청 메뉴에서 처리해 주세요.` : "";
}

async function saveTeacherImpl(f: FormData): Promise<FormResult> {
  return guard(() => saveTeacherRun(f));
}

async function saveTeacherRun(f: FormData): Promise<FormResult> {
  const me = await requireAdmin();
  const name = str(f, "name");
  let left = "";
  try {
    left = await writeTeacher({ id: num(f, "id") || 0, name, department: str(f, "department"), active: f.get("active") === "on", homeroom: f.has("homeroom") ? num(f, "homeroom") || null : undefined, loginId: str(f, "loginId"), password: str(f, "password"), publicName: f.has("publicName") ? str(f, "publicName") : undefined }, me.id);
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    fail("/admin/teachers", e.message);
  }
  revalidatePath("/", "layout");
  // 재직 해제했는데 남은 수업이 있으면 화면 위 안내 상자로 알린다(주소만 바꾸고 스크롤은 그대로)
  if (left) return done("저장했습니다.", flashUrl("/admin/teachers", { left }));
  return done("저장했습니다.");
}

/** 교사 표에서 고친 줄을 한꺼번에 저장한다. 문제가 있는 줄은 건너뛰고 까닭을 돌려준다 */
async function saveTeacherRowsImpl(rows: { id: number; name: string; department: string; active: boolean; homeroom: number | null; loginId: string; password: string; publicName?: string }[]): Promise<{ saved: number; savedIds: number[]; errors: string[]; left: string[] }> {
  const me = await requireAdmin();
  const out = { saved: 0, savedIds: [] as number[], errors: [] as string[], left: [] as string[] };
  for (const r of rows.slice(0, 300)) {
    if (!Number.isInteger(r.id) || r.id <= 0) continue;
    try {
      const left = await writeTeacher({ id: r.id, name: String(r.name ?? ""), department: String(r.department ?? ""), active: !!r.active, homeroom: Number(r.homeroom) || null, loginId: String(r.loginId ?? ""), password: String(r.password ?? ""), publicName: r.publicName == null ? undefined : String(r.publicName) }, me.id);
      out.saved++;
      out.savedIds.push(r.id);
      if (left) out.left.push(left);
    } catch (e) {
      if (!(e instanceof FormError)) throw e;
      out.errors.push(e.message);
    }
  }
  if (out.saved) revalidatePath("/", "layout");
  return out;
}

/** 선생님의 로그인 계정만 지운다(선생님과 시간표는 그대로). 교체 신청 기록이 있는 계정은 지우지 않는다 */
async function deleteTeacherAccountImpl(f: FormData): Promise<FormResult> {
  return guard(() => deleteTeacherAccountRun(f));
}

async function deleteTeacherAccountRun(f: FormData): Promise<FormResult> {
  const me = await requireAdmin();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, num(f, "userId")));
  if (!u || u.teacherId == null) fail("/admin/teachers", "선생님 계정이 아닙니다.");
  if (u.id === me.id) fail("/admin/teachers", "지금 로그인한 본인 계정은 지울 수 없습니다.");
  const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(schema.changeRequests).where(eq(schema.changeRequests.requestedBy, u.id));
  if (n > 0) fail("/admin/teachers", `${u.name} 선생님 계정에는 교체 신청 기록 ${n}건이 있어 지울 수 없습니다(지우면 기록이 함께 사라집니다). 로그인을 막으려면 재직 체크를 끄세요.`);
  await db.delete(schema.users).where(eq(schema.users.id, u.id));
  clearLoginFails(u.loginId);
  revalidatePath("/", "layout");
  return done(`${u.name} 선생님 로그인 계정을 지웠습니다.`);
}

/** 교과가 비어 있는 선생님에게 가르치는 과목으로 짐작한 교과를 채운다(이미 적힌 교과는 그대로) */
async function fillDepartmentsImpl(): Promise<FormResult> {
  return guard(() => fillDepartmentsRun());
}

async function fillDepartmentsRun(): Promise<FormResult> {
  await requireAdmin();
  const m = await getMaster();
  const sure = guessEmptyDepartments(m.teachers, m.currentLessons, m.names.subject).filter((g) => g.dept);
  if (!sure.length) return done("채울 수 있는 교과가 없습니다.");
  for (const g of sure) await db.update(schema.teachers).set({ department: g.dept }).where(and(eq(schema.teachers.id, g.id), or(sql`${schema.teachers.department} is null`, eq(schema.teachers.department, ""))));
  revalidatePath("/", "layout");
  return done(`선생님 ${sure.length}명의 교과를 채웠습니다.`);
}

/** 로그인 잠금 풀기(비밀번호를 여러 번 틀려 잠긴 계정) */
async function unlockLoginImpl(f: FormData) {
  await requireAdmin();
  const [u] = await db.select({ loginId: schema.users.loginId }).from(schema.users).where(eq(schema.users.id, num(f, "userId")));
  if (u) clearLoginFails(u.loginId);
  // 그 자리에서 '잠김' 표시만 사라지게(다른 화면으로 보내지 않음)
  revalidatePath("/admin/teachers");
}

/**
 * 교사 지우기: 맡은 수업·교체·신청·복무 기록이 하나도 없는 교사만(잘못 추가한 교사 등).
 * 기록이 있으면 지우지 않고 이유를 알려 준다(지우면 시간표·기록이 깨지므로 재직 체크를 끄도록 안내).
 * 로그인 계정은 함께 지운다.
 */
async function deleteTeacherImpl(f: FormData): Promise<FormResult> {
  return guard(() => deleteTeacherRun(f));
}

async function deleteTeacherRun(f: FormData): Promise<FormResult> {
  const me = await requireAdmin();
  const id = num(f, "id");
  const [t] = await db.select().from(schema.teachers).where(eq(schema.teachers.id, id));
  if (!t) fail("/admin/teachers", "이미 지워진 교사입니다.");
  const [u] = await db.select().from(schema.users).where(eq(schema.users.teacherId, id));
  if (u && u.id === me.id) fail("/admin/teachers", "지금 로그인한 본인 계정의 교사는 지울 수 없습니다.");

  const count = async (table: SQLiteTable, where: SQL | undefined) => (await db.select({ n: sql<number>`count(*)` }).from(table).where(where))[0]?.n ?? 0;
  const lessons = await count(schema.lessons, eq(schema.lessons.teacherId, id));
  const overrides = await count(schema.lessonOverrides, eq(schema.lessonOverrides.teacherId, id));
  const requests = await count(schema.changeRequests, u ? or(eq(schema.changeRequests.teacherId, id), eq(schema.changeRequests.requestedBy, u.id)) : eq(schema.changeRequests.teacherId, id));
  const absences = await count(schema.absences, eq(schema.absences.teacherId, id));
  const bundles = u ? await count(schema.changeBundles, eq(schema.changeBundles.createdBy, u.id)) : 0;
  const why = [
    lessons && `맡은 수업 ${lessons}개`,
    overrides && `교체·대강 기록 ${overrides}건`,
    requests && `교체 신청 ${requests}건`,
    absences && `복무 ${absences}건`,
    bundles && `확정한 교체 ${bundles}건`,
  ].filter(Boolean);
  if (why.length) {
    fail(
      "/admin/teachers",
      `${t.name} 선생님은 지울 수 없습니다(${why.join(", ")}).\n재직 체크를 끄면 목록과 대강 후보에서 빠집니다. 맡은 수업이 있으면 기본 시간표에서 먼저 다른 선생님에게 옮기거나 지우세요.`,
    );
  }
  await db.transaction(async (tx) => {
    if (u) await tx.delete(schema.users).where(eq(schema.users.id, u.id));
    await tx.delete(schema.teachers).where(eq(schema.teachers.id, id));
  });
  revalidatePath("/", "layout");
  return done(`${t.name} 선생님을 지웠습니다.`);
}

async function setAdminImpl(f: FormData): Promise<FormResult> {
  return guard(() => setAdminRun(f));
}

async function setAdminRun(f: FormData): Promise<FormResult> {
  const me = await requireAdmin();
  const userId = num(f, "userId");
  if (userId === me.id) fail("/admin/teachers", "본인의 관리자 권한은 해제할 수 없습니다.");
  // 관리자는 선생님과 연결하지 않는다: 선생님 계정을 관리자로 올리지 않고, 관리 전용 계정을 따로 만든다
  if (f.get("role") === "admin") fail("/admin/teachers", "선생님 계정은 관리자로 바꿀 수 없습니다. 아래 '관리자 계정'에서 관리 전용 계정을 만드세요.");
  await db.update(schema.users).set({ role: f.get("role") === "admin" ? "admin" : "teacher" }).where(eq(schema.users.id, userId));
  revalidatePath("/", "layout");
  return done();
}

/** 행사 처리 권한 켜기/끄기(교사 계정). 관리자는 권한과 상관없이 항상 가능 */
async function setEventPermissionImpl(f: FormData) {
  await requireAdmin();
  const userId = num(f, "userId");
  await db.update(schema.users).set({ canManageEvents: f.get("on") === "1" }).where(eq(schema.users.id, userId));
  // 다른 화면으로 보내지 않는다: 그 자리에서 단추만 바뀐다(스크롤·고치던 칸 그대로)
  revalidatePath("/", "layout");
}

/* 학급·과목·특별실 */
async function addBasicImpl(f: FormData): Promise<FormResult> {
  return guard(() => addBasicRun(f));
}

async function addBasicRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const kind = str(f, "kind");
  try {
    if (kind === "class") {
      const [grade, number] = [Math.floor(num(f, "grade")), Math.floor(num(f, "number"))];
      if (!(grade >= 1 && grade <= 9 && number >= 1 && number <= 99)) throw new Error("range");
      await db.insert(schema.classes).values({ grade, number });
    }
    if (kind === "subject") await db.insert(schema.subjects).values({ name: str(f, "name").slice(0, 50), shortName: str(f, "shortName").slice(0, 10) || null, isCreative: looksCreative(str(f, "name")) });
    if (kind === "room") await db.insert(schema.rooms).values({ name: str(f, "name").slice(0, 50) });
  } catch {
    fail("/admin/basics", "추가할 수 없습니다(이미 있는 것인지, 학년·반 숫자가 맞는지 확인하세요).");
  }
  revalidatePath("/", "layout");
  return done();
}

/** 이름 고치기: 수업·기록은 그대로 두고 이름(학급은 학년·반)만 바꾼다 */
async function renameBasicImpl(f: FormData): Promise<FormResult> {
  return guard(() => renameBasicRun(f));
}

async function renameBasicRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const kind = str(f, "kind");
  const id = num(f, "id");
  try {
    if (kind === "class") {
      const [grade, number] = [Math.floor(num(f, "grade")), Math.floor(num(f, "number"))];
      if (!(grade >= 1 && grade <= 9 && number >= 1 && number <= 99)) throw new Error("range");
      await db.update(schema.classes).set({ grade, number }).where(eq(schema.classes.id, id));
    } else {
      const name = str(f, "name").slice(0, 50);
      if (!name) throw new Error("empty");
      if (kind === "subject") await db.update(schema.subjects).set({ name, shortName: str(f, "shortName").slice(0, 10) || null, isCreative: f.get("isCreative") === "1" }).where(eq(schema.subjects.id, id));
      if (kind === "room") await db.update(schema.rooms).set({ name }).where(eq(schema.rooms.id, id));
    }
  } catch {
    fail("/admin/basics", kind === "class" ? "고칠 수 없습니다. 같은 학년·반이 이미 있는지 확인하세요." : "고칠 수 없습니다. 이름을 확인하세요.");
  }
  revalidatePath("/", "layout");
  return done();
}

async function deleteBasicImpl(f: FormData): Promise<FormResult> {
  return guard(() => deleteBasicRun(f));
}

async function deleteBasicRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const kind = str(f, "kind");
  const id = num(f, "id");
  try {
    if (kind === "class") {
      // 수업이 있는 학급을 지우면 '반 없는 수업'이 남으므로 막는다
      const [{ n }] = await db.select({ n: sql<number>`count(*)` }).from(schema.lessonClasses).where(eq(schema.lessonClasses.classId, id));
      if (n > 0) throw new Error("in-use");
      await db.delete(schema.classes).where(eq(schema.classes.id, id));
    }
    if (kind === "subject") await db.delete(schema.subjects).where(eq(schema.subjects.id, id));
    if (kind === "room") {
      await db.update(schema.lessons).set({ roomId: null }).where(eq(schema.lessons.roomId, id));
      await db.delete(schema.rooms).where(eq(schema.rooms.id, id));
    }
  } catch {
    fail("/admin/basics", "시간표에서 쓰고 있어 지울 수 없습니다. 이름만 바꾸려면 '이름 고치기'를 쓰고, 정말 없애려면 기본 시간표에서 그 학급·과목의 수업을 먼저 지우세요(지난 기록이 있는 수업은 남습니다).");
  }
  revalidatePath("/", "layout");
  return done();
}

/* 기본 시간표 */

/**
 * 그 수업에 걸린 from 부터의 확정 교체 수와 진행 중 신청 수, 그리고 기록(지난 것 포함)이 하나라도 있는지.
 * 교체는 원래 날짜와 옮겨 간 날짜를 모두 본다:
 *  - 원래 날짜가 from 앞인데 from 뒤로 옮겨 둔 수업은 고친 뒤에도 원래 수업(원래 선생님)으로 남으므로 걸린 것으로 센다.
 *  - 원래 날짜가 from 뒤인데 오늘 앞으로 당겨 이미 한 수업(done)은 취소하면 지난 기록이 바뀌므로 따로 알려 준다.
 */
async function lessonTies(lessonId: number, from: string, today: string) {
  const O = schema.lessonOverrides;
  const [ovs, reqs] = await Promise.all([
    db.select({ date: O.date, targetDate: O.targetDate, active: O.active }).from(O).where(eq(O.lessonId, lessonId)),
    db.select({ lessonId: schema.changeRequests.lessonId, ops: schema.changeRequests.ops, status: schema.changeRequests.status }).from(schema.changeRequests),
  ]);
  const mine = reqs.filter((r) => r.lessonId === lessonId || r.ops.some((op) => op.lessonId === lessonId));
  const live = ovs.filter((o) => o.active && (o.date >= from || (o.targetDate ?? o.date) >= from));
  return {
    future: live.length,
    movedIn: live.filter((o) => o.date < from).map((o) => ({ date: o.date, at: o.targetDate! })),
    done: live.filter((o) => o.date >= from && (o.targetDate ?? o.date) < today).map((o) => ({ date: o.date, at: o.targetDate! })),
    open: mine.filter((r) => (r.status === "pending" || r.status === "approved") && r.ops.some((op) => op.lessonId === lessonId && (op.date >= from || (op.targetDate ?? op.date) >= from))).length,
    history: ovs.length > 0 || mine.length > 0,
  };
}

/** 걸린 교체·신청이 있을 때의 안내(없으면 null). what: "고치세요"·"지우세요" 등 */
function tieMessage(who: string, from: string, ties: Awaited<ReturnType<typeof lessonTies>>, what: string): string | null {
  if (!ties.future && !ties.open) return null;
  if (ties.done.length) {
    const last = ties.done.map((d) => d.date).sort().at(-1)!;
    const list = ties.done.map((d) => `${formatDateShort(d.date)} 수업을 ${formatDateShort(d.at)}에 당겨서 함`).join(", ");
    return `${who}에 이미 한 교체가 걸려 있습니다(${list}). 이 교체를 취소하면 지난 시간표가 바뀌므로 취소하지 말고, '언제부터'를 ${formatDateShort(addDays(last, 1))} 이후로 잡아 주세요.`;
  }
  const moved = ties.movedIn.length
    ? ` 그 가운데 ${ties.movedIn.map((d) => `${formatDateShort(d.date)} 수업을 ${josa(formatDateShort(d.at), "으로/로")} 옮겨 둔 교체`).join(", ")}는 그대로 두면 ${formatDateShort(from)} 뒤에도 원래대로 남습니다.`
    : "";
  return `${who}에 ${formatDateShort(from)}부터의 교체 ${ties.future}건, 진행 중 신청 ${ties.open}건이 걸려 있습니다.${moved} 신청·기록 메뉴에서 먼저 취소한 뒤 ${what}.`;
}

/**
 * 넘기는 선생님이 from 부터(실제로 하는 날 기준) 다른 선생님 수업에 맡은 대강·자습 감독과,
 * 진행 중 신청에서 그 선생님을 대강·감독으로 고른 것. 수업을 넘겨도 이것은 따라가지 않는다.
 */
async function coverTies(teacherId: number, from: string): Promise<string[]> {
  const O = schema.lessonOverrides;
  const [m, ovs, reqs] = await Promise.all([
    getMaster(),
    db.select({ lessonId: O.lessonId, date: O.date, targetDate: O.targetDate, targetPeriod: O.targetPeriod, status: O.status }).from(O).where(and(eq(O.active, true), eq(O.teacherId, teacherId))),
    db.select({ ops: schema.changeRequests.ops }).from(schema.changeRequests).where(inArray(schema.changeRequests.status, ["pending", "approved"])),
  ]);
  const lessonById = new Map(m.lessons.map((l) => [l.id, l]));
  const label = (x: { lessonId: number; date: string; targetDate?: string | null; targetPeriod?: number | null }, tail: string) => {
    const l = lessonById.get(x.lessonId);
    if (!l || l.teacherId === teacherId) return null;
    const day = x.targetDate ?? x.date;
    if (day < from) return null;
    return { day, text: `${formatDateShort(day)} ${x.targetPeriod ?? l.period}교시 ${m.names.classes(l.classIds)} ${m.names.subject(l.subjectId)}(${m.names.teacher(l.teacherId)}) ${tail}` };
  };
  const found = [
    ...ovs.filter((o) => o.status !== "cancel").map((o) => label(o, o.status === "self_study" ? "자습 감독" : "대강")),
    ...reqs.flatMap((r) => r.ops.filter((op) => op.teacherId === teacherId).map((op) => label(op, `${op.status === "self_study" ? "자습 감독" : "대강"}(진행 중 신청)`))),
  ].filter((x): x is { day: string; text: string } => !!x);
  return [...new Map(found.sort((a, b) => a.day.localeCompare(b.day)).map((x) => [x.text, x.text])).values()];
}

/** '언제부터' 바꿀지: 오늘보다 앞은 안 되고(지난 시간표는 그대로 둔다), 비어 있으면 오늘 */
function effectiveFrom(f: FormData, today: string) {
  const raw = str(f, "from");
  return isDateStr(raw) && raw > today ? raw : today;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type LessonInput = { id: number; weekday: number; period: number; subjectId: number; teacherId: number; roomId: number | null; groupName: string | null; classIds: number[] };

/**
 * 수업 추가·수정을 검사하고, 저장할 일을 돌려준다(문제가 있으면 FormError).
 * '언제부터'(from) 그 날부터 바뀐다. 그 날보다 먼저 시작한 수업은 지우지 않고 전날로 끝낸 뒤 새 수업으로 이어서,
 * 지난 시간표와 교체 기록이 그대로 남는다.
 * @param together 함께 옮기는 수업(세트 전체 옮기기): 서로는 겹침 검사에서 뺀다
 */
async function prepareLesson(input: LessonInput, from: string, today: string, together: number[] = []): Promise<(tx: Tx) => Promise<void>> {
  const stop = (msg: string): never => {
    throw new FormError(msg);
  };
  const { id, weekday, period, subjectId, teacherId, roomId, groupName } = input;
  const classIds = [...new Set(input.classIds.filter(Boolean))].sort((a, b) => a - b);
  if (!subjectId || !teacherId || classIds.length === 0) stop("과목, 교사, 학급을 모두 선택하세요.");
  const [settings] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  const ppd = settings?.periodsPerDay ?? [7, 7, 7, 7, 7];
  if (!(weekday >= 1 && weekday <= 5)) stop("요일을 고르세요.");
  if (!(period >= 1 && period <= (ppd[weekday - 1] ?? 0))) stop("그 요일에는 없는 교시입니다. 관리 › 학교 설정의 요일별 교시 수를 확인하세요.");

  const [old] = id ? await db.select().from(schema.lessons).where(eq(schema.lessons.id, id)) : [];
  if (id && (!old || !lessonOn(old, from))) stop(`${formatDateShort(from)}에는 없는 수업입니다(이미 지워졌거나 끝났습니다). 새로고침해 주세요.`);
  // 고친 수업이 있을 기간: from ~ (원래 수업이 끝나는 날, 없으면 계속)
  const end = old?.validTo ?? null;
  const [who] = await db.select({ name: schema.teachers.name }).from(schema.teachers).where(eq(schema.teachers.id, teacherId));
  const name = who?.name ?? "그";

  // 같은 시간 충돌 검사: 그 기간과 겹치는 수업끼리
  const same = await db.select().from(schema.lessons).where(and(eq(schema.lessons.weekday, weekday), eq(schema.lessons.period, period)));
  const others = same.filter((l) => l.id !== id && !together.includes(l.id) && (l.validTo == null || l.validTo >= from) && (end == null || l.validFrom == null || l.validFrom <= end));
  if (others.some((l) => l.teacherId === teacherId)) stop(`${name} 선생님은 같은 시간에 이미 수업이 있습니다.`);
  if (roomId && others.some((l) => l.roomId === roomId && !(groupName && l.groupName === groupName))) stop("그 특별실은 같은 시간에 이미 사용 중입니다.");
  if (others.length) {
    const lc = await db.select().from(schema.lessonClasses).where(inArray(schema.lessonClasses.lessonId, others.map((l) => l.id)));
    const clash = lc.filter((r) => classIds.includes(r.classId)).map((r) => others.find((l) => l.id === r.lessonId)!);
    if (clash.some((l) => !groupName || l.groupName !== groupName)) stop("그 학급은 같은 시간에 이미 수업이 있습니다(이동수업이면 같은 묶음 이름을 입력하세요).");
  }

  // 요일·교시·과목·선생님·학급이 바뀌는가(특별실·묶음 이름만 바뀌면 오늘부터는 그대로 고친다)
  let split = false;
  if (old) {
    const oldClasses = (await db.select().from(schema.lessonClasses).where(eq(schema.lessonClasses.lessonId, old.id))).map((r) => r.classId).sort((a, b) => a - b);
    const core = old.weekday !== weekday || old.period !== period || old.teacherId !== teacherId || old.subjectId !== subjectId || oldClasses.join() !== classIds.join();
    if (core || from > today) {
      const ties = await lessonTies(old.id, from, today);
      const tied = tieMessage(`${name} 선생님 수업`, from, ties, "고치세요");
      if (tied) stop(tied);
      // from 보다 먼저 시작한 수업(또는 기록이 있는 수업)은 지우지 않고 전날로 끝낸 뒤 그 날부터 새 수업으로 둔다
      const began = old.validFrom ?? settings?.termStart ?? null;
      split = (core && ties.history) || (began != null ? began < from : from > today);
    }
  }
  const startedTerm = (!!settings?.termStart && settings.termStart < from) || from > today;

  return async (tx) => {
    let lessonId = id;
    if (old && split) {
      await tx.update(schema.lessons).set({ validTo: addDays(from, -1) }).where(eq(schema.lessons.id, old.id));
      lessonId = (await tx.insert(schema.lessons).values({ weekday, period, subjectId, teacherId, roomId, groupName, displayClassId: old.displayClassId, validFrom: from, validTo: end }).returning({ id: schema.lessons.id }))[0].id;
    } else if (id) {
      await tx.update(schema.lessons).set({ weekday, period, subjectId, teacherId, roomId, groupName }).where(eq(schema.lessons.id, id));
      await tx.delete(schema.lessonClasses).where(eq(schema.lessonClasses.lessonId, id));
    } else {
      // 학기 중에 새로 넣는 수업은 그 날부터(지난 주 시간표에는 나오지 않게)
      lessonId = (await tx.insert(schema.lessons).values({ weekday, period, subjectId, teacherId, roomId, groupName, validFrom: startedTerm ? from : null }).returning({ id: schema.lessons.id }))[0].id;
    }
    await tx.insert(schema.lessonClasses).values(classIds.map((classId) => ({ lessonId, classId })));
  };
}

const cleanBack = (back: string) => back.replace(/&?(wd|p|edit|error)=[^&]*/g, "");

async function saveLessonImpl(f: FormData): Promise<FormResult> {
  return guard(() => saveLessonRun(f));
}

async function saveLessonRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const back = safeBack(f.get("back"), "/admin/lessons");
  const today = todayKST();
  try {
    // 검사 → 저장 사이에 교체 신청·확정이 끼어들지 않게 차례를 잡는다
    await withChangeLock(async () => {
      const apply = await prepareLesson(
        { id: num(f, "id") || 0, weekday: num(f, "weekday"), period: num(f, "period"), subjectId: num(f, "subjectId"), teacherId: num(f, "teacherId"), roomId: num(f, "roomId") || null, groupName: str(f, "groupName").slice(0, 50) || null, classIds: f.getAll("classIds").map(Number) },
        effectiveFrom(f, today),
        today,
      );
      await db.transaction(apply);
    });
  } catch (e) {
    if (!(e instanceof FormError)) throw e;
    fail(back, e.message);
  }
  revalidatePath("/", "layout");
  // 편집 칸을 닫으려고 주소만 바꾼다(스크롤 그대로)
  return done("저장했습니다.", cleanBack(back));
}

/**
 * 세트수업(같은 시간·같은 묶음 이름의 수업들) 전체를 한꺼번에 다른 요일·교시로 옮기거나 묶음 이름을 바꾼다.
 * 하나라도 안 되면 아무것도 바꾸지 않는다.
 */
async function moveLessonSetImpl(f: FormData): Promise<FormResult> {
  return guard(() => moveLessonSetRun(f));
}

async function moveLessonSetRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const back = safeBack(f.get("back"), "/admin/lessons");
  const today = todayKST();
  const from = effectiveFrom(f, today);
  await withChangeLock(async () => {
    const [seed] = await db.select().from(schema.lessons).where(eq(schema.lessons.id, num(f, "id")));
    if (!seed?.groupName || !lessonOn(seed, from)) fail(back, "세트수업을 찾을 수 없습니다. 새로고침해 주세요.");
    const members = (await db.select().from(schema.lessons).where(and(eq(schema.lessons.weekday, seed.weekday), eq(schema.lessons.period, seed.period), eq(schema.lessons.groupName, seed.groupName)))).filter((l) => lessonOn(l, from));
    const ids = members.map((l) => l.id);
    const lc = await db.select().from(schema.lessonClasses).where(inArray(schema.lessonClasses.lessonId, ids));
    const [weekday, period] = [num(f, "weekday"), num(f, "period")];
    const groupName = str(f, "groupName").slice(0, 50) || seed.groupName;
    try {
      const applies: ((tx: Tx) => Promise<void>)[] = [];
      for (const l of members) {
        applies.push(await prepareLesson({ id: l.id, weekday, period, subjectId: l.subjectId, teacherId: l.teacherId, roomId: l.roomId, groupName, classIds: lc.filter((r) => r.lessonId === l.id).map((r) => r.classId) }, from, today, ids));
      }
      await db.transaction(async (tx) => {
        for (const apply of applies) await apply(tx);
      });
    } catch (e) {
      if (!(e instanceof FormError)) throw e;
      fail(back, `세트수업을 옮기지 못했습니다(아무것도 바뀌지 않았습니다). ${e.message}`);
    }
  });
  revalidatePath("/", "layout");
  // 편집 칸을 닫으려고 주소만 바꾼다(스크롤 그대로)
  return done("저장했습니다.", cleanBack(back));
}

async function deleteLessonImpl(f: FormData): Promise<FormResult> {
  return guard(() => deleteLessonRun(f));
}

async function deleteLessonRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const back = safeBack(f.get("back"), "/admin/lessons");
  const id = num(f, "id");
  const today = todayKST();
  const from = effectiveFrom(f, today);
  await withChangeLock(async () => {
    const [old] = await db.select().from(schema.lessons).where(eq(schema.lessons.id, id));
    if (!old || !lessonOn(old, from)) fail(back, "이미 지워진 수업입니다. 새로고침해 주세요.");
    const ties = await lessonTies(id, from, today);
    const tied = tieMessage("이 수업", from, ties, "지우세요");
    if (tied) fail(`${back}${back.includes("?") ? "&" : "?"}edit=${id}`, tied);
    const [settings] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
    const began = old.validFrom ?? settings?.termStart ?? null;
    // 그 날보다 먼저 시작했거나 기록이 있는 수업은 지우지 않고 전날로 끝낸다(지난 시간표·교체 기록 보존)
    if (ties.history || (began != null ? began < from : from > today)) await db.update(schema.lessons).set({ validTo: addDays(from, -1) }).where(eq(schema.lessons.id, id));
    else await db.delete(schema.lessons).where(eq(schema.lessons.id, id));
  });
  revalidatePath("/", "layout");
  return done("수업을 지웠습니다.", cleanBack(back));
}

/**
 * 수업 넘기기(휴직·기간제 등): 한 선생님의 기본 수업을 '언제부터' 다른 선생님에게 모두 넘긴다.
 * 수업 고치기와 같은 방식이라 그 전 시간표·교체 기록은 원래 선생님 이름으로 남는다. 하나라도 안 되면 아무것도 바꾸지 않는다.
 * 고르면 담임 반도 넘긴다.
 */
async function handOverLessonsImpl(f: FormData): Promise<FormResult> {
  return guard(() => handOverLessonsRun(f));
}

async function handOverLessonsRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const back = "/admin/teachers";
  const [fromId, toId] = [num(f, "fromTeacher"), num(f, "toTeacher")];
  const today = todayKST();
  const from = effectiveFrom(f, today);
  const [a] = fromId ? await db.select().from(schema.teachers).where(eq(schema.teachers.id, fromId)) : [];
  const [b] = toId ? await db.select().from(schema.teachers).where(eq(schema.teachers.id, toId)) : [];
  if (!a || !b) fail(back, "넘길 선생님과 받을 선생님을 고르세요.");
  if (a.id === b.id) fail(back, "같은 선생님에게는 넘길 수 없습니다.");
  if (!b.active) fail(back, `${b.name} 선생님은 재직 해제되어 있습니다. 먼저 재직으로 바꾸세요.`);
  const withHomeroom = f.get("homeroom") === "1";
  // 검사 → 저장 사이에 교체 신청·확정이 끼어들지 않게 차례를 잡는다
  const count = await withChangeLock(async () => {
    const all = await db.select().from(schema.lessons).where(eq(schema.lessons.teacherId, a.id));
    // 그 날 있는 수업과 그 뒤에 시작하는 수업
    const lessons = all.filter((l) => l.validTo == null || l.validTo >= from);
    if (!lessons.length && !(withHomeroom && a.homeroomClassId)) fail(back, `${a.name} 선생님에게 ${formatDateShort(from)}부터 넘길 수업이 없습니다.`);
    const lc = lessons.length ? await db.select().from(schema.lessonClasses).where(inArray(schema.lessonClasses.lessonId, lessons.map((l) => l.id))) : [];
    const errors: string[] = [];
    const applies: ((tx: Tx) => Promise<void>)[] = [];
    const WD = ["월", "화", "수", "목", "금"];
    for (const l of lessons) {
      const start = l.validFrom && l.validFrom > from ? l.validFrom : from;
      try {
        applies.push(await prepareLesson({ id: l.id, weekday: l.weekday, period: l.period, subjectId: l.subjectId, teacherId: b.id, roomId: l.roomId, groupName: l.groupName, classIds: lc.filter((r) => r.lessonId === l.id).map((r) => r.classId) }, start, today));
      } catch (e) {
        if (!(e instanceof FormError)) throw e;
        errors.push(`${WD[l.weekday - 1]} ${l.period}교시: ${e.message}`);
      }
    }
    if (errors.length) fail(back, `수업을 넘기지 못했습니다(아무것도 바뀌지 않았습니다).\n${[...new Set(errors)].slice(0, 8).join("\n")}${errors.length > 8 ? `\n… 외 ${errors.length - 8}건` : ""}`);
    const covers = await coverTies(a.id, from);
    if (covers.length)
      fail(
        back,
        `수업을 넘기지 못했습니다(아무것도 바뀌지 않았습니다).\n${a.name} 선생님이 ${formatDateShort(from)}부터 맡은 다른 선생님 수업의 대강·자습 감독이 ${covers.length}건 있습니다. 수업을 넘겨도 이것은 따라가지 않으니, 교체 화면에서 다른 선생님으로 바꾸거나 신청 메뉴에서 처리한 뒤 다시 넘기세요.\n${covers.slice(0, 8).join("\n")}${covers.length > 8 ? `\n… 외 ${covers.length - 8}건` : ""}`,
      );
    await db.transaction(async (tx) => {
      for (const apply of applies) await apply(tx);
      if (withHomeroom && a.homeroomClassId) {
        await tx.update(schema.teachers).set({ homeroomClassId: a.homeroomClassId }).where(eq(schema.teachers.id, b.id));
        await tx.update(schema.teachers).set({ homeroomClassId: null }).where(eq(schema.teachers.id, a.id));
      }
    });
    return lessons.length;
  });
  revalidatePath("/", "layout");
  const what = [count && `수업 ${count}개`, withHomeroom && a.homeroomClassId && "담임 반"].filter(Boolean).join(", ");
  return done(`${a.name} 선생님의 ${josa(what, "을/를")} ${formatDateShort(from)}부터 ${b.name} 선생님에게 넘겼습니다. 그 전 시간표와 교체 기록은 그대로입니다. 휴직이면 ${a.name} 선생님의 '재직 해제'도 해 주세요. 해제하지 않으면 수업이 없는 선생님으로 보여 대강 후보에 계속 나옵니다.`);
}

/* 계정 한꺼번에 만들기: 로그인 계정이 없는 재직 선생님 모두 */
export type BulkState = { error?: string; made?: { name: string; loginId: string; password: string }[] };

function tempPassword() {
  // 헷갈리는 글자(0·O·1·l·I)는 뺀다
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(randomBytes(8), (b) => chars[b % chars.length]).join("");
}

async function createAccountsImpl(): Promise<BulkState> {
  await requireAdmin();
  const [teachers, users] = await Promise.all([db.select().from(schema.teachers), db.select().from(schema.users)]);
  const has = new Set(users.map((u) => u.teacherId).filter((x) => x != null));
  const taken = new Set(users.map((u) => u.loginId.toLowerCase()));
  const targets = teachers.filter((t) => t.active && !has.has(t.id)).sort((a, b) => (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9) || a.name.localeCompare(b.name, "ko"));
  if (!targets.length) return { error: "계정이 없는 재직 선생님이 없습니다." };
  const made: NonNullable<BulkState["made"]> = [];
  for (const t of targets) {
    // 아이디는 선생님 이름. 같은 이름이 이미 있으면 이름2, 이름3 …
    const base = t.name.trim().slice(0, 45) || "교사";
    let loginId = base;
    for (let n = 2; taken.has(loginId.toLowerCase()); n++) loginId = `${base}${n}`;
    taken.add(loginId.toLowerCase());
    made.push({ name: t.name, loginId, password: tempPassword() });
  }
  const rows = await Promise.all(made.map(async (r, i) => ({ loginId: r.loginId, name: r.name, passwordHash: await hashPassword(r.password), role: "teacher" as const, teacherId: targets[i].id, mustChangePassword: true })));
  await db.insert(schema.users).values(rows);
  revalidatePath("/admin/teachers");
  return { made };
}

/* 관리자 전용 계정(선생님과 연결되지 않은 계정) */
async function saveAdminAccountImpl(f: FormData): Promise<FormResult> {
  return guard(() => saveAdminAccountRun(f));
}

async function saveAdminAccountRun(f: FormData): Promise<FormResult> {
  const me = await requireAdmin();
  const id = num(f, "id");
  const loginId = str(f, "loginId");
  const rawPw = String(f.get("password") ?? "");
  const password = rawPw.trim() ? rawPw : "";
  if (!loginId) fail("/admin/teachers", "아이디를 입력하세요.");
  if (loginId.length > LOGIN_ID_MAX) fail("/admin/teachers", `아이디는 ${LOGIN_ID_MAX}자까지입니다.`);
  const pwRule = password ? passwordRuleError(password, loginId) : null;
  if (pwRule) fail("/admin/teachers", pwRule);
  const [dup] = await db.select().from(schema.users).where(and(sameLoginId(loginId), id ? ne(schema.users.id, id) : undefined));
  if (dup) fail("/admin/teachers", `아이디 ${josa(loginId, "은/는")} 이미 사용 중입니다(대소문자는 가리지 않습니다).`);
  if (password) clearLoginFails(loginId);
  if (id) {
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, id));
    if (!u || u.teacherId != null) fail("/admin/teachers", "관리자 전용 계정이 아닙니다.");
    await db.update(schema.users).set({ loginId, ...(password ? { passwordHash: await hashPassword(password), mustChangePassword: id !== me.id } : {}) }).where(eq(schema.users.id, id));
    if (password && id !== me.id) await endSessions(id);
  } else {
    if (!password) fail("/admin/teachers", "새 계정은 비밀번호가 필요합니다.");
    await db.insert(schema.users).values({ loginId, name: "관리자", passwordHash: await hashPassword(password), role: "admin", teacherId: null, mustChangePassword: true });
  }
  revalidatePath("/admin/teachers");
  return done();
}

async function deleteAdminAccountImpl(f: FormData): Promise<FormResult> {
  return guard(() => deleteAdminAccountRun(f));
}

async function deleteAdminAccountRun(f: FormData): Promise<FormResult> {
  const me = await requireAdmin();
  const id = num(f, "id");
  if (id === me.id) fail("/admin/teachers", "지금 로그인한 본인 계정은 지울 수 없습니다.");
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, id));
  if (!u || u.teacherId != null) fail("/admin/teachers", "관리자 전용 계정이 아닙니다.");
  // 교체 신청 기록이 걸려 있지 않은 계정만(관리자 전용 계정은 신청을 내지 않는다)
  await db.delete(schema.users).where(eq(schema.users.id, id));
  revalidatePath("/admin/teachers");
  return done();
}

/* 복무(출장·연가 등): 관리자가 직접 적거나 지운다. 수업이 없는 시간·종일 복무도 적을 수 있다 */
async function addAbsenceImpl(f: FormData): Promise<FormResult> {
  // 복무는 PC에서만(휴대폰에서는 보기만)
  const refused = await phoneRefusal("복무 적기");
  if (refused) return refused;
  return guard(() => addAbsenceRun(f));
}

async function addAbsenceRun(f: FormData): Promise<FormResult> {
  const me = await requireAdmin();
  const back = "/admin/absences";
  const teacherId = num(f, "teacherId");
  const type = str(f, "type");
  const [from, toRaw] = [str(f, "dateFrom"), str(f, "dateTo")];
  const to = toRaw || from;
  if (!teacherId) fail(back, "선생님을 고르세요.");
  const [who] = await db.select({ id: schema.teachers.id, name: schema.teachers.name, active: schema.teachers.active }).from(schema.teachers).where(eq(schema.teachers.id, teacherId));
  if (!who) fail(back, "없는 선생님입니다. 새로고침해 주세요.");
  // 재직을 해제한 선생님(휴직·전출)에게는 새 복무를 넣지 않는다(이미 있는 복무는 고치거나 지울 수 있다)
  if (!who!.active) fail(back, `${who!.name} 선생님은 재직을 해제한 선생님이라 복무를 넣을 수 없습니다.`);
  if (!ABSENCE_TYPES.includes(type as AbsenceType)) fail(back, "복무 종류를 고르세요.");
  if (!isDateStr(from) || !isDateStr(to) || from > to) fail(back, "날짜를 확인하세요(시작이 끝보다 늦을 수 없습니다).");
  const days = dateRange(from, to).filter(isSchoolDay);
  if (!days.length) fail(back, "그 기간에는 수업하는 날(월~금)이 없습니다.");
  if (days.length > 60) fail(back, "한 번에 60일까지만 넣을 수 있습니다.");
  const [settings] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  const maxP = Math.max(1, ...(settings?.periodsPerDay ?? [7]));
  const allDay = f.get("allDay") === "1";
  const periodFrom = allDay ? 1 : Math.floor(num(f, "periodFrom"));
  const periodTo = allDay ? maxP : Math.floor(num(f, "periodTo"));
  if (!(periodFrom >= 1 && periodTo >= periodFrom && periodTo <= 12)) fail(back, "교시를 확인하세요(시작 교시가 끝 교시보다 늦을 수 없습니다).");
  // 같은 선생님의 같은 날 겹치는 복무가 이미 있으면 넣지 않는다
  const existing = await db.select().from(schema.absences).where(and(eq(schema.absences.teacherId, teacherId), inArray(schema.absences.date, days)));
  const clash = existing.find((a) => a.periodFrom <= periodTo && a.periodTo >= periodFrom);
  if (clash) fail(back, `${formatDateShort(clash.date)} ${clash.periodFrom}~${clash.periodTo}교시에 이미 ${clash.type} 기록이 있습니다. 먼저 지우고 다시 넣으세요.`);
  const batchId = randomUUID();
  await db.insert(schema.absences).values(days.map((date) => ({ batchId, teacherId, date, periodFrom, periodTo, type: type as AbsenceType, reason: str(f, "reason").slice(0, 200) || null, createdBy: me.id })));
  revalidatePath("/", "layout");
  // 그 시간에 그 선생님이 맡은 수업·대강·감독을 알려 준다(시간표에는 결원으로 표시된다)
  const { loadDays } = await import("@/lib/server/views");
  const { occs, m } = await loadDays(days);
  const mine = occs.filter((o) => o.teacherId === teacherId && o.status !== "cancel" && !o.eventOff && days.includes(o.date) && o.period >= periodFrom && o.period <= periodTo);
  const cover = mine.filter((o) => o.origTeacherId !== teacherId);
  const own = mine.length - cover.length;
  const note = [
    own ? `그 시간에 이 선생님 수업 ${own}시간이 있어 시간표에 분홍 칸으로 표시됩니다. 아래 목록에서 [수업 편집]을 누르거나 교체 화면에서 대강·자습이나 교체를 넣어 주세요.` : null,
    cover.length ? `다른 선생님 수업의 대강·자습 ${cover.length}건도 맡고 있습니다(${cover.slice(0, 5).map((o) => `${formatDateShort(o.date)} ${o.period}교시 ${m.names.classes(o.classIds)}`).join(", ")}${cover.length > 5 ? " …" : ""}). 다른 선생님으로 바꿔 주세요.` : null,
  ].filter(Boolean).join("\n");
  // 적은 복무와 확인할 점은 화면 위 상자로 보여 준다(주소만 바꾸고 스크롤은 그대로)
  return done(`복무 ${days.length}일을 적었습니다.`, flashUrl(`${back}?saved=${days.length}&batch=${batchId}`, { note }));
}

async function deleteAbsenceImpl(f: FormData): Promise<FormResult> {
  // 복무는 PC에서만(휴대폰에서는 보기만)
  const refused = await phoneRefusal("복무 지우기");
  if (refused) return refused;
  return guard(() => deleteAbsenceRun(f));
}

async function deleteAbsenceRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  await db.delete(schema.absences).where(eq(schema.absences.id, num(f, "id")));
  revalidatePath("/", "layout");
  return done("지웠습니다.");
}

/**
 * 복무 고치기: 종류·사유·교시, 그리고 하루짜리면 날짜.
 * 여러 날을 한 번에 적은 복무는 '같이 적은 날 모두'를 고르면 종류·사유·교시를 모두에 똑같이 고친다(날짜는 그대로).
 * 교체(신청·확정)로 생긴 기록은 그 교체 시간에 맞춰 적힌 것이라 종류·사유만 고친다.
 */
async function updateAbsenceImpl(f: FormData): Promise<FormResult> {
  // 복무는 PC에서만(휴대폰에서는 보기만)
  const refused = await phoneRefusal("복무 고치기");
  if (refused) return refused;
  return guard(() => updateAbsenceRun(f));
}

async function updateAbsenceRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const back = "/admin/absences";
  const [a] = await db.select().from(schema.absences).where(eq(schema.absences.id, num(f, "id")));
  if (!a) fail(back, "그 복무 기록이 없습니다. 이미 지워졌을 수 있습니다.");
  const type = str(f, "type");
  if (!ABSENCE_TYPES.includes(type as AbsenceType)) fail(back, "복무 종류를 고르세요.");
  const reason = str(f, "reason").slice(0, 200) || null;
  const fromChange = (
    await Promise.all([
      db.select({ id: schema.changeRequests.id }).from(schema.changeRequests).where(eq(schema.changeRequests.absenceBatchId, a.batchId)).limit(1),
      db.select({ id: schema.changeBundles.id }).from(schema.changeBundles).where(eq(schema.changeBundles.absenceBatchId, a.batchId)).limit(1),
    ])
  ).some((r) => r.length > 0);
  const all = f.get("all") === "1";
  const targets = all ? await db.select().from(schema.absences).where(and(eq(schema.absences.batchId, a.batchId), eq(schema.absences.teacherId, a.teacherId))) : [a];
  const ids = targets.map((t) => t.id);
  if (fromChange) {
    await db.update(schema.absences).set({ type: type as AbsenceType, reason }).where(inArray(schema.absences.id, ids));
  } else {
    const [settings] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
    const maxP = Math.max(1, ...(settings?.periodsPerDay ?? [7]));
    const allDay = f.get("allDay") === "1";
    const periodFrom = allDay ? 1 : Math.floor(num(f, "periodFrom"));
    const periodTo = allDay ? maxP : Math.floor(num(f, "periodTo"));
    if (!(periodFrom >= 1 && periodTo >= periodFrom && periodTo <= 12)) fail(back, "교시를 확인하세요(시작 교시가 끝 교시보다 늦을 수 없습니다).");
    // 날짜는 하루만 고칠 때만 바꾼다
    const date = !all && f.has("date") ? str(f, "date") : null;
    if (date != null && (!isDateStr(date) || !isSchoolDay(date))) fail(back, "날짜를 확인하세요(수업하는 날, 월~금).");
    const days = targets.map((t) => (date && t.id === a.id ? date : t.date));
    // 같은 선생님의 같은 날 겹치는 다른 복무가 있으면 고치지 않는다
    const others = (await db.select().from(schema.absences).where(and(eq(schema.absences.teacherId, a.teacherId), inArray(schema.absences.date, days)))).filter((x) => !ids.includes(x.id));
    const clash = others.find((x) => x.periodFrom <= periodTo && x.periodTo >= periodFrom);
    if (clash) fail(back, `${formatDateShort(clash.date)} ${clash.periodFrom}~${clash.periodTo}교시에 이미 ${clash.type} 기록이 있습니다. 그 기록을 먼저 고치거나 지우세요.`);
    await db.update(schema.absences).set({ type: type as AbsenceType, reason, periodFrom, periodTo }).where(inArray(schema.absences.id, ids));
    if (date) await db.update(schema.absences).set({ date }).where(eq(schema.absences.id, a.id));
  }
  revalidatePath("/", "layout");
  return done(`복무 ${ids.length}건을 고쳤습니다.`, back);
}

/* 교체 불가 시간(겸임 등) */

/** 한 선생님의 교체 불가 시간 저장(비우면 지움). 막지는 않고 바꾸면 경고만 나온다 */
async function saveTeacherBlocksImpl(f: FormData): Promise<FormResult> {
  return guard(() => saveTeacherBlocksRun(f));
}

/** '이 날만' 교체 불가 하나 풀기(교체 화면 오른쪽 클릭으로 정한 것) */
async function deleteDayBlockImpl(f: FormData): Promise<FormResult> {
  return guard(async () => {
    await requireAdmin();
    const id = num(f, "id");
    if (!id) fail("/admin/blocks", "지울 것을 찾을 수 없습니다.");
    await db.delete(schema.teacherDayBlocks).where(eq(schema.teacherDayBlocks.id, id));
    revalidatePath("/", "layout");
    return done("이 날만 교체 불가를 풀었습니다.", "/admin/blocks");
  });
}

async function saveTeacherBlocksRun(f: FormData): Promise<FormResult> {
  await requireAdmin();
  const back = "/admin/blocks";
  const teacherId = num(f, "teacherId");
  const [t] = teacherId ? await db.select().from(schema.teachers).where(eq(schema.teachers.id, teacherId)) : [];
  if (!t) fail(back, "선생님을 고르세요.");
  const [s] = await db.select({ periodsPerDay: schema.settings.periodsPerDay }).from(schema.settings).where(eq(schema.settings.id, 1));
  const parsed = parseBlockText(f.get("clear") === "1" ? "" : str(f, "slots"), s?.periodsPerDay);
  if (parsed.error) fail(back, `${t.name}: ${parsed.error}`);
  if (f.get("add") === "1" && !parsed.slots.length) fail(back, "교체 불가 시간을 적어 주세요. 예: 화5-7, 목5-7");
  await replaceTeacherBlocks(t.id, parsed.slots, str(f, "label") || null);
  // 그 시간에 기본 수업이 있으면 알려 준다(막지는 않음)
  const today = todayKST();
  const lessons = (await db.select({ teacherId: schema.lessons.teacherId, weekday: schema.lessons.weekday, period: schema.lessons.period, validFrom: schema.lessons.validFrom, validTo: schema.lessons.validTo }).from(schema.lessons).where(eq(schema.lessons.teacherId, t.id))).filter(
    (l) => (!l.validFrom || l.validFrom <= today) && (!l.validTo || l.validTo >= today),
  );
  const clash = blockLessonClash(parsed.slots, lessons, t.id, t.name);
  revalidatePath("/", "layout");
  const msg = parsed.slots.length ? `${t.name} 선생님 교체 불가 시간을 저장했습니다.` : `${t.name} 선생님 교체 불가 시간을 지웠습니다.`;
  // 기본 수업과 겹치면 화면 위 확인 상자로(주소만 바꾸고 스크롤은 그대로)
  return done(msg, clash ? flashUrl(back, { note: clash }) : `${back}`);
}

function rowsFailed(error: string) {
  return { saved: 0, savedIds: [] as number[], errors: [error], left: [] as string[] };
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const saveSettings = guardDb(saveSettingsImpl);
export const saveTeacher = guardDb(saveTeacherImpl);
export const saveTeacherRows = guardDb(saveTeacherRowsImpl, rowsFailed);
export const deleteTeacherAccount = guardDb(deleteTeacherAccountImpl);
export const fillDepartments = guardDb(fillDepartmentsImpl);
export const unlockLogin = guardDb(unlockLoginImpl);
export const deleteTeacher = guardDb(deleteTeacherImpl);
export const setAdmin = guardDb(setAdminImpl);
export const setEventPermission = guardDb(setEventPermissionImpl);
export const addBasic = guardDb(addBasicImpl);
export const renameBasic = guardDb(renameBasicImpl);
export const deleteBasic = guardDb(deleteBasicImpl);
export const saveLesson = guardDb(saveLessonImpl);
export const moveLessonSet = guardDb(moveLessonSetImpl);
export const deleteLesson = guardDb(deleteLessonImpl);
export const handOverLessons = guardDb(handOverLessonsImpl);
export const createAccounts = guardDb(createAccountsImpl);
export const saveAdminAccount = guardDb(saveAdminAccountImpl);
export const deleteAdminAccount = guardDb(deleteAdminAccountImpl);
export const addAbsence = guardDb(addAbsenceImpl);
export const deleteAbsence = guardDb(deleteAbsenceImpl);
export const updateAbsence = guardDb(updateAbsenceImpl);
export const saveTeacherBlocks = guardDb(saveTeacherBlocksImpl);
export const deleteDayBlock = guardDb(deleteDayBlockImpl);
