import "server-only";
import { formatDateShort } from "@/lib/timetable/dates";
import type { Days } from "./views";

export type ChangeLine = { period: number; text: string; tag: string };

/** 하루치 바뀐 수업을 반별로 모은다(옮겨 옴·옮겨 감·대강·자습·과목/특별실 바뀜. 결강·삭제한 수업은 화면에 나오지 않는다). 복무·사유는 넣지 않는다 */
export function dayChanges(d: Days, date: string, showTeachers = true): Map<number, ChangeLine[]> {
  // 학생용 보기에서 선생님 이름을 가리면 이름 자리를 비운다
  const m = showTeachers ? d.m : { ...d.m, names: { ...d.m.names, teacher: () => "" } };
  const tidy = (t: string) => (showTeachers ? t : t.replace(/\s*\((원래|감독)?\s*\)/g, "").replace(/\s{2,}/g, " ").replace(/\s+→/g, " →").trim());
  const lessonById = new Map(m.lessons.map((l) => [l.id, l]));
  const byClass = new Map<number, ChangeLine[]>();
  const add = (classIds: number[], line: ChangeLine) => {
    for (const c of classIds) byClass.set(c, [...(byClass.get(c) ?? []), { ...line, text: tidy(line.text) }]);
  };
  // 이 날 하는 수업 가운데 바뀐 것
  for (const o of d.occs) {
    if (o.date !== date || o.overrideId == null) continue;
    const subject = m.names.subject(o.subjectId);
    if (o.status === "cancel") add(o.classIds, { period: o.period, tag: "결강", text: `${subject} (${m.names.teacher(o.origTeacherId)})` });
    else if (o.status === "self_study") add(o.classIds, { period: o.period, tag: "자습", text: `${subject} → 자습${o.teacherId ? ` (${m.names.teacher(o.teacherId)})` : ""}` });
    else if (o.moved) add(o.classIds, { period: o.period, tag: "옮겨 옴", text: `${subject} ${m.names.teacher(o.teacherId)} (원래 ${formatDateShort(o.origDate)} ${o.origPeriod}교시)` });
    else if (o.substituted) add(o.classIds, { period: o.period, tag: "대강", text: `${subject} ${m.names.teacher(o.teacherId)} (원래 ${m.names.teacher(o.origTeacherId)})` });
    else if (o.edited) add(o.classIds, { period: o.period, tag: "변경", text: `${subject} ${m.names.teacher(o.teacherId)}${o.roomId ? ` · ${m.roomById.get(o.roomId)?.name ?? ""}` : ""}` });
  }
  // 이 날 원래 자리에서 빠져나간 수업
  for (const ov of d.overrides) {
    if (ov.date !== date || !(ov.targetDate || ov.targetPeriod)) continue;
    const l = lessonById.get(ov.lessonId);
    if (!l) continue;
    add(l.classIds, { period: l.period, tag: "옮겨 감", text: `${m.names.subject(l.subjectId)} ${m.names.teacher(l.teacherId)} → ${formatDateShort(ov.targetDate ?? ov.date)} ${ov.targetPeriod ?? l.period}교시로` });
  }
  for (const [c, lines] of byClass) byClass.set(c, lines.sort((a, b) => a.period - b.period || a.tag.localeCompare(b.tag, "ko")));
  return byClass;
}
