import type { ImportLesson } from "./teacherSheet";
import { josa } from "../josa";

/**
 * 가져온 시간표를 지금 기본 시간표와 맞춰 보고 바꿀 내용을 계산한다(DB 없는 순수 함수).
 *
 *  - 파일에 들어 있는 학급(scope)의 수업만 바꾼다. 다른 학급 수업은 그대로 둔다.
 *  - 같은 시간·과목·교사 수업은 학급을 합쳐 수업 하나로 본다.
 *  - 기존 수업과 시간·과목·교사가 같으면 그 수업을 그대로 쓴다 → 이미 확정된 변경·신청과 특별실이 유지된다.
 *  - 세트수업 이름은 파일에서 온 이름("3학년 A세트")을 쓰고, 없으면 기존 이름 → 새 이름 순으로 정한다.
 */
export type ExistingData = {
  teachers: { id: number; name: string; active: boolean }[];
  subjects: { id: number; name: string; shortName: string | null }[];
  classes: { id: number; grade: number; number: number }[];
  lessons: {
    id: number;
    weekday: number;
    period: number;
    subjectId: number;
    teacherId: number;
    roomId: number | null;
    groupName: string | null;
    displayClassId: number | null;
    classIds: number[];
  }[];
  periodsPerDay: number[];
  /** 특별실(앱 양식에 특별실이 적혀 있을 때 이름으로 맞춘다) */
  rooms?: { id: number; name: string }[];
};

/** 기존 항목은 "#id", 새로 만들 항목은 "+이름"(학급은 "+2-3", 과목은 "+엑셀 표기") */
export type Ref = string;

export type PlannedLesson = {
  /** 기존 수업이면 id */
  id: number | null;
  weekday: number;
  period: number;
  subject: Ref;
  teacher: Ref;
  roomId: number | null;
  /** 새로 만들 특별실 이름(있으면 roomId 대신 이것) */
  newRoom?: string | null;
  classes: Ref[];
  groupName: string | null;
  displayClass: Ref | null;
};

export type ImportPlan = {
  newTeachers: string[];
  /** 새로 만들 과목(엑셀 표기) */
  newSubjects: string[];
  newClasses: { grade: number; number: number }[];
  /** 새로 만들 특별실 */
  newRooms: string[];
  lessons: PlannedLesson[];
  /** 지울 기존 수업 id */
  deleteIds: number[];
  /** 파일에 들어 있는 학급 가운데 이미 있는 학급 id(이 학급들의 수업만 바꾼다) */
  scopeClassIds: number[];
  /** 학급·묶음·표시 반이 바뀌는 기존 수업 id */
  updateIds: number[];
  insertCount: number;
  keepCount: number;
  periodsPerDay: number[];
  errors: string[];
  warnings: string[];
  /** Ref 해석기(미리보기 표시용) */
  teacherRef: (name: string) => Ref;
  classRef: (key: string) => Ref;
};

const WD = ["", "월", "화", "수", "목", "금"];
const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** 과목 없는 세트수업("D")의 과목 이름 */
export const BARE_SET_SUBJECT = "세트수업";

/**
 * @param periodsPerDay 파일에 정해진 요일별 교시 수. 주면 그대로 쓰고, 없으면 지금 설정을 필요한 만큼만 늘린다.
 */
export function buildImportPlan(entries: ImportLesson[], scopeClasses: string[], ex: ExistingData, periodsPerDay?: number[]): ImportPlan {
  const errors: string[] = [];
  const warnings: string[] = [];

  /* 이름 → 기존 항목 */
  const teacherByName = new Map<string, { id: number; active: boolean }[]>();
  for (const t of ex.teachers) teacherByName.set(t.name.trim(), [...(teacherByName.get(t.name.trim()) ?? []), t]);
  // 과목: 엑셀 표기 = 짧은 이름 우선, 없으면 이름
  const subjectByLabel = new Map<string, number>();
  for (const s of ex.subjects) if (!subjectByLabel.has(s.name.trim())) subjectByLabel.set(s.name.trim(), s.id);
  for (const s of ex.subjects) if (s.shortName != null) subjectByLabel.set(s.shortName.trim(), s.id);
  if (!subjectByLabel.has("")) {
    const bare = ex.subjects.find((s) => s.name === BARE_SET_SUBJECT);
    if (bare) subjectByLabel.set("", bare.id);
  }
  const classByKey = new Map(ex.classes.map((c) => [`${c.grade}-${c.number}`, c.id]));
  const roomByName = new Map((ex.rooms ?? []).map((r) => [r.name.trim(), r.id]));
  const newRooms = new Set<string>();
  /** 파일의 특별실 → { roomId, newRoom }. undefined 면 파일에 특별실 칸이 없다(지금 그대로) */
  const roomOf = (name: string | null | undefined): { roomId: number | null; newRoom: string | null } | undefined => {
    if (name === undefined) return undefined;
    if (!name) return { roomId: null, newRoom: null };
    const id = roomByName.get(name.trim());
    if (id != null) return { roomId: id, newRoom: null };
    newRooms.add(name.trim());
    return { roomId: null, newRoom: name.trim() };
  };

  const newTeachers = new Set<string>();
  const newSubjects = new Set<string>();
  const newClasses = new Map<string, { grade: number; number: number }>();
  const dupWarned = new Set<string>();
  const teacherRef = (name: string): Ref => {
    const found = teacherByName.get(name);
    if (!found) {
      newTeachers.add(name);
      return `+${name}`;
    }
    if (found.length > 1 && !dupWarned.has(name)) {
      dupWarned.add(name);
      warnings.push(`같은 이름의 교사 "${name}"가 ${found.length}명이라 그중 ${found.some((t) => t.active) ? "재직 중인" : "첫"} 교사로 연결합니다.`);
    }
    return `#${(found.find((t) => t.active) ?? found[0]).id}`;
  };
  const subjectRef = (label: string): Ref => {
    const id = subjectByLabel.get(label);
    if (id != null) return `#${id}`;
    newSubjects.add(label);
    return `+${label}`;
  };
  const classRef = (key: string): Ref => {
    const id = classByKey.get(key);
    if (id != null) return `#${id}`;
    const [grade, number] = key.split("-").map(Number);
    newClasses.set(key, { grade, number });
    return `+${key}`;
  };

  const scope = new Set(scopeClasses.map(classRef));

  /* 파일 수업: 같은 시간·과목·교사 → 한 수업 */
  type FileLesson = { weekday: number; period: number; subject: Ref; teacher: Ref; classes: Set<Ref>; groupName: string | null; displayClass: Ref | null; room?: { roomId: number | null; newRoom: string | null } };
  const fileLessons = new Map<string, FileLesson>();
  for (const e of entries) {
    if (e.weekday < 1 || e.weekday > 5 || e.period < 1) continue;
    const subject = subjectRef(e.subject);
    const teacher = teacherRef(e.teacher);
    const key = `${e.weekday}|${e.period}|${subject}|${teacher}`;
    const fl = fileLessons.get(key) ?? { weekday: e.weekday, period: e.period, subject, teacher, classes: new Set<Ref>(), groupName: e.groupName, displayClass: e.displayClass ? classRef(e.displayClass) : null, room: roomOf(e.room) };
    e.classes.forEach((c) => fl.classes.add(classRef(c)));
    fileLessons.set(key, fl);
  }

  /* 기존 수업과 맞추기 */
  const lessons: (PlannedLesson & { hint?: string | null })[] = [];
  const deleteIds: number[] = [];
  const before = new Map<number, { classes: Ref[]; groupName: string | null; displayClass: Ref | null; roomId: number | null }>();
  const used = new Set<string>();
  for (const l of ex.lessons) {
    const classes = l.classIds.map((id) => `#${id}`);
    const displayClass = l.displayClassId != null ? `#${l.displayClassId}` : null;
    before.set(l.id, { classes, groupName: l.groupName, displayClass, roomId: l.roomId });
    const outside = classes.filter((c) => !scope.has(c));
    const key = `${l.weekday}|${l.period}|#${l.subjectId}|#${l.teacherId}`;
    const base = { id: l.id, weekday: l.weekday, period: l.period, subject: `#${l.subjectId}`, teacher: `#${l.teacherId}`, roomId: l.roomId, groupName: l.groupName, displayClass };
    const fl = fileLessons.get(key);
    if (fl && !used.has(key)) {
      used.add(key);
      lessons.push({ ...base, ...(fl.room ?? {}), classes: [...new Set([...outside, ...fl.classes])], hint: fl.groupName, displayClass: fl.displayClass ?? displayClass });
    } else if (outside.length === classes.length) {
      lessons.push({ ...base, classes });
    } else if (outside.length > 0) {
      lessons.push({ ...base, classes: outside });
    } else {
      deleteIds.push(l.id);
    }
  }
  for (const [key, fl] of fileLessons) {
    if (used.has(key)) continue;
    lessons.push({ id: null, weekday: fl.weekday, period: fl.period, subject: fl.subject, teacher: fl.teacher, roomId: null, ...(fl.room ?? {}), classes: [...fl.classes], groupName: null, hint: fl.groupName, displayClass: fl.displayClass });
  }

  /* 같은 시간 교사 겹침 */
  const bySlot = new Map<string, typeof lessons>();
  for (const l of lessons) bySlot.set(`${l.weekday}|${l.period}`, [...(bySlot.get(`${l.weekday}|${l.period}`) ?? []), l]);
  const teacherName = (ref: Ref) => (ref.startsWith("+") ? ref.slice(1) : (ex.teachers.find((t) => `#${t.id}` === ref)?.name ?? ref));
  const subjectName = (ref: Ref) => (ref.startsWith("+") ? ref.slice(1) : (ex.subjects.find((s) => `#${s.id}` === ref)?.name ?? ref)) || BARE_SET_SUBJECT;
  for (const list of bySlot.values()) {
    const byTeacher = new Map<Ref, PlannedLesson[]>();
    for (const l of list) byTeacher.set(l.teacher, [...(byTeacher.get(l.teacher) ?? []), l]);
    for (const [t, ls] of byTeacher) {
      if (ls.length > 1) errors.push(`${WD[ls[0].weekday]} ${ls[0].period}교시: ${teacherName(t)} 선생님 수업이 겹칩니다(${ls.map((l) => subjectName(l.subject)).join(", ")}).`);
    }
  }

  /* 세트수업 묶음 이름 */
  assignGroups(bySlot, before, (ref) => {
    if (ref.startsWith("+")) return Number(ref.slice(1).split("-")[0]);
    return ex.classes.find((c) => `#${c.id}` === ref)?.grade ?? 0;
  });

  const updateIds = lessons
    .filter((l) => l.id != null)
    .filter((l) => {
      const b = before.get(l.id!)!;
      return !sameSet(b.classes, l.classes) || b.groupName !== l.groupName || b.displayClass !== l.displayClass || b.roomId !== l.roomId || !!l.newRoom;
    })
    .map((l) => l.id!);

  /* 요일별 교시 수 */
  const need = [1, 2, 3, 4, 5].map((d) => Math.max(0, ...lessons.filter((l) => l.weekday === d).map((l) => l.period)));
  const finalPpd = periodsPerDay ? periodsPerDay.map((n, i) => Math.max(n, need[i])) : need.map((n, i) => Math.max(ex.periodsPerDay[i] ?? 0, n));
  finalPpd.forEach((n, i) => {
    const cur = ex.periodsPerDay[i] ?? 0;
    if (n !== cur) warnings.push(`${WD[i + 1]}요일 교시 수를 ${cur} → ${josa(String(n), "으로/로")} 바꿉니다.${n > cur ? " 관리 화면에서 교시 시간을 확인하세요." : " 없어지는 교시로 옮겨 둔 앞으로의 교체는 짝까지 함께 없어집니다."}`);
  });

  return {
    newTeachers: [...newTeachers].sort(),
    newSubjects: [...newSubjects].sort(),
    newClasses: [...newClasses.values()].sort((a, b) => a.grade - b.grade || a.number - b.number),
    newRooms: [...newRooms].sort((a, b) => a.localeCompare(b, "ko")),
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    lessons: lessons.map(({ hint, ...l }) => l),
    deleteIds,
    scopeClassIds: [...scope].filter((c) => c.startsWith("#")).map((c) => Number(c.slice(1))),
    updateIds,
    insertCount: lessons.filter((l) => l.id == null).length,
    keepCount: lessons.filter((l) => l.id != null).length - updateIds.length,
    periodsPerDay: finalPpd,
    errors,
    warnings,
    teacherRef,
    classRef,
  };
}

/**
 * 같은 시간에 학급을 함께 쓰는 수업끼리 덩어리를 만들고, 한 학급이 수업 2개 이상에 들어 있는 덩어리를 세트로 묶는다.
 * 파일에서 온 이름(hint)이 있으면 그것을 쓴다. 없으면 바뀌지 않은 덩어리는 기존 이름을 그대로 두고, 바뀐 덩어리는
 * 기존 이름 → "2학년 세트A" 같은 새 이름 순으로 붙인다.
 */
function assignGroups(
  bySlot: Map<string, (PlannedLesson & { hint?: string | null })[]>,
  before: Map<number, { classes: Ref[]; groupName: string | null }>,
  gradeOf: (ref: Ref) => number,
) {
  type L = PlannedLesson & { hint?: string | null };
  type Comp = { lessons: L[]; classes: Ref[] };
  const comps: Comp[] = [];
  for (const list of bySlot.values()) {
    const parent = list.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map<Ref, number>();
    list.forEach((l, i) => {
      for (const c of l.classes) {
        const o = owner.get(c);
        if (o == null) owner.set(c, i);
        else parent[find(i)] = find(o);
      }
    });
    const groups = new Map<number, L[]>();
    list.forEach((l, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), l]));
    for (const ls of groups.values()) comps.push({ lessons: ls, classes: [...new Set(ls.flatMap((l) => l.classes))].sort() });
  }

  const usedNames = new Set<string>();
  const pending: Comp[] = [];
  for (const comp of comps) {
    const isSet = comp.lessons.length > 1 && comp.lessons.reduce((n, l) => n + l.classes.length, 0) > comp.classes.length;
    const hint = comp.lessons.find((l) => l.hint)?.hint;
    if (hint) {
      // 파일에 이름이 있으면 그대로 쓴다. 다만 학급이 겹치지 않는 "함께수업"은 묶을 필요가 없다.
      for (const l of comp.lessons) {
        const name = l.hint ?? hint;
        l.groupName = isSet || /세트$/.test(name) ? name : null;
        if (l.groupName) usedNames.add(l.groupName);
      }
      continue;
    }
    const unchanged = comp.lessons.every((l) => {
      const b = l.id != null ? before.get(l.id) : undefined;
      return b && sameSet(b.classes, l.classes);
    });
    if (unchanged) {
      for (const l of comp.lessons) if (l.groupName) usedNames.add(l.groupName);
      continue;
    }
    if (!isSet) {
      for (const l of comp.lessons) l.groupName = null;
      continue;
    }
    pending.push(comp);
  }

  const bySignature = new Map<string, string>();
  const letterCount = new Map<string, number>();
  for (const comp of pending) {
    const sig = `${comp.classes.join(",")}|${[...new Set(comp.lessons.map((l) => l.subject))].sort().join(",")}`;
    let name = bySignature.get(sig);
    if (!name) {
      const counts = new Map<string, number>();
      for (const l of comp.lessons) if (l.groupName) counts.set(l.groupName, (counts.get(l.groupName) ?? 0) + 1);
      const existing = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (existing && ![...bySignature.values()].includes(existing)) name = existing;
      else {
        const grades = [...new Set(comp.classes.map(gradeOf))];
        const prefix = grades.length === 1 ? `${grades[0]}학년 세트` : "세트";
        let n = letterCount.get(prefix) ?? 0;
        do name = `${prefix}${letter(n++)}`;
        while (usedNames.has(name) || [...bySignature.values()].includes(name));
        letterCount.set(prefix, n);
      }
      bySignature.set(sig, name);
    }
    for (const l of comp.lessons) l.groupName = name;
  }
}

function letter(n: number): string {
  let s = "";
  n += 1;
  while (n > 0) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
