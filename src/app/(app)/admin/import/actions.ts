"use server";

import { flashUrl } from "@/lib/server/flash";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/server/auth";
import { withChangeLock } from "@/lib/server/changeLock";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { formatDateShort, isDateStr, todayKST } from "@/lib/timetable/dates";
import { applyImport, countLosses, planImport } from "@/lib/server/importTimetable";
import { countsAsHours, parseTeacherSheet, TemplateError, type ImportLesson, type ImportTeacher } from "@/lib/import/teacherSheet";
import { guessDepartment } from "@/lib/timetable/departments";
import { readXlsx, XlsxError } from "@/lib/import/xlsx";
import { isListWorkbook, parseListWorkbook } from "@/lib/import/listSheet";
import { formatBlocks } from "@/lib/timetable/blocks";
import { getMaster } from "@/lib/server/data";
import { guardDb } from "@/lib/server/dbGuard";

export type PreviewState = {
  error?: string;
  file?: string;
  title?: string | null;
  term?: string | null;
  periodsPerDay?: number[];
  classes?: string[];
  teachers?: ImportTeacher[];
  lessons?: ImportLesson[];
  sets?: { name: string; subjects: string[] }[];
  warnings?: string[];
  errors?: string[];
  newTeachers?: string[];
  newSubjects?: string[];
  newClasses?: string[];
  counts?: { insert: number; update: number; delete: number; keep: number };
  losses?: { overrides: number; requests: number; swaps: string[] };
  payload?: string;
  /** grid: 전체 교사 시간표, list: 앱 양식 */
  format?: "grid" | "list";
  /** 교과가 바뀌는 선생님("홍길동: 사회 → 역사") */
  deptChanges?: string[];
  /** 과목으로 짐작해 채우는 교과("홍길동 → 국어") */
  deptGuesses?: string[];
  /** 교과를 짐작하지 못한 선생님(관리자가 채움) */
  deptUnknown?: string[];
  /** 확인해서 맞은 것(시수, 점검표) */
  checks?: string[];
  /** 교체 불가 시간이 바뀌는 선생님("김하나: 없음 → 화5-7") */
  blockChanges?: string[];
  newRooms?: string[];
};

const MAX_BYTES = 5 * 1024 * 1024;

async function previewImportImpl(_prev: PreviewState, f: FormData): Promise<PreviewState> {
  await requireAdmin();
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "엑셀 파일을 골라 주세요." };
  if (file.size > MAX_BYTES) return { error: "파일이 너무 큽니다(5MB 이하)." };

  let parse;
  try {
    const sheets = readXlsx(new Uint8Array(await file.arrayBuffer()));
    // 앱 양식('수업' 시트에 요일·교시·반·과목·선생님 머리줄)이면 그것으로, 아니면 전체 교사 시간표 양식
    if (isListWorkbook(sheets)) parse = parseListWorkbook(sheets);
    else {
      const sheet = sheets.find((s) => s.rows.slice(0, 15).some((r) => r.filter((v) => ["월", "화", "수", "목", "금"].includes(v.trim())).length >= 5)) ?? sheets[0];
      if (!sheet) return { error: "시트가 없는 엑셀입니다." };
      parse = { ...parseTeacherSheet(sheet), format: "grid" as const };
    }
  } catch (e) {
    return { error: e instanceof XlsxError || e instanceof TemplateError ? e.message : "파일을 읽을 수 없습니다." };
  }
  const parseErrors = parse.errors ?? [];
  if (parse.lessons.length === 0) {
    if (parseErrors.length) return { error: [`엑셀을 읽지 못했습니다. 아래를 고쳐 다시 올려 주세요.`, ...parseErrors.slice(0, 12), ...(parseErrors.length > 12 ? [`… 외 ${parseErrors.length - 12}건`] : [])].join("\n") };
    return { error: "수업을 하나도 찾지 못했습니다. 앱 양식이나 '전체 교사 시간표' 양식인지 확인해 주세요." };
  }

  const plan = await planImport(parse);
  const losses = await countLosses(plan.deleteIds, null, plan.periodsPerDay);
  const sets = new Map<string, Set<string>>();
  for (const l of parse.lessons) if (l.groupName && (parse.format === "list" || /세트$/.test(l.groupName))) (sets.get(l.groupName) ?? sets.set(l.groupName, new Set()).get(l.groupName)!).add(l.subject || "(과목 없음)");
  // 교과가 바뀌는 선생님(앱 양식에 교과를 적은 경우)
  const nowDept = new Map((await db.select({ name: schema.teachers.name, department: schema.teachers.department, active: schema.teachers.active }).from(schema.teachers)).filter((t) => t.active).map((t) => [t.name, t.department]));
  // 교과가 비어 있는 선생님(새 선생님 포함)은 가르치는 과목으로 교과를 짐작해 채운다. 이미 적힌 교과는 그대로
  const deptGuesses: string[] = [];
  const deptUnknown: string[] = [];
  parse.teachers = parse.teachers.map((t) => {
    if (t.department || nowDept.get(t.name)) return t;
    const taught = parse.lessons.filter((l) => l.teacher === t.name).map((l) => l.subject);
    if (!taught.some((s) => s && countsAsHours(s))) return t;
    const guess = guessDepartment(taught);
    if (!guess) {
      deptUnknown.push(t.name);
      return t;
    }
    deptGuesses.push(`${t.name} → ${guess}`);
    return { ...t, department: guess };
  });
  const deptChanges = parse.teachers.filter((t) => !deptGuesses.some((g) => g.startsWith(`${t.name} → `)) && t.department && nowDept.has(t.name) && nowDept.get(t.name) !== t.department).map((t) => `${t.name}: ${nowDept.get(t.name) || "(없음)"} → ${t.department}`);
  // 교체 불가 시간이 바뀌는 선생님(앱 양식에 그 칸이 있을 때)
  const m = await getMaster();
  const blockText = (teacherName: string) => {
    const t = m.teachers.find((x) => x.active && x.name === teacherName) ?? m.teachers.find((x) => x.name === teacherName);
    return t ? formatBlocks(m.teacherBlocks.filter((b) => b.teacherId === t.id)) : "";
  };
  const blockChanges = parse.teachers
    .filter((t) => t.blocks !== undefined && blockText(t.name) !== formatBlocks(t.blocks))
    .map((t) => `${t.name}: ${blockText(t.name) || "없음"} → ${formatBlocks(t.blocks!) || "없음"}`);
  // 교체 불가 시간에 기본 수업이 들어 있으면 확인하도록 알린다(막지는 않음)
  const blockClash = parse.teachers.flatMap((t) => {
    const hit = (t.blocks ?? []).filter((b) => parse.lessons.some((l) => l.teacher === t.name && l.weekday === b.weekday && l.period === b.period));
    return hit.length ? [`${t.name} 선생님은 교체 불가 시간 ${formatBlocks(hit)}에 수업이 있습니다. 시간이 맞는지 확인해 주세요.`] : [];
  });

  return {
    file: file.name,
    title: parse.title,
    term: parse.term,
    periodsPerDay: plan.periodsPerDay,
    classes: parse.classes,
    teachers: parse.teachers,
    lessons: parse.lessons,
    sets: [...sets].map(([name, s]) => ({ name, subjects: [...s].sort() })).sort((a, b) => a.name.localeCompare(b.name, "ko")),
    warnings: [...parse.warnings, ...plan.warnings, ...blockClash],
    errors: [...parseErrors, ...plan.errors],
    newTeachers: plan.newTeachers,
    newSubjects: plan.newSubjects,
    newClasses: plan.newClasses.map((c) => `${c.grade}-${c.number}`),
    newRooms: plan.newRooms,
    deptChanges,
    deptGuesses,
    deptUnknown,
    blockChanges,
    checks: parse.checks ?? [],
    format: parse.format,
    counts: { insert: plan.insertCount, update: plan.updateIds.length, delete: plan.deleteIds.length, keep: plan.keepCount },
    losses,
    payload: JSON.stringify({ lessons: parse.lessons, teachers: parse.teachers, classes: parse.classes, periodsPerDay: parse.periodsPerDay, subjectShorts: parse.subjectShorts }),
  };
}

const int = z.number().int();
const cls = z.string().regex(/^\d-\d{1,2}$/);
const name = z.string().min(1).max(50);
const Payload = z.object({
  lessons: z
    .array(
      z.object({
        weekday: int.min(1).max(5),
        period: int.min(1).max(12),
        subject: z.string().max(50),
        teacher: name,
        classes: z.array(cls).min(1),
        groupName: z.string().max(50).nullable(),
        displayClass: cls.nullable(),
        room: z.string().max(50).nullable().optional(),
      }),
    )
    .max(5000),
  teachers: z.array(z.object({ name, order: int, homeroom: cls.nullable(), note: z.string().max(500).nullable(), hours: z.number().nullable(), department: z.string().max(50).nullable().optional(), blocks: z.array(z.object({ weekday: int.min(1).max(5), period: int.min(1).max(12) })).max(60).optional(), blockLabel: z.string().max(30).nullable().optional() })).max(500),
  classes: z.array(cls).min(1).max(200),
  periodsPerDay: z.array(int.min(0).max(12)).length(5),
  /** 과목 정식 이름 → 짧은 이름(앱 양식 [과목] 시트) */
  subjectShorts: z.record(z.string().max(50), z.string().min(1).max(10)).optional(),
});

async function confirmImportImpl(f: FormData) {
  await requireAdmin();
  let payload: z.infer<typeof Payload>;
  try {
    payload = Payload.parse(JSON.parse(String(f.get("payload") ?? "")));
  } catch {
    redirect(flashUrl("/admin/import", { error: "가져올 내용이 올바르지 않습니다. 파일을 다시 올려 주세요." }));
  }
  // 새 과목 정식 이름(엑셀 표기 → 이름)
  let labels: string[] = [];
  try {
    labels = z.array(z.string().max(100)).max(500).parse(JSON.parse(String(f.get("subjectLabels") ?? "[]")));
  } catch {
    redirect(flashUrl("/admin/import", { error: "가져올 내용이 올바르지 않습니다. 파일을 다시 올려 주세요." }));
  }
  const fullNames: Record<string, string> = {};
  labels.forEach((label, i) => {
    const v = String(f.get(`subjectName${i}`) ?? "").trim();
    if (v) fullNames[label] = v;
  });

  // 언제부터 바꿀지: 날짜(그 날부터, 지난 시간표·기록은 그대로) 또는 처음부터 통째로
  const fromRaw = String(f.get("from") ?? "");
  const from = f.get("mode") === "all" ? null : isDateStr(fromRaw) ? fromRaw : null;
  if (f.get("mode") !== "all" && !from) redirect(flashUrl("/admin/import", { error: "새 시간표를 적용할 날짜를 골라 주세요." }));
  // 지난 날짜부터 바꾸면 이미 지난 교체 기록까지 꺼지므로 받지 않는다
  if (from && from < todayKST()) redirect(flashUrl("/admin/import", { error: "오늘보다 앞 날짜부터는 바꿀 수 없습니다. 지난 주 시간표까지 새 내용으로 바꾸려면 '처음부터 통째로 바꾸기'를 고르세요." }));

  // 검사 → 저장 사이에 교체 신청·확정이 끼어들지 않게 차례를 잡는다
  const plan = await withChangeLock(async () => {
    const plan = await planImport(payload);
    if (plan.errors.length) redirect(flashUrl("/admin/import", { error: plan.errors[0] }));
    const { droppedSwaps } = await applyImport(payload, plan, fullNames, from, payload.subjectShorts ?? {});
    return { ...plan, droppedSwaps };
  });
  // 새 학기 시간표(학기 끝 뒤 날짜부터): 학기 날짜도 새 학기로 옮긴다. 그대로 두면 새 시간표가 모두 '방학'으로 보인다
  const termNote = await moveTermTo(from);
  revalidatePath("/", "layout");
  const dropped = plan.droppedSwaps.length ? ` · 새 시간표와 맞지 않아 없어진 교체 ${plan.droppedSwaps.length}건(관련 선생님께 알림): ${plan.droppedSwaps.slice(0, 5).join(" / ")}${plan.droppedSwaps.length > 5 ? " …" : ""}` : "";
  const done = `${termNote}교사 ${payload.teachers.length}명 · 학급 ${payload.classes.length}개 · 새 수업 ${plan.insertCount} · 바뀐 수업 ${plan.updateIds.length} · 지운 수업 ${plan.deleteIds.length}${dropped}`;
  redirect(flashUrl("/admin/import", { done }));
}

/** 가져온 시간표의 시작 날짜가 지금 학기 끝 뒤면 학기 시작을 그 날로, 끝은 비운다(지난 학기는 남겨 둔다). 바꿨으면 알려 줄 말 */
async function moveTermTo(from: string | null): Promise<string> {
  if (!from) return "";
  const [s] = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  if (!s?.termEnd || from <= s.termEnd) return "";
  const pastTerms = s.termStart ? [...s.pastTerms.filter((t) => t.start !== s.termStart), { start: s.termStart, end: s.termEnd }].slice(-12) : s.pastTerms;
  await db.update(schema.settings).set({ termStart: from, termEnd: null, pastTerms }).where(eq(schema.settings.id, 1));
  return `학기 시작을 ${formatDateShort(from)}로 바꿨습니다(지난 학기 시간표는 그대로 볼 수 있습니다). 관리 › 학교 설정에서 학기 끝을 적어 주세요. `;
}

function importFailed(error: string): never {
  redirect(flashUrl("/admin/import", { error }));
}

// DB 잠김·디스크 오류는 오류 화면 대신 { ok: false, error } 로(10차 점검 AE5)
export const previewImport = guardDb(previewImportImpl);
export const confirmImport = guardDb(confirmImportImpl, importFailed);
