import type { Names, Occurrence } from "./types";

/**
 * 세트수업(이동수업 묶음): 같은 묶음 이름(groupName)으로 같은 시간에 열리는 수업들.
 * 예) 3학년 선택C = 물리학Ⅱ·화학Ⅱ·지구과학Ⅰ 이 3-1·3-2·3-3 학생을 나눠 같은 시간에 수업.
 * 세트 수업은 시간을 옮기지 않는다(맞교환·순환 교체 불가). 대강·자습으로만 처리한다.
 */

/**
 * 시간을 옮기지 않는 세트수업인가: 여러 반이 나뉘어 듣는 묶음(예: 3학년 A세트).
 * 한 반 안의 코티칭·함께수업 묶음(groupName 은 있지만 반이 하나)은 함께 옮길 수 있으므로 아니다.
 */
export function isFixedSet(o: { groupName: string | null; classIds: number[] }): boolean {
  return !!o.groupName && o.classIds.length > 1;
}

/** o 와 같은 세트로 같은 시간에 열리는 수업들(o 포함). 세트가 아니면 [o] */
export function setMembersOf(occs: Occurrence[], o: Occurrence): Occurrence[] {
  if (!o.groupName) return [o];
  return occs.filter((x) => x.groupName === o.groupName && x.date === o.date && x.period === o.period);
}

/** 세트 구성 한 줄: "물리학Ⅱ(권준호) · 화학Ⅱ(송보람) · 지구과학Ⅰ(오하은) / 3-1, 3-2, 3-3" */
export function describeSet(members: Occurrence[], names: Names): string {
  const parts = members.map((x) => `${names.subject(x.subjectId)}(${names.teacher(x.teacherId)})`);
  const classes = [...new Set(members.flatMap((x) => x.classIds))];
  return `${parts.join(" · ")} / ${names.classes(classes)}`;
}

/** 같은 칸의 수업을 세트끼리 묶는다. 세트가 아닌 수업은 각자 한 덩어리. */
export function groupBySet<T extends { groupName: string | null }>(items: T[]): { set: string | null; items: T[] }[] {
  const out: { set: string | null; items: T[] }[] = [];
  for (const it of items) {
    const g = it.groupName ? out.find((x) => x.set === it.groupName) : undefined;
    if (g) g.items.push(it);
    else out.push({ set: it.groupName, items: [it] });
  }
  return out;
}

/** "2학년 선택A" · "2학년 A세트" → "A세트". 글자를 못 찾으면 학년만 뺀 이름 */
export function shortSetName(name: string): string {
  const letter = name.match(/([A-Z])\s*세트$/)?.[1] ?? name.match(/선택\s*([A-Z])$/)?.[1] ?? name.match(/세트\s*([A-Z])$/)?.[1];
  return letter ? `${letter}세트` : name.replace(/^\d학년\s*/, "");
}

/** 동그라미 표시에 쓸 세트 글자: "A세트" → "A". 글자가 없으면 이름 첫 글자 */
export function setLetter(name: string): string {
  const short = shortSetName(name);
  return short.match(/^([A-Z])세트$/)?.[1] ?? short.charAt(0);
}

/**
 * 선생님 시간표에 적을 반. 세트수업(여러 반)은 그 선생님이 들어가는 반(표시 반) 하나만.
 * 표시 반이 없으면 반을 줄줄이 적지 않고 세트 이름("2학년 A세트")을 적는다.
 */
export function teacherClassLabel(o: { classIds: number[]; groupName: string | null }, displayClassId: number | null | undefined, classes: (ids: number[]) => string): string {
  if (o.classIds.length > 1) {
    if (displayClassId != null && o.classIds.includes(displayClassId)) return classes([displayClassId]);
    if (o.groupName) return o.groupName;
  }
  return classes(o.classIds);
}
