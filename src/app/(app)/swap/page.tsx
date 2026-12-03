import { canManageEvents, requireUser } from "@/lib/server/auth";
import { loadOpenRequests } from "@/lib/server/changes";
import { currentNow, getMaster, substituteCounts, visibleAbsences } from "@/lib/server/data";
import { loadDays } from "@/lib/server/views";
import { addDays, isDateStr, nextSchoolDay, schoolDaysOfWeek, todayKST, weekStart } from "@/lib/timetable/dates";
import { MAX_BOARD_WEEKS } from "@/lib/timetable/board";
import { ABSENCE_TYPES } from "@/db/schema";
import SwapBoard, { type BoardData } from "./SwapBoard";
import ViewSwitch from "@/components/ViewSwitch";
import PcOnly from "@/components/PcOnly";
import { isPhone } from "@/lib/server/device";

export const metadata = { title: "교체" };

/** 학기 주 목록(월요일). 학기 날짜가 없으면 오늘 앞뒤로. */
function termWeeks(termStart: string | null, termEnd: string | null, today: string): string[] {
  let from = weekStart(termStart ?? addDays(today, -28));
  const to = termEnd ?? addDays(today, 7 * 16);
  if (!termStart && from > weekStart(today)) from = weekStart(today);
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 60; d = addDays(d, 7)) out.push(d);
  return out;
}

export default async function SwapPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  // 수업 교체는 PC에서만: 휴대폰이면 안내만(무거운 자료도 읽지 않는다)
  if (await isPhone()) return <PcOnly />;
  const sp = await searchParams;
  const m = await getMaster();
  const today = todayKST();
  const weeks = termWeeks(m.settings.termStart, m.settings.termEnd, today);
  // 주말에는 다음 주가 "이번 주": 이미 지난 주를 맨 앞에 펼치지 않는다
  const thisWeek = weekStart(nextSchoolDay(today));
  // 시간표에서 누르고 온 수업(lessonId@date)
  const pick = /^\d+@\d{4}-\d{2}-\d{2}$/.test(sp.pick ?? "") && isDateStr(sp.pick!.split("@")[1]) ? sp.pick! : null;

  let chosen = (sp.w ?? "").split(",").filter((w) => weeks.includes(w));
  if (!chosen.length) {
    // 기본은 3주: 이번 주·다음 주·다다음 주. 고른 수업이 있으면 그 주부터
    const start = pick ? weekStart(pick.split("@")[1]) : thisWeek;
    const i = Math.max(0, weeks.indexOf(start));
    chosen = weeks.slice(i, i + 3);
    if (!chosen.length) chosen = [thisWeek];
  }
  chosen = [...new Set(chosen)].sort().slice(0, MAX_BOARD_WEEKS);
  const dates = chosen.flatMap((w) => schoolDaysOfWeek(w));

  const [days, open, subCounts] = await Promise.all([loadDays(dates), loadOpenRequests(), substituteCounts(today)]);
  // 재직 해제한 선생님도 수업이 남아 있으면 이름이 나와야 한다(고르는 목록·대강 후보에는 넣지 않는다)
  const teaching = new Set(m.lessons.map((l) => l.teacherId));
  const teachers = [...m.teachers].filter((t) => t.active || teaching.has(t.id)).sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999) || a.name.localeCompare(b.name, "ko"));

  const data: BoardData = {
    role: user.role,
    canEvents: canManageEvents(user),
    myUserId: user.id,
    myTeacherId: user.teacherId,
    weeks: weeks.map((w, i) => ({ monday: w, no: i + 1 })),
    chosen,
    dates,
    thisWeek,
    teachers: teachers.map((t) => ({ id: t.id, name: t.name, dept: t.department, homeroomClassId: t.homeroomClassId, active: t.active })),
    classes: m.classes.map((c) => ({ id: c.id, grade: c.grade, number: c.number })),
    rooms: m.rooms.map((r) => ({ id: r.id, name: r.name })),
    subjects: m.subjects.map((x) => ({ id: x.id, name: x.name, short: x.shortName, creative: x.isCreative })),
    lessons: m.lessons.map((l) => ({ id: l.id, weekday: l.weekday, period: l.period, subjectId: l.subjectId, teacherId: l.teacherId, roomId: l.roomId, groupName: l.groupName, classIds: l.classIds, displayClassId: l.displayClassId, validFrom: l.validFrom, validTo: l.validTo })),
    overrides: days.overrides,
    pending: open.map((r) => ({ id: r.id, ops: r.ops, teacherId: r.teacherId, summary: r.summary })),
    absences: visibleAbsences(days.absences, user, m.settings.showAbsenceType),
    events: days.events,
    // 매주 것 + 보이는 날의 '이 날만' 것
    teacherBlocks: [...m.teacherBlocks, ...m.dayBlocks.filter((b) => b.date && dates.includes(b.date))],
    // 없는 교시: 관리자는 언제나, 선생님은 관리 설정에서 허용했을 때만 옮길 수 있다
    settings: user.role === "admin" ? { ...m.engineSettings, allowExtraSlots: true } : m.engineSettings,
    now: currentNow(m.periods),
    absenceTypes: [...ABSENCE_TYPES],
    initialTeacher: Number(sp.t) || user.teacherId || teachers.find((t) => t.active)?.id || 0,
    initialClass: Number(sp.c) || 0,
    done: sp.done ?? null,
    pick,
    // 결원 목록에서 왔으면 고른 수업의 대강·자습 창을 바로 연다
    pickCover: !!pick && sp.cover === "1",
    subCounts: [...subCounts],
    dayPlans: m.dayPlans,
  };
  return user.role === "admin" ? (
    <div className="flex flex-col gap-3">
      <ViewSwitch current="swap" teacherId={Number(sp.t) || null} classId={Number(sp.c) || null} />
      <SwapBoard data={data} />
    </div>
  ) : (
    <SwapBoard data={data} />
  );
}
