import "server-only";
import { looksCreative } from "@/lib/timetable/creative";
import { and, eq, gt, gte, inArray, isNotNull, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { appendNote } from "@/db/sql";
import { addDays, todayKST, weekdayOf } from "@/lib/timetable/dates";
import type { TeacherSheetParse } from "@/lib/import/teacherSheet";
import { notifyUsers, usersOfTeachers } from "./notify";
import { replaceTeacherBlocks } from "./teacherBlocks";
import { buildOccurrences, indexBySlot, slotConflicts } from "@/lib/timetable/effective";
import type { BaseLesson, Names, Override } from "@/lib/timetable/types";
import { BARE_SET_SUBJECT, buildImportPlan, type ExistingData, type ImportPlan, type Ref } from "@/lib/import/plan";

export async function loadExisting(): Promise<ExistingData> {
  const [teachers, subjects, classes, lessonRows, lcRows, settingsRows, rooms] = await Promise.all([
    db.select().from(schema.teachers),
    db.select().from(schema.subjects),
    db.select().from(schema.classes),
    db.select().from(schema.lessons),
    db.select().from(schema.lessonClasses),
    db.select().from(schema.settings).where(eq(schema.settings.id, 1)),
    db.select().from(schema.rooms),
  ]);
  const classIds = new Map<number, number[]>();
  for (const r of lcRows) classIds.set(r.lessonId, [...(classIds.get(r.lessonId) ?? []), r.classId]);
  return {
    teachers,
    subjects,
    classes,
    // 지금 판의 수업만 견준다(끝난 수업은 지난 시간표·기록용)
    lessons: lessonRows.filter((l) => l.validTo == null).map((l) => ({ ...l, classIds: classIds.get(l.id) ?? [] })),
    periodsPerDay: settingsRows[0]?.periodsPerDay ?? [7, 7, 7, 7, 7],
    rooms,
  };
}

/**
 * 없어질 수업에 걸린 앞으로의(from 부터) 교체와 진행 중 신청. 교체는 짝까지 함께 없어지므로 묶음 단위로 센다.
 * swaps: 없어질 교체 요약(미리보기에 보여 줌). 새 시간표와 겹쳐 함께 없어지는 교체는 반영할 때 정해진다.
 */
export async function countLosses(deleteIds: number[], from?: string | null, periodsPerDay?: number[]): Promise<{ overrides: number; requests: number; swaps: string[] }> {
  const today = from ?? todayKST();
  // 교시 수가 줄어 없어지는 교시로 옮겨 둔 교체(AE14)
  const cut = periodsPerDay ? await lostPeriodBundles(db, periodsPerDay, addDays(today, -1)) : [];
  if (deleteIds.length === 0 && !cut.length) return { overrides: 0, requests: 0, swaps: [] };
  const O = schema.lessonOverrides;
  const [o, r] = deleteIds.length
    ? await Promise.all([
        db.select({ bundleId: O.bundleId }).from(O).where(and(inArray(O.lessonId, deleteIds), eq(O.active, true), gte(O.date, today))),
        db.select({ id: schema.changeRequests.id }).from(schema.changeRequests).where(and(inArray(schema.changeRequests.lessonId, deleteIds), inArray(schema.changeRequests.status, ["pending", "approved"]))),
      ])
    : [[], []];
  const bundleIds = [...new Set([...o.map((x) => x.bundleId), ...cut])];
  const swaps = bundleIds.length ? (await db.select({ summary: schema.changeBundles.summary }).from(schema.changeBundles).where(inArray(schema.changeBundles.id, bundleIds))).map((b) => b.summary) : [];
  return { overrides: bundleIds.length, requests: r.length, swaps };
}

export async function planImport(parse: Pick<TeacherSheetParse, "lessons" | "classes" | "periodsPerDay" | "teachers">): Promise<ImportPlan> {
  const plan = buildImportPlan(parse.lessons, parse.classes, await loadExisting(), parse.periodsPerDay);
  // 엑셀에 이름이 같은 선생님이 두 줄 있으면 한 사람으로 합쳐진다
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const t of parse.teachers) (seen.has(t.name) ? dup : seen).add(t.name);
  if (dup.size) plan.warnings.push(`엑셀에 이름이 같은 선생님이 있습니다(${[...dup].join(", ")}). 한 사람으로 합쳐지니, 다른 분이면 엑셀에서 이름 뒤에 구분 글자를 붙여 주세요(예: 김민준A).`);
  const names = parse.teachers.map((t) => t.name);
  plan.newTeachers = [...new Set([...plan.newTeachers, ...names.filter((n) => plan.teacherRef(n).startsWith("+"))])].sort();
  return plan;
}

/** 새 과목: 이름은 관리자가 적은 정식 이름(없으면 엑셀 표기), 짧은 이름은 엑셀 표기 → 다음 가져오기에서 자동으로 맞춰진다. */
function subjectValues(label: string, fullNames: Record<string, string>) {
  const name = (fullNames[label]?.trim() || label || BARE_SET_SUBJECT).slice(0, 50);
  return { name, shortName: label.length <= 10 ? label : null, isCreative: looksCreative(name) || looksCreative(label) };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type News = { teacherIds: number[]; userIds: number[]; title: string; body: string };

/**
 * 교체 묶음들을 새 시간표 시작일(endAt 다음 날)부터 없앤다: 그 뒤 날짜의 교체를 짝까지 모두 끄고,
 * 묶음에 남은 교체가 없으면 묶음을 취소하고 이 교체로 반영됐던 신청도 취소·그때 적은 복무를 지운다(교체 취소와 같은 뒷정리).
 * 관련 선생님·신청자에게 보낼 소식을 news 에 넣고, 없앤 교체 요약을 돌려준다.
 */
async function dropBundlesFrom(tx: Tx, bundleIds: number[], endAt: string, news: News[]): Promise<string[]> {
  const O = schema.lessonOverrides;
  const R = schema.changeRequests;
  const summaries: string[] = [];
  for (const bundleId of new Set(bundleIds)) {
    const active = await tx.select().from(O).where(and(eq(O.bundleId, bundleId), eq(O.active, true)));
    const off = active.filter((o) => o.date > endAt || (o.targetDate != null && o.targetDate > endAt));
    if (!off.length) continue;
    await tx.update(O).set({ active: false }).where(inArray(O.id, off.map((o) => o.id)));
    const [bundle] = await tx.select({ summary: schema.changeBundles.summary }).from(schema.changeBundles).where(eq(schema.changeBundles.id, bundleId));
    const left = active.length - off.length;
    let requesters: number[] = [];
    if (!left) {
      await tx.update(schema.changeBundles).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(schema.changeBundles.id, bundleId));
      const done = await tx
        .update(R)
        .set({ status: "cancelled", decidedAt: new Date(), adminComment: appendNote(R.adminComment, "기본 시간표가 바뀌어 이 교체는 없어졌습니다.") })
        .where(and(eq(R.bundleId, bundleId), eq(R.status, "applied")))
        .returning({ requestedBy: R.requestedBy, absenceBatchId: R.absenceBatchId });
      for (const r of done) if (r.absenceBatchId) await tx.delete(schema.absences).where(eq(schema.absences.batchId, r.absenceBatchId));
      requesters = done.map((r) => r.requestedBy);
    }
    const lessonIds = [...new Set(off.map((o) => o.lessonId))];
    const lessonTeacher = new Map((await tx.select({ id: schema.lessons.id, teacherId: schema.lessons.teacherId }).from(schema.lessons).where(inArray(schema.lessons.id, lessonIds))).map((l) => [l.id, l.teacherId]));
    const summary = bundle?.summary ?? "";
    summaries.push(summary);
    news.push({
      teacherIds: off.flatMap((o) => [lessonTeacher.get(o.lessonId), o.teacherId]).filter((x): x is number => x != null),
      userIds: requesters,
      title: "기본 시간표가 바뀌어 교체가 없어졌습니다",
      body: `${endAt} 다음 날부터 기본 시간표가 바뀌어 아래 교체${left ? " 일부" : ""}는 적용되지 않습니다. 시간표를 확인하세요: ${summary}`,
    });
  }
  return summaries;
}

/** 겹침 검사용 이름(번호만): 가져오기 전후를 같은 글로 견준다 */
const ID_NAMES: Names = { teacher: (id) => `#${id}`, subject: (id) => `#${id}`, classes: (ids) => ids.join(",") };

/**
 * 새 요일별 교시 수로는 없어지는 교시(예: 7교시 → 6교시의 7교시)로 옮겨 둔 교체의 묶음 id(시작일 = endAt 다음 날부터).
 * 그대로 두면 설정에 없는 교시에 수업이 남아 화면에 나오지 않는다(10차 점검 AE14)
 */
async function lostPeriodBundles(q: Tx | typeof db, periodsPerDay: number[], endAt: string): Promise<number[]> {
  const O = schema.lessonOverrides;
  const rows = await q
    .select({ bundleId: O.bundleId, date: O.date, targetDate: O.targetDate, targetPeriod: O.targetPeriod })
    .from(O)
    .where(and(eq(O.active, true), isNotNull(O.targetPeriod)));
  const out = new Set<number>();
  for (const r of rows) {
    const date = r.targetDate ?? r.date;
    const wd = weekdayOf(date);
    if (date > endAt && wd >= 1 && wd <= 5 && r.targetPeriod! > (periodsPerDay[wd - 1] ?? 0)) out.add(r.bundleId);
  }
  return [...out];
}

/**
 * 시작일(endAt 다음 날) 뒤 교체가 걸린 날짜를 지금 DB 의 기본 시간표로 겹침 검사한다.
 * 칸(날짜·교시)마다 겹침 글과, 그 칸에 교체로 들어와 있는 묶음들을 돌려준다.
 */
async function slotProblems(tx: Tx, endAt: string): Promise<Map<string, { errors: string[]; bundleIds: number[] }>> {
  const O = schema.lessonOverrides;
  const rows = await tx.select().from(O).where(and(eq(O.active, true), or(gt(O.date, endAt), gt(O.targetDate, endAt))));
  const out = new Map<string, { errors: string[]; bundleIds: number[] }>();
  if (!rows.length) return out;
  const dates = [...new Set(rows.flatMap((r) => [r.date, r.targetDate]).filter((d): d is string => d != null && d > endAt))].sort();
  const overrides: Override[] = rows.map((r) => ({ id: r.id, bundleId: r.bundleId, lessonId: r.lessonId, date: r.date, targetDate: r.targetDate, targetPeriod: r.targetPeriod, teacherId: r.teacherId, status: r.status, subjectId: r.subjectId, roomId: r.roomId, removed: r.removed }));
  const lcRows = await tx.select().from(schema.lessonClasses);
  const classIds = new Map<number, number[]>();
  for (const r of lcRows) classIds.set(r.lessonId, [...(classIds.get(r.lessonId) ?? []), r.classId]);
  const lessons: BaseLesson[] = (await tx.select().from(schema.lessons)).map((l) => ({ ...l, classIds: (classIds.get(l.id) ?? []).sort((a, b) => a - b) }));
  for (const [slot, occs] of indexBySlot(buildOccurrences(lessons, overrides, dates))) {
    const errors = slotConflicts(occs, ID_NAMES);
    if (errors.length) out.set(slot, { errors, bundleIds: [...new Set(occs.map((o) => o.bundleId).filter((x): x is number => x != null))] });
  }
  return out;
}

/**
 * 계획을 한 번에(트랜잭션) 반영한다. 교사 순서·담임·비고, 요일별 교시 수도 파일대로 바꾼다.
 * @param from 새 시간표를 적용하기 시작하는 날. 없어지는 수업은 지우지 않고 그 전날로 끝내 지난 시간표와 교체 기록을 남긴다.
 *             null 이면 처음부터 통째로 바꾼다(학기 시작 전 준비): 기록이 없는 수업은 지우고, 기록이 있는 수업만 어제로 끝낸다.
 */
/**
 * @param shorts 과목 정식 이름 → 짧은 이름(앱 양식 [과목] 시트). 그 이름의 과목(있던 것·새로 만든 것)의 짧은 이름을 바꾼다
 */
export async function applyImport(parse: Pick<TeacherSheetParse, "teachers">, plan: ImportPlan, fullNames: Record<string, string>, from: string | null = null, shorts: Record<string, string> = {}): Promise<{ droppedSwaps: string[] }> {
  if (plan.errors.length) throw new Error(plan.errors[0]);
  const endAt = addDays(from ?? todayKST(), -1);
  /** 반영이 끝난 뒤 보낼 소식(없어진 교체·무효가 된 신청) */
  const news: News[] = [];
  const droppedSwaps: string[] = [];
  await db.transaction(async (tx) => {
    // 가져오기 전 겹침(관리자가 경고를 무시하고 저장한 것 등): 가져온 뒤 새로 생긴 겹침만 교체를 없애 푼다
    const before = await slotProblems(tx, endAt);
    const created = { teacher: new Map<string, number>(), subject: new Map<string, number>(), class: new Map<string, number>(), room: new Map<string, number>() };
    if (plan.newTeachers.length) {
      const rows = await tx.insert(schema.teachers).values(plan.newTeachers.map((name) => ({ name }))).returning();
      for (const r of rows) created.teacher.set(r.name, r.id);
    }
    for (const label of plan.newSubjects) {
      const [r] = await tx.insert(schema.subjects).values(subjectValues(label, fullNames)).returning();
      created.subject.set(label, r.id);
    }
    for (const [name, short] of Object.entries(shorts)) {
      const v = short.trim().slice(0, 10);
      if (v) await tx.update(schema.subjects).set({ shortName: v }).where(eq(schema.subjects.name, name.trim()));
    }
    if (plan.newClasses.length) {
      const rows = await tx.insert(schema.classes).values(plan.newClasses).returning();
      for (const r of rows) created.class.set(`${r.grade}-${r.number}`, r.id);
    }
    if (plan.newRooms.length) {
      const rows = await tx.insert(schema.rooms).values(plan.newRooms.map((name) => ({ name }))).returning();
      for (const r of rows) created.room.set(r.name, r.id);
    }
    const roomIdOf = (l: { roomId: number | null; newRoom?: string | null }) => (l.newRoom ? (created.room.get(l.newRoom) ?? null) : l.roomId);
    const resolve = (ref: Ref, map: Map<string, number>) => {
      const id = ref.startsWith("#") ? Number(ref.slice(1)) : map.get(ref.slice(1));
      if (!id) throw new Error(`알 수 없는 항목: ${ref}`);
      return id;
    };
    const teacherId = (name: string) => resolve(plan.teacherRef(name), created.teacher);
    const classId = (key: string) => resolve(plan.classRef(key), created.class);

    // 날짜를 정해 바꿔 둔 옛 판(끝나는 날이 새 시작일보다 뒤인 수업)도 새 시작일 전날로 끝낸다.
    // 그러지 않으면 그 사이 날짜에 옛 수업과 새 수업이 함께 나온다. 파일에 있는 반의 수업만.
    const scopeIds = new Set(plan.scopeClassIds);
    const lcAll = await tx.select().from(schema.lessonClasses);
    const classesOf = (id: number) => lcAll.filter((r) => r.lessonId === id).map((r) => r.classId);
    const stale = (await tx.select({ id: schema.lessons.id, validTo: schema.lessons.validTo }).from(schema.lessons))
      .filter((l) => l.validTo != null && l.validTo > endAt && classesOf(l.id).length > 0 && classesOf(l.id).every((c) => scopeIds.has(c)))
      .map((l) => l.id);
    const goneIds = [...new Set([...plan.deleteIds, ...stale])];
    if (goneIds.length) {
      const rows = await tx.select({ id: schema.lessons.id, validFrom: schema.lessons.validFrom }).from(schema.lessons).where(inArray(schema.lessons.id, goneIds));
      const ovs = await tx.select({ id: schema.lessonOverrides.id, lessonId: schema.lessonOverrides.lessonId, date: schema.lessonOverrides.date, active: schema.lessonOverrides.active, bundleId: schema.lessonOverrides.bundleId, teacherId: schema.lessonOverrides.teacherId }).from(schema.lessonOverrides).where(inArray(schema.lessonOverrides.lessonId, goneIds));
      const reqs = await tx.select({ id: schema.changeRequests.id, lessonId: schema.changeRequests.lessonId, ops: schema.changeRequests.ops, status: schema.changeRequests.status }).from(schema.changeRequests);
      const gone = new Set(goneIds);
      const tied = reqs.filter((r) => gone.has(r.lessonId) || r.ops.some((op) => gone.has(op.lessonId)));
      const withHistory = new Set([...ovs.map((o) => o.lessonId), ...tied.flatMap((r) => [r.lessonId, ...r.ops.map((op) => op.lessonId)])]);
      const drop: number[] = [];
      const end: number[] = [];
      for (const l of rows) {
        const neverValid = l.validFrom != null && l.validFrom > endAt;
        if (neverValid || (from == null && !withHistory.has(l.id))) drop.push(l.id);
        else end.push(l.id);
      }
      // 지우거나 끝내는 수업의 끝난 뒤 날짜 교체는 짝까지 함께 없앤다(한쪽만 남으면 같은 반·선생님이 한 시간에 두 수업). 진행 중 신청은 무효로.
      // 지우는 수업은 행이 지워지면 교체·신청도 함께 지워지므로, 지우기 전에 정리하고 소식을 보낸다(AE2)
      const ended = new Set([...drop, ...end]);
      {
        const hit = ovs.filter((o) => o.active && ended.has(o.lessonId) && o.date > endAt).map((o) => o.bundleId);
        droppedSwaps.push(...(await dropBundlesFrom(tx, hit, endAt, news)));
        const openIds = tied.filter((r) => (r.status === "pending" || r.status === "approved") && (ended.has(r.lessonId) || r.ops.some((op) => ended.has(op.lessonId)))).map((r) => r.id);
        if (openIds.length) {
          const expired = await tx
            .update(schema.changeRequests)
            .set({ status: "expired", decidedAt: new Date(), adminComment: "기본 시간표가 바뀌어 신청이 무효가 되었습니다." })
            .where(and(inArray(schema.changeRequests.id, openIds), inArray(schema.changeRequests.status, ["pending", "approved"])))
            .returning({ requestedBy: schema.changeRequests.requestedBy, summary: schema.changeRequests.summary });
          for (const r of expired) news.push({ teacherIds: [], userIds: [r.requestedBy], title: "교체 신청 무효", body: `기본 시간표가 바뀌어 신청이 무효가 되었습니다: ${r.summary}` });
        }
      }
      if (drop.length) await tx.delete(schema.lessons).where(inArray(schema.lessons.id, drop));
      if (end.length) await tx.update(schema.lessons).set({ validTo: endAt }).where(inArray(schema.lessons.id, end));
    }

    const updates = new Set(plan.updateIds);
    for (const l of plan.lessons) {
      if (l.id != null && !updates.has(l.id)) continue;
      const cls = [...new Set(l.classes.map((c) => resolve(c, created.class)))];
      const displayClassId = l.displayClass ? resolve(l.displayClass, created.class) : null;
      let lessonId = l.id;
      if (lessonId != null) {
        await tx.update(schema.lessons).set({ groupName: l.groupName, displayClassId, roomId: roomIdOf(l) }).where(eq(schema.lessons.id, lessonId));
        await tx.delete(schema.lessonClasses).where(eq(schema.lessonClasses.lessonId, lessonId));
      } else {
        const [row] = await tx
          .insert(schema.lessons)
          .values({ weekday: l.weekday, period: l.period, subjectId: resolve(l.subject, created.subject), teacherId: resolve(l.teacher, created.teacher), roomId: roomIdOf(l), groupName: l.groupName, displayClassId, validFrom: from })
          .returning({ id: schema.lessons.id });
        lessonId = row.id;
      }
      await tx.insert(schema.lessonClasses).values(cls.map((c) => ({ lessonId: lessonId!, classId: c })));
    }

    // 그대로 두는 수업이 새 시작일보다 늦게 시작하게 돼 있으면(날짜를 정해 바꿔 둔 판) 새 시작일부터로 당긴다
    // 파일에 있는 반의 수업만(다른 반에 날짜를 정해 둔 변경은 건드리지 않는다)
    const keptIds = plan.lessons
      .filter((l) => l.classes.length > 0 && l.classes.every((c) => c.startsWith("#") && scopeIds.has(Number(c.slice(1)))))
      .map((l) => l.id)
      .filter((id): id is number => id != null);
    const startAt = addDays(endAt, 1);
    if (keptIds.length) await tx.update(schema.lessons).set({ validFrom: startAt }).where(and(inArray(schema.lessons.id, keptIds), gt(schema.lessons.validFrom, startAt)));

    // 교시 수가 줄어 없어지는 교시로 옮겨 둔 교체는 짝까지 없앤다(AE14)
    droppedSwaps.push(...(await dropBundlesFrom(tx, await lostPeriodBundles(tx, plan.periodsPerDay, endAt), endAt, news)));

    // 마지막 안전망: 새 기본 시간표와 남은 교체가 새로 겹치면 그 교체를 없앤다(가져오기는 막지 않는다).
    // 하나를 없애면 그 교체가 다시 바꿔 둔 자리가 풀려 또 겹칠 수 있어 몇 번 되풀이한다
    for (let round = 0; round < 5; round++) {
      const after = await slotProblems(tx, endAt);
      const bad = new Set<number>();
      for (const [slot, p] of after) {
        const was = new Set(before.get(slot)?.errors ?? []);
        if (p.errors.some((e) => !was.has(e))) p.bundleIds.forEach((id) => bad.add(id));
      }
      if (!bad.size) break;
      droppedSwaps.push(...(await dropBundlesFrom(tx, [...bad], endAt, news)));
    }

    // 교사 순서·담임·비고: 파일에 있는 교사는 파일대로, 없는 교사는 순서만 비운다
    await tx.update(schema.teachers).set({ sortOrder: null }).where(isNotNull(schema.teachers.sortOrder));
    for (const t of parse.teachers) {
      await tx
        .update(schema.teachers)
        // 교과는 앱 양식에 적혀 있을 때만 바꾼다(비어 있으면 지금 교과 그대로)
        .set({ sortOrder: t.order, homeroomClassId: t.homeroom ? classId(t.homeroom) : null, note: t.note, ...(t.department ? { department: t.department } : {}) })
        .where(eq(schema.teachers.id, teacherId(t.name)));
      // 교체 불가 시간: 앱 양식에 칸이 있으면 파일대로(비우면 지움)
      if (t.blocks !== undefined) await replaceTeacherBlocks(teacherId(t.name), t.blocks, t.blockLabel ?? null, tx);
    }


    // 요일별 교시 수와 교시 시간 줄
    await tx.insert(schema.settings).values({ id: 1, periodsPerDay: plan.periodsPerDay }).onConflictDoUpdate({ target: schema.settings.id, set: { periodsPerDay: plan.periodsPerDay } });
    const maxP = Math.max(...plan.periodsPerDay);
    for (let p = 1; p <= maxP; p++) await tx.insert(schema.periods).values({ number: p, startTime: "00:00", endTime: "00:00" }).onConflictDoNothing();
  });
  for (const n of news) await notifyUsers([...(await usersOfTeachers(n.teacherIds)), ...n.userIds], { title: n.title, body: n.body, url: "/requests" });
  return { droppedSwaps };
}
