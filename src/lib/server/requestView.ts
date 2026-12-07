import "server-only";
import { formatDateShort } from "@/lib/timetable/dates";
import { buildOccurrences } from "@/lib/timetable/effective";
import { type Op, isRevertOp, occKey } from "@/lib/timetable/types";
import type { RequestStatus } from "@/db/schema";
import { loadOverrides, type Master } from "./data";

/** 신청 표의 한 줄(수업 하나) */
export type RequestLine = {
  key: string;
  cls: string;
  subj: string;
  /** 그 수업 선생님(코티칭처럼 같은 반·같은 시간에 똑같이 바뀌는 수업은 한 줄로 합쳐 선생님을 모두 적는다) */
  teachers: string[];
  /** 신청한 선생님이 아닌 다른 선생님 수업 */
  other: boolean;
  /** 원래 자리(이미 옮겨 둔 수업이면 옮기기 전 자리) */
  from: string;
  /** 바뀐 뒤 자리(원래 자리와 같으면 null) */
  to: string | null;
  /** 옮기기 말고 바뀌는 것(대강·자습·결강 등) */
  change: string | null;
};

/** 신청 하나를 표로 보여 줄 자료 */
export type RequestView = {
  lines: RequestLine[];
  /** 다른 선생님 수업 수 */
  others: number;
};

type Req = { id: number; status: RequestStatus; ops: Op[]; teacherId: number };

const slot = (date: string, period: number) => `${formatDateShort(date)} ${period}교시`;

/**
 * 신청들을 표 자료로. 처리 전(기다림·승인됨) 신청은 지금 시간표 기준으로 원래 자리를 찾고,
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
    for (const op of r.ops) {
      const o = byKey.get(occKey(op.lessonId, op.date));
      if (!o) continue;
      const cls = m.names.classes(o.classIds);

      let to: { date: string; period: number } | null = null;
      const change: string[] = [];
      if (isRevertOp(op)) {
        to = { date: o.origDate, period: o.origPeriod };
        change.push("원래대로");
        if (o.substituted) change.push(`${m.names.teacher(o.origTeacherId)} 선생님`);
      } else if (op.status === "self_study") {
        if (op.targetDate || op.targetPeriod) to = { date: op.targetDate ?? o.date, period: op.targetPeriod ?? o.period };
        change.push(op.teacherId ? `자습 · ${m.names.teacher(op.teacherId)} 감독` : "자습");
      } else if (op.status === "cancel") {
        if (op.targetDate || op.targetPeriod) to = { date: op.targetDate ?? o.date, period: op.targetPeriod ?? o.period };
        change.push(op.removed ? "삭제" : "결강");
      } else {
        if (op.targetDate || op.targetPeriod) to = { date: op.targetDate ?? o.date, period: op.targetPeriod ?? o.period };
        if (op.teacherId && op.teacherId !== o.teacherId) change.push(`${m.names.teacher(op.teacherId)} 대강`);
        if (!op.teacherId && o.substituted) change.push(`${m.names.teacher(o.origTeacherId)} 선생님이 다시 수업`);
        if (op.subjectId && op.subjectId !== o.subjectId) change.push(`과목 ${m.names.subject(op.subjectId)}`);
        if (op.roomId && op.roomId !== o.roomId) change.push(`특별실 ${m.roomById.get(op.roomId)?.name ?? op.roomId}`);
      }
      // '원래' 칸은 처음 자리(이미 옮겨 둔 수업이면 옮기기 전 자리), '바뀐 뒤'는 이 신청 뒤의 자리.
      // 되돌리기는 지금 자리 → 원래 자리로 보여 준다.
      const revert = isRevertOp(op);
      const from = revert ? { date: o.date, period: o.period } : { date: o.origDate, period: o.origPeriod };
      const end = revert ? to! : (to ?? { date: o.date, period: o.period });
      const moved = end.date !== from.date || end.period !== from.period;
      lines.push({
        key: o.key,
        cls,
        subj: m.names.subject(o.subjectId),
        teachers: [m.names.teacher(o.teacherId)],
        other: o.teacherId !== r.teacherId,
        from: slot(from.date, from.period),
        to: moved ? slot(end.date, end.period) : null,
        change: change.join(", ") || (moved ? null : "변경 없음"),
      });
    }
    const merged = mergeCoTeaching(lines);
    out.set(r.id, { lines: merged, others: merged.filter((l) => l.other).length });
  }
  return out;
}

/** 반·과목·원래 자리·바뀐 뒤·바뀌는 내용이 모두 같은 줄(코티칭)은 한 줄로 합친다. 내 수업과 다른 선생님 수업은 합치지 않는다 */
function mergeCoTeaching(lines: RequestLine[]): RequestLine[] {
  const out: RequestLine[] = [];
  const byKey = new Map<string, RequestLine>();
  for (const l of lines) {
    const k = [l.cls, l.subj, l.from, l.to, l.change, l.other].join("|");
    const same = byKey.get(k);
    if (same) {
      if (!same.teachers.includes(l.teachers[0])) same.teachers.push(...l.teachers);
      continue;
    }
    const copy = { ...l, teachers: [...l.teachers] };
    byKey.set(k, copy);
    out.push(copy);
  }
  return out;
}
