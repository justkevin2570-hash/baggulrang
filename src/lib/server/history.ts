import "server-only";
import { and, asc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { addDays, formatDateShort, isDateStr, todayKST } from "@/lib/timetable/dates";
import { teacherClassLabel } from "@/lib/timetable/sets";
import { getMaster } from "./data";

/** 바뀐 기록 내려받기·인쇄 한 줄: 바뀐 수업 하나 */
export interface HistoryRow {
  /** 같이 확정한 교체끼리 같은 번호 */
  no: number;
  /** 확정한 날(YYYY-MM-DD) */
  decided: string;
  /** 수업 날짜(원래 날짜) */
  date: string;
  period: number;
  className: string;
  subject: string;
  teacher: string;
  /** 바뀐 내용: "→ 11/25(수) 6교시" · "김민준 대강" · "자습" … */
  change: string;
  /** 복무·사유(교체 신청으로 들어온 것) */
  absence: string;
  requester: string;
  decider: string;
  status: "반영" | "취소" | "다시 바뀜";
}

export interface HistoryReport {
  from: string;
  to: string;
  includeCancelled: boolean;
  schoolName: string;
  /** 결재란 칸 이름(관리 설정) */
  approvalLine: string[];
  rows: HistoryRow[];
  /** 교체 건수(같이 확정한 묶음 단위) */
  bundles: number;
  /** 원래 선생님별 바뀐 수업 수(많은 순) */
  byTeacher: { teacher: string; count: number }[];
}

/** 기본 기간: 학기 시작~끝, 없으면 최근 6개월 */
export async function defaultHistoryRange(): Promise<{ from: string; to: string }> {
  const m = await getMaster();
  const today = todayKST();
  return { from: m.settings.termStart ?? addDays(today, -183), to: m.settings.termEnd ?? today };
}

const kstDate = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });

/**
 * 수업 날짜가 기간 안에 있는 바뀐 기록을 모은다(학기말 결재용).
 * 한 줄 = 바뀐 수업 하나. 같이 확정한 맞바꾸기 등은 같은 번호.
 */
export async function loadHistoryReport(input: { from: string; to: string; includeCancelled: boolean }): Promise<HistoryReport> {
  const m = await getMaster();
  const lessonById = new Map(m.lessons.map((l) => [l.id, l]));
  const overrides = await db
    .select({ ov: schema.lessonOverrides, b: schema.changeBundles })
    .from(schema.lessonOverrides)
    .innerJoin(schema.changeBundles, eq(schema.changeBundles.id, schema.lessonOverrides.bundleId))
    .where(and(gte(schema.lessonOverrides.date, input.from), lte(schema.lessonOverrides.date, input.to), input.includeCancelled ? undefined : ne(schema.changeBundles.status, "cancelled")))
    .orderBy(asc(schema.changeBundles.createdAt), asc(schema.lessonOverrides.date), asc(schema.lessonOverrides.id));

  const bundleIds = [...new Set(overrides.map((r) => r.b.id))];
  const requests = bundleIds.length ? await db.select().from(schema.changeRequests).where(inArray(schema.changeRequests.bundleId, bundleIds)) : [];
  const requestByBundle = new Map(requests.map((r) => [r.bundleId!, r]));
  // 관리자가 바로 확정하면서 적은 복무의 사유
  const batchIds = [...new Set(overrides.map((r) => r.b.absenceBatchId).filter((x): x is string => !!x))];
  const batchReason = new Map((batchIds.length ? await db.select({ batchId: schema.absences.batchId, reason: schema.absences.reason }).from(schema.absences).where(inArray(schema.absences.batchId, batchIds)) : []).map((a) => [a.batchId, a.reason]));
  const users = await db.select().from(schema.users);
  const userById = new Map(users.map((u) => [u.id, u]));
  const personName = (userId: number | null | undefined) => {
    const u = userId != null ? userById.get(userId) : undefined;
    if (!u) return "";
    return u.teacherId == null ? "관리자" : u.name;
  };
  const classLabel = (l: { classIds: number[]; groupName: string | null; displayClassId: number | null }) => teacherClassLabel(l, l.displayClassId, m.names.classes);

  const noByBundle = new Map<number, number>();
  const rows: HistoryRow[] = [];
  for (const { ov, b } of overrides) {
    const l = lessonById.get(ov.lessonId);
    if (!l) continue;
    // 예전 기록: 관리자 수업 편집으로 그 수업만 다시 바꾼 경우(묶음은 반영인데 이 수업은 꺼짐, 연결 없음)
    if (!ov.active && ov.replacedBy == null && b.status !== "cancelled" && !input.includeCancelled) continue;
    if (!noByBundle.has(b.id)) noByBundle.set(b.id, noByBundle.size + 1);
    const parts: string[] = [];
    if (ov.targetDate || ov.targetPeriod) parts.push(`→ ${formatDateShort(ov.targetDate ?? ov.date)} ${ov.targetPeriod ?? l.period}교시`);
    if (ov.status === "self_study") parts.push(ov.teacherId ? `자습(${m.names.teacher(ov.teacherId)})` : "자습");
    else if (ov.status === "cancel") parts.push(ov.removed ? "삭제" : "결강");
    else if (ov.teacherId && ov.teacherId !== l.teacherId) parts.push(`${m.names.teacher(ov.teacherId)} 대강`);
    if (ov.subjectId && ov.subjectId !== l.subjectId) parts.push(`과목 ${m.names.subject(ov.subjectId)}`);
    if (ov.roomId && ov.roomId !== l.roomId) parts.push(`특별실 ${m.roomById.get(ov.roomId)?.name ?? ""}`);
    if (b.forced) parts.push("경고 무시");
    const req = requestByBundle.get(b.id);
    rows.push({
      no: noByBundle.get(b.id)!,
      decided: kstDate(b.createdAt),
      date: ov.date,
      period: l.period,
      className: classLabel(l),
      subject: m.names.subject(l.subjectId),
      teacher: m.names.teacher(l.teacherId),
      change: parts.join(" · ") || "변경",
      // 교체 신청으로 들어온 복무, 또는 관리자가 바로 확정하면서 적은 복무(메모가 사유)
      absence: req ? [req.absenceType, req.reason].filter(Boolean).join(" · ") : b.absenceType ? [b.absenceType, b.absenceBatchId ? batchReason.get(b.absenceBatchId) : null].filter(Boolean).join(" · ") : "",
      requester: req ? personName(req.requestedBy) : "",
      decider: personName(b.createdBy),
      // 나중 교체가 다시 바꾼 수업은 그때는 반영됐던 기록이라 '다시 바뀜'
      status: ov.replacedBy != null ? "다시 바뀜" : b.status === "cancelled" || !ov.active ? "취소" : "반영",
    });
  }
  const counts = new Map<string, number>();
  for (const r of rows) if (r.status === "반영") counts.set(r.teacher, (counts.get(r.teacher) ?? 0) + 1);
  return {
    ...input,
    schoolName: m.settings.schoolName,
    approvalLine: m.settings.approvalLine,
    rows,
    bundles: noByBundle.size,
    byTeacher: [...counts].map(([teacher, count]) => ({ teacher, count })).sort((a, b) => b.count - a.count || a.teacher.localeCompare(b.teacher, "ko")),
  };
}


/** 바뀐 기록 표의 머리줄 */
export const HISTORY_HEAD = ["번호", "확정일", "수업 날짜", "교시", "학급", "과목", "원래 선생님", "바뀐 내용", "복무·사유", "신청", "처리", "상태"];

/** 날짜 문자열 확인(YYYY-MM-DD) */
export const isDate = (s: string | undefined | null): s is string => isDateStr(s);
