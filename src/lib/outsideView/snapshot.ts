/**
 * 학교 밖 보기 사본(공개 주소에 올리는 자료) 만들기.
 *
 * 넣는 것: 몇 주치 선생님·학급 시간표(교체·대강·자습·행사 반영), 과목·반·특별실 이름, 공개 이름.
 * 넣지 않는 것: 선생님 실명·아이디, 복무(종류·사유·결원 표시), 신청, 메모, 교체 불가 시간.
 *  - 선생님은 공개 이름(국어1 등)으로만 적고, 공개 이름이 없으면 이름 없이 적는다.
 *  - 복무 자료는 아예 받지 않는다(결원 칸도 평소 수업처럼).
 *  - 마지막에 모든 글자에서 선생님 실명을 한 번 더 지운다(행사 이름 등에 실명이 들어간 경우).
 */
import { eventsForCell, type SchoolEvent } from "@/lib/timetable/events";
import { groupBySet, isFixedSet, setLetter, shortSetName, teacherClassLabel } from "@/lib/timetable/sets";
import type { Occurrence } from "@/lib/timetable/types";
import { toneOf } from "@/lib/tone";

export const SNAPSHOT_TITLE = "바꿀랑 시간표";

/**
 * 칸 하나의 수업: [색, 과목(첫 줄), 둘째 줄, 꼬리표, 세트 글자]
 *  - 색이 normal 이 아니거나 꼬리표가 '변경'이면 바뀐 수업(보기 화면은 칸을 아이보리로 칠함)
 *  - 세트 글자: 선생님 보기의 세트수업 표시(Ⓐ). 없으면 빠짐
 */
export type PublicChip = [tone: string, title: string, sub: string, tag: string, set?: string];
export type PublicCell = {
  /** 행사 띠: [이름, 수업 하지 않음] */
  ev?: [string, boolean][];
  chips: PublicChip[];
  /** 수업이 빠져나간 자리(옮겨 감·대강 넘김) */
  trace?: boolean;
};

export type PublicSnapshot = {
  v: 1;
  title: string;
  /** 만든 때(ISO) */
  at: string;
  today: string;
  /** 수업하는 날(월~금) */
  dates: string[];
  /** 요일(월=0)별 교시 수 */
  ppd: number[];
  /** 교시 시작 시각 */
  times: Record<string, string>;
  /** 요일 바꾸기: 날짜 → "월요일 시간표" */
  plans: Record<string, string>;
  teachers: { k: string; label: string }[];
  classes: { k: string; label: string; grade: number }[];
  /** 보기(t0·c0 …) → "날짜|교시" → 칸 */
  cells: Record<string, Record<string, PublicCell>>;
};

export type SnapshotInput = {
  generatedAt: string;
  today: string;
  dates: string[];
  periodsPerDay: number[];
  periods: { number: number; startTime: string }[];
  teachers: { id: number; name: string; active: boolean; publicName: string | null }[];
  classes: { id: number; grade: number; number: number }[];
  lessons: { id: number; displayClassId: number | null; groupName: string | null; weekday: number; period: number; subjectId: number }[];
  subjectName: (id: number) => string;
  roomName: (id: number) => string | undefined;
  occs: Occurrence[];
  ghosts: Occurrence[];
  events: SchoolEvent[];
  dayPlan: (date: string) => number | undefined;
};

const WD = ["", "월", "화", "수", "목", "금", "토", "일"];

export function buildPublicSnapshot(inp: SnapshotInput): PublicSnapshot {
  const classById = new Map(inp.classes.map((c) => [c.id, c]));
  const classLabel = (ids: number[]) => {
    const cs = ids.map((i) => classById.get(i)).filter((c): c is NonNullable<typeof c> => !!c);
    return cs.map((c) => `${c.grade}-${c.number}`).join(", ");
  };
  const gradeOf = (c: number) => classById.get(c)?.grade;
  const alias = new Map(inp.teachers.map((t) => [t.id, (t.publicName ?? "").trim()]));
  const who = (id: number | null) => (id == null ? "" : (alias.get(id) ?? ""));
  const lessonById = new Map(inp.lessons.map((l) => [l.id, l]));
  const room = (o: Occurrence) => (o.roomId ? (inp.roomName(o.roomId) ?? "") : "");
  const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");

  /** 반 표시: 세트수업은 그 선생님이 들어가는 반 하나(없으면 세트 이름) */
  const lessonClasses = (o: Occurrence) => teacherClassLabel(o, lessonById.get(o.lessonId)?.displayClassId, classLabel);
  /** 과목 이름: 자습은 '자습', '코티칭'은 같은 시간 실제 과목 */
  const subject = (o: Occurrence) => {
    if (o.status === "self_study") return "자습";
    const name = inp.subjectName(o.subjectId);
    if (name !== "코티칭" || !o.groupName) return name;
    const l = lessonById.get(o.lessonId);
    const partner = l && inp.lessons.find((x) => x.groupName === o.groupName && x.weekday === l.weekday && x.period === l.period && inp.subjectName(x.subjectId) !== "코티칭");
    return partner ? inp.subjectName(partner.subjectId) : name;
  };
  const tagOf = (o: Occurrence) => (o.status === "normal" && o.edited && !o.moved && !o.substituted ? "변경" : "");
  const evs = (d: string, p: number, classIds: number[]): [string, boolean][] | undefined => {
    const list = eventsForCell(inp.events, d, p, classIds, gradeOf);
    return list.length ? list.map((e) => [e.name, !!e.cancelsLessons]) : undefined;
  };
  const tone = (o: Occurrence) => toneOf(o, new Set(), true);

  const cells: PublicSnapshot["cells"] = {};
  const maxP = Math.max(0, ...inp.periodsPerDay, ...inp.occs.map((o) => o.period));
  const slots = inp.dates.flatMap((d) => Array.from({ length: maxP }, (_, i) => [d, i + 1] as const));

  // 선생님: 공개 이름이 있는 재직 선생님만 목록에(이름 순)
  const shownTeachers = inp.teachers
    .filter((t) => t.active && (t.publicName ?? "").trim())
    .sort((a, b) => a.publicName!.localeCompare(b.publicName!, "ko", { numeric: true }));
  const teachers = shownTeachers.map((t, i) => ({ k: `t${i}`, label: t.publicName!.trim(), id: t.id }));
  for (const t of teachers) {
    const mine = inp.occs.filter((o) => o.teacherId === t.id && !o.eventOff);
    const gone = [...inp.ghosts.filter((g) => g.origTeacherId === t.id), ...inp.occs.filter((o) => o.origTeacherId === t.id && o.teacherId !== t.id && !o.moved)];
    const out: Record<string, PublicCell> = {};
    for (const [d, p] of slots) {
      const here = mine.filter((o) => o.date === d && o.period === p);
      const ev = evs(d, p, [...new Set(here.flatMap((o) => o.classIds))]);
      const trace = !here.length && gone.some((g) => g.date === d && g.period === p);
      if (!here.length && !ev && !trace) continue;
      // 선생님 보기에는 장소를 적지 않는다(반만)
      const chips: PublicChip[] = here.map((o) => {
        const chip: PublicChip = [tone(o), subject(o), lessonClasses(o) + (o.substituted && o.origTeacherId !== t.id && who(o.origTeacherId) ? ` · ${who(o.origTeacherId)} 대신` : ""), tagOf(o)];
        if (isFixedSet(o) && o.groupName) chip.push(setLetter(o.groupName));
        return chip;
      });
      out[`${d}|${p}`] = { ...(ev ? { ev } : {}), chips, ...(trace ? { trace } : {}) };
    }
    cells[t.k] = out;
  }

  // 학급
  const classes = [...inp.classes].sort((a, b) => a.grade - b.grade || a.number - b.number).map((c, i) => ({ k: `c${i}`, label: `${c.grade}-${c.number}`, grade: c.grade, id: c.id }));
  for (const c of classes) {
    const mine = inp.occs.filter((o) => o.classIds.includes(c.id) && !o.eventOff);
    const out: Record<string, PublicCell> = {};
    for (const [d, p] of slots) {
      const here = mine.filter((o) => o.date === d && o.period === p);
      const ev = evs(d, p, [c.id]);
      if (!here.length && !ev) continue;
      const chips: PublicChip[] = [];
      for (const g of groupBySet(here)) {
        const first = g.items[0];
        if (g.set && isFixedSet(first)) {
          // 세트수업(여러 반이 나뉘어 듣는 수업): 한 칸에 세트 이름(학년 뺀 "A세트")과 과목들
          chips.push([g.items.map(tone).find((x) => x !== "normal") ?? tone(first), shortSetName(g.set), [...new Set(g.items.map((o) => subject(o)))].join("·"), ""]);
        } else if (g.set) {
          // 코티칭(한 반을 여러 선생님이 함께)
          chips.push([tone(first), [...new Set(g.items.map((o) => subject(o)))].join("·"), g.items.map((o) => who(o.teacherId)).filter(Boolean).join("·"), "코티칭"]);
        } else {
          for (const o of g.items) {
            const teacher =
              o.status === "self_study" ? who(o.teacherId) : o.substituted ? join(who(o.teacherId) + (who(o.origTeacherId) ? ` (원래 ${who(o.origTeacherId)})` : "")) : who(o.teacherId);
            chips.push([tone(o), subject(o), join(teacher, room(o)), tagOf(o)]);
          }
        }
      }
      out[`${d}|${p}`] = { ...(ev ? { ev } : {}), chips };
    }
    cells[c.k] = out;
  }

  const plans: Record<string, string> = {};
  for (const d of inp.dates) {
    const wd = inp.dayPlan(d);
    if (wd) plans[d] = `${WD[wd]}요일 시간표`;
  }
  const snap: PublicSnapshot = {
    v: 1,
    title: SNAPSHOT_TITLE,
    at: inp.generatedAt,
    today: inp.today,
    dates: inp.dates,
    ppd: inp.periodsPerDay,
    times: Object.fromEntries(inp.periods.map((p) => [String(p.number), p.startTime])),
    plans,
    teachers: teachers.map(({ k, label }) => ({ k, label })),
    classes: classes.map(({ k, label, grade }) => ({ k, label, grade })),
    cells,
  };
  return scrubNames(snap, inp.teachers.map((t) => t.name));
}

/** 모든 글자에서 선생님 실명(두 글자 이상)을 지운다: 행사·과목·특별실 이름에 실명이 들어간 경우까지 */
export function scrubNames<T>(value: T, realNames: string[]): T {
  const names = [...new Set(realNames.map((n) => n.trim()).filter((n) => [...n].length >= 2))].sort((a, b) => b.length - a.length);
  if (!names.length) return value;
  const re = new RegExp(names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(re, "○○");
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}
