import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { todayKST } from "@/lib/timetable/dates";
import { termLabel } from "@/lib/import/exportSheet";
import { buildListWorkbook } from "@/lib/import/listSheet";
import { writeXlsx } from "@/lib/import/xlsxWrite";

/**
 * 시간표 가져오기용 앱 양식 엑셀.
 *  - 기본: 지금 기본 시간표를 채워서(고쳐서 다시 올리기)
 *  - ?blank=1: 선생님만 채우고 수업은 비운 빈 양식(새 학년도 시간표를 처음부터)
 */
export async function GET(req: Request) {
  await requireAdmin();
  const blank = new URL(req.url).searchParams.get("blank") === "1";
  const m = await getMaster();
  const classKey = (id: number | null) => {
    const c = id != null ? m.classById.get(id) : undefined;
    return c ? `${c.grade}-${c.number}` : null;
  };
  const busy = new Set(m.currentLessons.map((l) => l.teacherId));
  const teachers = m.teachers
    .filter((t) => t.active || (!blank && busy.has(t.id)))
    .sort((a, b) => (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9) || a.name.localeCompare(b.name, "ko"))
    .map((t) => ({ name: t.name, department: t.department?.trim() || null, homeroom: classKey(t.homeroomClassId), note: t.note, blocks: m.teacherBlocks.filter((b) => b.teacherId === t.id) }));
  const lessons = blank
    ? []
    : m.currentLessons.map((l) => ({
        weekday: l.weekday,
        period: l.period,
        classes: l.classIds.map(classKey).filter((x): x is string => !!x),
        subject: m.subjectById.get(l.subjectId)?.name ?? "",
        teacher: m.teacherById.get(l.teacherId)?.name ?? "",
        groupName: l.groupName,
        displayClass: classKey(l.displayClassId),
        room: l.roomId != null ? (m.roomById.get(l.roomId)?.name ?? null) : null,
      }));
  const departments = [...new Set(m.teachers.map((t) => t.department?.trim()).filter((d): d is string => !!d))].sort((a, b) => a.localeCompare(b, "ko"));

  const body = writeXlsx(
    buildListWorkbook({
      term: termLabel(todayKST()),
      periodsPerDay: m.settings.periodsPerDay,
      teachers,
      lessons,
      departments,
      classes: m.classes.map((c) => `${c.grade}-${c.number}`),
      rooms: m.rooms.map((r) => r.name),
      // 과목 시트: 정식 이름 ↔ 원본 엑셀에 적던 짧은 이름
      subjectShort: Object.fromEntries(m.subjects.filter((s) => s.shortName && s.shortName !== s.name).map((s) => [s.name, s.shortName!])),
    }),
  );
  const filename = `${blank ? "시간표 빈 양식" : "시간표 가져오기 양식"} ${todayKST()}.xlsx`;
  return new Response(Buffer.from(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="baggulrang.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
    },
  });
}
