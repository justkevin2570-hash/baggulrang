import { countsAsHours, HOMEROOM_ACTIVITIES } from "./teacherSheet";
import { colName, type Cell, type CellStyle, type WriteSheet } from "./xlsxWrite";

/**
 * 기본 시간표 → "전체 교사 시간표" 양식(가져오기와 같은 모양). 다시 올리면 같은 시간표가 된다.
 */
export type ExportInput = {
  term: string;
  periodsPerDay: number[];
  teachers: { id: number; name: string; homeroom: string | null; note: string | null; blocks?: { weekday: number; period: number; label: string | null }[] }[];
  lessons: {
    teacherId: number;
    weekday: number;
    period: number;
    subject: string;
    groupName: string | null;
    classes: string[];
    displayClass: string | null;
  }[];
  classes: string[];
};

const DAYS = ["월", "화", "수", "목", "금"];
const FIRST = 2; // C열

export const setLetterOf = (groupName: string | null) => groupName?.match(/^\d학년 ([A-Z])세트$/)?.[1] ?? "";

export function buildTeacherSheet(input: ExportInput): WriteSheet {
  const slots: { weekday: number; period: number }[] = [];
  input.periodsPerDay.forEach((n, i) => {
    for (let p = 1; p <= n; p++) slots.push({ weekday: i + 1, period: p });
  });
  const col = new Map(slots.map((s, i) => [`${s.weekday}|${s.period}`, FIRST + i]));
  const hoursCol = FIRST + slots.length;
  const lastCol = hoursCol + 3;
  const width = lastCol + 1;
  const blank = (): Cell[] => Array.from({ length: width }, () => null);
  // 요일이 시작하는 칸과 시수 칸은 왼쪽에 굵은 선: 요일 경계가 한눈에 보이게
  const dayStart = new Set([...input.periodsPerDay.flatMap((n, i) => (n ? [col.get(`${i + 1}|1`)!] : [])), hoursCol]);
  const at = (c: number, base: "box" | "head" | "gap"): CellStyle => (dayStart.has(c) ? (`${base}Day` as CellStyle) : base);
  const box = (v: string | number, c = 0): Cell => ({ v, style: at(c, "box") });
  const lineOf = (base: "box" | "head" | "gap"): Cell[] => blank().map((_, c) => ({ v: "", style: at(c, base) }));
  const rows: Cell[][] = [];
  const merges: string[] = [];
  const rowHeights: Record<number, number> = {};

  // 제목·학기(학기는 둘째 줄 첫 칸: 다시 올릴 때 여기서 읽는다) + 고치는 법 한 줄
  rows.push(blank(), blank());
  rows[0][0] = { v: "전체 교사 시간표", style: "title" };
  rows[1][0] = { v: input.term };
  rows[1][FIRST + 1] = {
    v: "선생님 한 분이 세 줄(과목 · 반 · 빈 줄)입니다. 고친 뒤 관리 › 시간표 양식 가져오기에 그대로 올리면 됩니다. 맨 아래 반별 검산표에서 수업이 겹친 칸(빨강)을 찾을 수 있습니다.",
    style: "noteLine",
  };
  merges.push(`A1:${colName(lastCol)}1`, `A2:${colName(FIRST)}2`);
  rowHeights[0] = 28;

  // 머리글 2줄
  const h1 = lineOf("head");
  const h2 = lineOf("head");
  h1[0] = { v: "번호", style: "head" };
  h1[1] = { v: "교사", style: "head" };
  input.periodsPerDay.forEach((n, i) => {
    if (!n) return;
    const start = col.get(`${i + 1}|1`)!;
    h1[start] = { v: DAYS[i], style: "headDay" };
    merges.push(`${colName(start)}3:${colName(start + n - 1)}3`);
    // 교시는 숫자 칸(엑셀이 '텍스트로 저장된 숫자' 표시를 붙이지 않게)
    for (let p = 1; p <= n; p++) h2[start + p - 1] = { v: p, style: at(start + p - 1, "head") };
  });
  ["시수", "교사", "담임", "비고"].forEach((v, i) => (h1[hoursCol + i] = { v, style: at(hoursCol + i, "head") }));
  rowHeights[2] = 20;
  rowHeights[3] = 18;
  for (const c of [0, 1, hoursCol, hoursCol + 1, hoursCol + 2, hoursCol + 3]) merges.push(`${colName(c)}3:${colName(c)}4`);
  rows.push(h1, h2);

  // 코티칭 묶음: 앱에는 과목명만 있으므로, 엑셀에는 원본 시간표 엑셀처럼 첫 선생님만 과목명·나머지는 '코티칭'으로 적는다
  // (다시 가져오면 '코티칭' 칸을 보고 코티칭 묶음으로 읽고 과목명을 짝 수업 것으로 되돌린다)
  const order = new Map(input.teachers.map((t, i) => [t.id, i]));
  const coFirst = new Map<string, number>();
  for (const l of input.lessons) {
    if (!l.groupName?.endsWith(" 코티칭")) continue;
    const k = `${l.groupName}|${l.weekday}|${l.period}`;
    const cur = coFirst.get(k);
    if (cur == null || (order.get(l.teacherId) ?? 1e9) < (order.get(cur) ?? 1e9)) coFirst.set(k, l.teacherId);
  }
  const coLabel = (l: ExportInput["lessons"][number]) =>
    l.groupName?.endsWith(" 코티칭") && coFirst.get(`${l.groupName}|${l.weekday}|${l.period}`) !== l.teacherId ? "코티칭" : l.subject;

  // 교사마다 3줄
  input.teachers.forEach((t, i) => {
    const r1 = lineOf("box");
    const r2 = lineOf("box");
    // 셋째 줄은 선생님 사이를 가르는 얇은 회색 띠(번호·교사·시수 칸은 세 줄을 합친다)
    const r3 = lineOf("gap");
    let hours = 0;
    const put = (weekday: number, period: number, label: string, cls: string) => {
      const c = col.get(`${weekday}|${period}`);
      if (c == null) return;
      const prev = r1[c]!.v;
      r1[c] = box(prev ? `${prev}/${label}` : label, c);
      if (cls) r2[c] = box(r2[c]!.v ? `${r2[c]!.v}/${cls}` : cls, c);
      if (countsAsHours(label)) hours++;
    };
    for (const l of input.lessons.filter((x) => x.teacherId === t.id)) {
      const label = `${setLetterOf(l.groupName)}${coLabel(l)}`;
      // 담임 반 자율·진로는 반 칸을 비운다(가져올 때 담임 반으로 읽음)
      const homeroomActivity = HOMEROOM_ACTIVITIES.has(l.subject) && l.classes.length === 1 && l.classes[0] === t.homeroom && !l.displayClass;
      put(l.weekday, l.period, label, homeroomActivity ? "" : (l.displayClass ?? l.classes[0] ?? ""));
    }
    // 교체 불가 시간(겸임 등)은 원본 시간표 엑셀처럼 괄호 칸으로: "(겸임)". 다시 가져오면 교체 불가 시간으로 읽는다
    for (const b of t.blocks ?? []) {
      const c = col.get(`${b.weekday}|${b.period}`);
      if (c != null && !r1[c]!.v) r1[c] = box(`(${b.label || "교체불가"})`, c);
    }
    const top = rows.length + 1;
    r1[0] = box(i + 1);
    r1[1] = box(t.name);
    r1[hoursCol] = box(hours, hoursCol);
    r1[hoursCol + 1] = box(t.name);
    r1[hoursCol + 2] = box(t.homeroom ?? "");
    r1[hoursCol + 3] = box(t.note ?? "");
    // 합친 칸(번호·교사·시수…)은 세 줄 모두 테두리가 이어지게
    for (const c of [0, 1, hoursCol, hoursCol + 1, hoursCol + 2, hoursCol + 3]) {
      r2[c] = box("", c);
      r3[c] = box("", c);
    }
    rowHeights[top - 1] = 18;
    rowHeights[top] = 18;
    rowHeights[top + 1] = 6;
    for (const c of [0, 1, hoursCol, hoursCol + 1, hoursCol + 2, hoursCol + 3]) merges.push(`${colName(c)}${top}:${colName(c)}${top + 2}`);
    rows.push(r1, r2, r3);
  });

  // 반별 검산표: 칸마다 그 반 수업 수(1이어야 정상, 세트수업은 반마다 1). 2 이상은 빨강, 0은 흐리게.
  // 머리 줄은 글자가 A열에만 있어 다시 올릴 때 검산표 찾기에 걸리지 않는다
  const lastTeacherRow = rows.length;
  const highlights: NonNullable<WriteSheet["highlights"]> = [];
  rows.push(blank());
  if (input.classes.length) {
    const head = blank();
    head[0] = {
      v: "반별 검산 — 칸마다 그 반이 적힌 수업 수입니다. 1이 정상, 0은 빈 시간입니다. 2 이상(빨강)은 그 시간 그 반 수업이 둘 이상인 칸으로, 코티칭이 아니면 겹친 것입니다(세트수업은 반마다 1).",
      style: "noteLine",
    };
    rows.push(head);
    const countTop = rows.length + 1;
    for (const cls of input.classes) {
      const r = blank();
      r[0] = { v: cls, style: "head" };
      r[1] = { v: "", style: "head" };
      merges.push(`A${rows.length + 1}:B${rows.length + 1}`);
      slots.forEach((_, i) => {
        const c = colName(FIRST + i);
        r[FIRST + i] = { v: `COUNTIF(${c}$5:${c}$${lastTeacherRow},"${cls}")`, formula: true, style: at(FIRST + i, "box") };
      });
      rows.push(r);
    }
    highlights.push({ sqref: `${colName(FIRST)}${countTop}:${colName(hoursCol - 1)}${rows.length}`, warnAbove: 1, dimZero: true });
    const r = blank();
    r[0] = { v: "계", style: "head" };
    r[1] = { v: "", style: "head" };
    merges.push(`A${rows.length + 1}:B${rows.length + 1}`);
    slots.forEach((_, i) => {
      const c = colName(FIRST + i);
      r[FIRST + i] = { v: `SUM(${c}${countTop}:${c}${rows.length})`, formula: true, style: at(FIRST + i, "head") };
    });
    rows.push(r);
  }

  // 교시 칸은 과목 이름(줄임말 4~5자)이 줄지 않고 읽히는 너비
  const colWidths: Record<number, number> = { 0: 4.5, 1: 8.5, [hoursCol]: 4.5, [hoursCol + 1]: 8.5, [hoursCol + 2]: 6, [hoursCol + 3]: 14 };
  slots.forEach((_, i) => (colWidths[FIRST + i] = 7));
  return {
    name: "전체 교사 시간표",
    rows,
    merges,
    colWidths,
    rowHeights,
    highlights,
    freezeRows: 4,
    freezeCols: 2,
    printTitleRows: [3, 4],
    tabColor: "FF6F61",
  };
}

/** 학기 표기: 3~8월 1학기, 그 밖은 2학기(1·2월은 전년도) */
export function termLabel(today: string): string {
  const [y, m] = today.split("-").map(Number);
  if (m >= 3 && m <= 7) return `${y}학년도 1학기`;
  return `${m <= 2 ? y - 1 : y}학년도 2학기`;
}
