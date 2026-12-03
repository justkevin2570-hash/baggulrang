import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { todayKST } from "@/lib/timetable/dates";
import { buildTeacherSheet, termLabel } from "@/lib/import/exportSheet";
import { BARE_SET_SUBJECT } from "@/lib/import/plan";
import { writeXlsx } from "@/lib/import/xlsxWrite";

/** 지금 기본 시간표를 "전체 교사 시간표" 양식 엑셀로 내려준다. */
export async function GET() {
  await requireAdmin();
  const m = await getMaster();
  const classKey = (id: number | null) => {
    const c = id != null ? m.classById.get(id) : undefined;
    return c ? `${c.grade}-${c.number}` : null;
  };
  // 엑셀 표기: 짧은 이름(가져올 때 엑셀에 적힌 그대로) → 없으면 이름
  const subjectLabel = (id: number) => {
    const s = m.subjectById.get(id);
    if (!s) return "";
    if (s.shortName != null) return s.shortName;
    return s.name === BARE_SET_SUBJECT ? "" : s.name;
  };
  const busy = new Set(m.currentLessons.map((l) => l.teacherId));
  const teachers = m.teachers
    .filter((t) => t.active || busy.has(t.id))
    .sort((a, b) => (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9) || a.name.localeCompare(b.name, "ko"))
    .map((t) => ({ id: t.id, name: t.name, homeroom: classKey(t.homeroomClassId), note: t.note, blocks: m.teacherBlocks.filter((b) => b.teacherId === t.id) }));

  const sheet = buildTeacherSheet({
    term: termLabel(todayKST()),
    periodsPerDay: m.settings.periodsPerDay,
    teachers,
    lessons: m.currentLessons.map((l) => ({
      teacherId: l.teacherId,
      weekday: l.weekday,
      period: l.period,
      subject: subjectLabel(l.subjectId),
      groupName: l.groupName,
      classes: l.classIds.map(classKey).filter((x): x is string => !!x),
      displayClass: classKey(l.displayClassId),
    })),
    classes: m.classes.map((c) => `${c.grade}-${c.number}`),
  });
  const body = writeXlsx(sheet);
  const filename = `전체 교사 시간표 ${todayKST()}.xlsx`;
  return new Response(Buffer.from(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="baggulrang.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
    },
  });
}
