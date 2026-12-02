import "server-only";
import { formatDateShort } from "@/lib/timetable/dates";
import { buildOccurrences } from "@/lib/timetable/effective";
import { type Occurrence, type Op, isRevertOp, occKey } from "@/lib/timetable/types";
import type { RequestStatus } from "@/db/schema";
import { loadOverrides, type Master } from "./data";

/** 신청 표의 한 줄(수업 하나) */
export type RequestLine = {
  key: string;
  cls: string;
  subj: string;
  /** 그 수업 선생님 */
  teacher: string;
  /** 신청한 선생님이 아닌 다른 선생님 수업 */
  other: boolean;
  /** 원래 자리 */
  from: string;
  /** 옮길 자리(옮기지 않으면 null) */
  to: string | null;
  /** 옮기기 말고 바뀌는 것(대강·자습·결강 등) */
  change: string | null;
};

/** 신청 하나를 표와 움직이는 그림으로 보여 줄 자료 */
export type RequestView = {
  lines: RequestLine[];
  /** 그림용: 옮기는 수업(지금 자리 → 옮길 자리) */
  moves: { occ: Occurrence; to: { date: string; period: number } }[];
  /** 다른 선생님 수업 수 */
  others: number;
  /** 그림 글자: 반(classIds 를 쉼표로 이은 것)·선생님·과목 이름 */
  names: { classes: Record<string, string>; teachers: Record<string, string>; subjects: Record<string, string> };
};

type Req = { id: number; status: RequestStatus; ops: Op[]; teacherId: number };

const slot = (date: string, period: number) => `${formatDateShort(date)} ${period}교시`;

/**
 * 신청들을 표·그림 자료로. 처리 전(기다림·승인됨) 신청은 지금 시간표 기준으로 원래 자리를 찾고,
 * 처리가 끝난 신청은 기본 시간표 기준으로 찾는다(반영된 뒤에는 지금 시간표에 이미 옮긴 자리가 있으므로).
 */
export async function requestViews(m: Master, reqs: Req[]): Promise<Map<number, RequestView>> {
  const out = new Map<number, RequestView>();
  if (!reqs.length) return out;
  const isOpen = (r: Req) => r.status === "pending" || r.status === "approved";
  const datesOf = (rs: Req[]) => [...new Set(rs.flatMap((r) => r.ops.flatMap((op) => [op.date, ...(op.targetDate ? [op.targetDate] : [])])))].sort();

  const open = reqs.filter(isOpen);
  const openDates = datesOf(open);
  const live = openDates.length ? buildOccurrences(m.lessons, await loadOverrides(openDates[0], openDates.at(-1)!), openDates) : [];
  const closedDates = datesOf(reqs.filter((r) => !isOpen(r)));
  const base = closedDates.length ? buildOccurrences(m.lessons, [], closedDates) : [];
  const liveByKey = new Map(live.map((o) => [o.key, o]));
  const baseByKey = new Map(base.map((o) => [o.key, o]));

  for (const r of reqs) {
    const byKey = isOpen(r) ? liveByKey : baseByKey;
    const lines: RequestLine[] = [];
    const moves: RequestView["moves"] = [];
    const names: RequestView["names"] = { classes: {}, teachers: {}, subjects: {} };
    for (const op of r.ops) {
      const o = byKey.get(occKey(op.lessonId, op.date));
      if (!o) continue;
      const cls = m.names.classes(o.classIds);
      names.classes[o.classIds.join(",")] = cls;
      names.teachers[String(o.teacherId)] = m.names.teacher(o.teacherId);
      names.subjects[String(o.subjectId)] = m.names.subject(o.subjectId);

      let to: { date: string; period: number } | null = null;
      const change: string[] = [];
      if (isRevertOp(op)) {
        to = { date: o.origDate, period: o.origPeriod };
        change.push("원래대로");
        if (o.substituted) change.push(`${m.names.teacher(o.origTeacherId)} 선생님`);
      } else if (op.status === "self_study") {
        change.push(op.teacherId ? `자습 · ${m.names.teacher(op.teacherId)} 감독` : "자습");
      } else if (op.status === "cancel") {
        change.push(op.removed ? "삭제" : "결강");
      } else {
        if (op.targetDate || op.targetPeriod) to = { date: op.targetDate ?? o.date, period: op.targetPeriod ?? o.period };
        if (op.teacherId && op.teacherId !== o.teacherId) change.push(`${m.names.teacher(op.teacherId)} 대강`);
        if (!op.teacherId && o.substituted) change.push(`${m.names.teacher(o.origTeacherId)} 선생님이 다시 수업`);
        if (op.subjectId && op.subjectId !== o.subjectId) change.push(`과목 ${m.names.subject(op.subjectId)}`);
        if (op.roomId && op.roomId !== o.roomId) change.push(`특별실 ${m.roomById.get(op.roomId)?.name ?? op.roomId}`);
      }
      const moved = !!to && (to.date !== o.date || to.period !== o.period);
      if (moved) moves.push({ occ: o, to: to! });
      lines.push({
        key: o.key,
        cls,
        subj: m.names.subject(o.subjectId),
        teacher: m.names.teacher(o.teacherId),
        other: o.teacherId !== r.teacherId,
        from: slot(o.date, o.period),
        to: moved ? slot(to!.date, to!.period) : null,
        change: change.join(", ") || (moved ? null : "변경 없음"),
      });
    }
    out.set(r.id, { lines, moves, others: lines.filter((l) => l.other).length, names });
  }
  return out;
}
