import type { Sheet } from "./xlsx";
import type { ImportLesson, ImportTeacher, TeacherSheetParse } from "./teacherSheet";
import { BARE_SET_SUBJECT } from "./plan";
import { formatBlocks, parseBlockText } from "../timetable/blocks";
import { colName, type Cell, type CellStyle, type WriteSheet } from "./xlsxWrite";
import { AI_CHECKS, AI_CURRICULUM_RULES, AI_MISTAKES, AI_PROMPT, AI_RULES, AI_SOURCE_RULES, AI_STEPS } from "./aiGuide";
import { CURRICULUM_2022 } from "./curriculum2022";
import { josa } from "../josa";

/*
 * 앱 양식(시간표 가져오기용): 시트 네 장 + 숨긴 목록 시트.
 *  - 안내: 적는 법
 *  - 선생님: 한 줄에 한 분(순서·이름·교과·담임 반·메모)
 *  - 수업: 한 줄에 수업 하나(요일·교시·반·과목·선생님·세트·표시 반·특별실)
 *  - 설정: 학기, 요일별 교시 수
 *  - 목록(숨김): 고르기 목록 재료(교과·반·세트·특별실)
 * 사람이 다시 적기 쉽고, 앱이 짐작할 것이 없게(세트의 반·교과·과목 정식 이름을 모두 적는다) 만든다.
 */

export const LIST_SHEETS = { guide: "안내", ai: "AI에게 맡기기", teachers: "선생님", lessons: "수업", settings: "설정", subjects: "과목", curriculum: "교육과정 과목", lists: "목록" } as const;

const DAYS = ["월", "화", "수", "목", "금"];
const TEACHER_HEAD = ["순서", "이름", "교과", "담임 반", "교체 불가 시간", "교체 불가 사유", "시수(확인용)", "메모"];
const SUBJECT_HEAD = ["짧은 이름", "정식 이름", "확인 필요"];
/** 예전 양식의 [과목] 시트 첫 칸 이름(짧은 이름과 같은 뜻으로 읽는다) */
const OLD_SHORT_HEAD = "원본 표기";
/** 짧은 이름 길이 한도(앱 과목 표의 짧은 이름 칸) */
export const SHORT_NAME_MAX = 10;
const CURRICULUM_HEAD = ["교과(군)", "구분", "과목 정식 이름", "줄임말 예"];
/** 시수에 넣지 않는 수업(창체·공강): 시수(확인용)와 맞춰 볼 때 넣은 수·뺀 수 어느 쪽이든 맞으면 맞다 */
const NOT_HOURS = /^(자율|진로|동아|봉사|공강)/;
/** 선생님 칸이 비어 있으면 담임 수업으로 보는 창체(자율활동·동아리·진로활동, 줄임말 포함) */
const CREATIVE = /^(자율(·자치)?|동아리?|진로)(활동)?$/;
/** 수업 시트 선생님 칸에 이 말을 적으면 각 반 담임 선생님 수업이 된다 */
export const HOMEROOM_WORD = "담임";
/** 교체 불가 사유 고르기 목록의 기본값(지금 쓰는 사유와 함께) */
const DEFAULT_BLOCK_REASONS = ["겸임"];
const LESSON_HEAD = ["요일", "교시", "반", "과목", "선생님", "세트", "표시 반", "특별실"];
/** 고르기 목록을 붙여 둘 줄 수(이만큼은 새로 적어도 목록이 뜬다) */
const TEACHER_ROWS = 300;
const LESSON_ROWS = 3000;

/* ───────── 내려받기 ───────── */

export type ListExportInput = {
  term: string;
  periodsPerDay: number[];
  teachers: { name: string; department: string | null; homeroom: string | null; note: string | null; blocks?: { weekday: number; period: number; label: string | null }[] }[];
  lessons: { weekday: number; period: number; classes: string[]; subject: string; teacher: string; groupName: string | null; displayClass?: string | null; room: string | null }[];
  /** 과목 정식 이름 → 짧은 이름(앱에 적힌 것). [과목] 시트에 적는다 */
  subjectShort?: Record<string, string>;
  /** 고르기 목록 재료 */
  departments: string[];
  classes: string[];
  rooms: string[];
};

const text = (v: string | number | null | undefined, style: CellStyle = "box"): Cell => ({ v: v ?? "", style });
const classSort = (a: string, b: string) => {
  const [ag, an] = a.split("-").map(Number);
  const [bg, bn] = b.split("-").map(Number);
  return ag - bg || an - bn;
};

/* ───────── 칸 설명(안내 시트의 표와, 칸을 누르면 뜨는 말풍선에 같이 쓴다) ───────── */

type Field = { sheet: string; col: string; req: boolean; how: string; ex: string };
const FIELDS: Field[] = [
  { sheet: "선생님", col: "순서", req: false, how: "목록에 보일 순서. 숫자로 적습니다.", ex: "1" },
  { sheet: "선생님", col: "이름", req: true, how: "선생님 이름. 같은 이름이 둘이면 뒤에 구분 글자를 붙입니다.", ex: "김민준A" },
  { sheet: "선생님", col: "교과", req: true, how: "대강을 맡을 수 있는지 가리는 기준입니다(같은 교과 선생님끼리 대강). 비워 두면 앱에 적힌 교과를 그대로 둡니다.", ex: "국어" },
  { sheet: "선생님", col: "담임 반", req: false, how: "1-1처럼 적습니다. 담임이 아니면 비웁니다.", ex: "2-3" },
  { sheet: "선생님", col: "교체 불가 시간", req: false, how: "겸임처럼 매주 수업을 맡기 어려운 시간. 요일 뒤에 교시를 적습니다. 막지는 않고, 그 시간으로 바꾸면 경고가 나옵니다.", ex: "화5-7, 목5·6" },
  { sheet: "선생님", col: "교체 불가 사유", req: false, how: "목록에서 고르거나 직접 적습니다. 경고와 시간표에 함께 보이는 이름표입니다.", ex: "겸임" },
  { sheet: "선생님", col: "시수(확인용)", req: false, how: "주당 시수. 적어 두면 앱이 수업 시트의 줄 수와 맞춰 보고 빠진 줄을 알려 줍니다.", ex: "15" },
  { sheet: "선생님", col: "메모", req: false, how: "자유롭게 적습니다.", ex: "" },
  { sheet: "수업", col: "요일", req: true, how: "월·화·수·목·금 가운데 하나.", ex: "화" },
  { sheet: "수업", col: "교시", req: true, how: "숫자만 적습니다.", ex: "3" },
  { sheet: "수업", col: "반", req: true, how: "1-1처럼 적습니다. 여러 반이 함께 듣는 수업은 쉼표로 잇습니다. 담임 수업은 비워 둘 수 있습니다(선생님 칸 참고).", ex: "3-1, 3-2" },
  { sheet: "수업", col: "과목", req: true, how: "정식 이름으로 적습니다.", ex: "물리학Ⅰ" },
  {
    sheet: "수업",
    col: "선생님",
    req: true,
    how: `[선생님] 시트에 적은 이름. '${HOMEROOM_WORD}'이라고 적으면 각 반 담임 선생님 수업이 됩니다(반 칸을 비우면 담임이 있는 모든 반). 자율활동·동아리·진로활동은 비워 두어도 담임 수업입니다.`,
    ex: HOMEROOM_WORD,
  },
  { sheet: "수업", col: "세트", req: false, how: "같은 시간에 같은 반을 여러 선생님이 나눠 맡는 수업(선택과목 세트·코티칭)은 그 줄마다 같은 세트 이름을 적습니다.", ex: "3학년 A세트" },
  {
    sheet: "수업",
    col: "표시 반",
    req: false,
    how: "여러 반이 나뉘어 듣는 세트 수업에서 이 선생님이 실제로 들어가는 반 하나. 적으면 선생님 시간표에 그 반만 나오고, 비우면 세트 이름이 나옵니다. 반 칸에 적은 반 가운데 하나여야 합니다.",
    ex: "3-2",
  },
  { sheet: "수업", col: "특별실", req: false, how: "있으면 적고, 없으면 비웁니다.", ex: "과학실1" },
  { sheet: "설정", col: "학기", req: true, how: "학기 이름.", ex: "2026학년도 2학기" },
  { sheet: "설정", col: "교시 수", req: true, how: "요일마다 하루 교시 수(0~12). 수업 시트의 교시가 이 수를 넘으면 올릴 때 알려 줍니다.", ex: "7" },
  {
    sheet: "과목",
    col: "짧은 이름",
    req: false,
    how: `휴대폰 학교 밖 보기·교체 화면에 보일 줄인 이름(${SHORT_NAME_MAX}글자까지). 원본 시간표 엑셀에 잘려 적힌 이름이 있으면 그것을 적어도 됩니다. 비우면 앱에 있던 짧은 이름을 그대로 둡니다.`,
    ex: "확통",
  },
  { sheet: "과목", col: "정식 이름", req: false, how: "그 과목의 정식 이름([수업] 시트 과목 칸과 같게). 모르면 [교육과정 과목] 시트에서 찾습니다.", ex: "확률과 통계" },
  { sheet: "과목", col: "확인 필요", req: false, how: "정식 이름이 확실하지 않으면 O. 올릴 때 알려 줍니다(앱이 과목을 바꾸지는 않음).", ex: "O" },
];
const fieldOf = (sheet: string, col: string) => FIELDS.find((f) => f.sheet === sheet && f.col === col);

/** 시트 탭 색: 적는 시트는 코랄, 비워도 되는 시트는 옅은 코랄, 읽는 시트는 회색·파랑 */
const TAB = { write: "FF6F61", optional: "F0997B", read: "888780", ai: "378ADD" } as const;

/* ───────── 칸 너비·줄 높이 짐작(줄바꿈한 칸이 잘리지 않게 줄 높이를 정해 둔다) ───────── */

/** 엑셀 열 너비 단위로 본 글자 폭: 한글은 숫자 0의 약 1.8배 */
const textWidth = (s: string) => [...s].reduce((n, ch) => n + (ch.charCodeAt(0) >= 0x1100 ? 1.8 : 1), 0);
const lineCount = (s: string, width: number) => s.split("\n").reduce((n, part) => n + Math.max(1, Math.ceil(textWidth(part) / Math.max(4, (width - 2) * 0.82))), 0);
// 한글은 낱말 단위로 줄을 바꿔 짐작보다 한 줄 더 쓰기도 하므로, 세 줄 넘는 칸은 반 줄 더 둔다
const heightFor = (lines: number) => 16.5 + (lines - 1) * 14 + (lines >= 3 ? 7 : 0);
const WRAPS = new Set<CellStyle>(["wrap", "boxWrap", "note", "prompt"]);
const BORDERED = new Set<CellStyle>(["box", "head", "headReq", "headLeft", "boxText", "boxLeft", "boxWrap", "prompt"]);

/** 칸에 다 들어가면 가운데 정렬 칸, 넘치면 줄바꿈 칸(글자를 줄여 넣지 않게) */
const fitBox = (v: string, width: number): CellStyle => (textWidth(v) > width - 4 ? "boxWrap" : "box");
/** 숫자만인 예시는 숫자 칸으로(엑셀이 '텍스트로 저장된 숫자' 표시를 붙이지 않게) */
const num = (v: string): string | number => (/^\d+$/.test(v) ? Number(v) : v);

/** 머리글 + 거르기 단추(▼)가 들어가게 열 너비를 넓힌다 */
const fitHead = (head: string[], widths: Record<number, number>, filter = true) =>
  Object.fromEntries(head.map((h, i) => [i, Math.max(widths[i] ?? 8, Math.ceil(textWidth(h) + (filter ? 5 : 3)))]));

/** 글 위주 시트(안내·AI에게 맡기기)를 줄 단위로 쌓는다: 여러 칸에 걸친 칸은 합치고, 줄바꿈 칸은 줄 높이를 맞춘다 */
function sheetDoc(widths: number[]) {
  const rows: Cell[][] = [];
  const merges: string[] = [];
  const rowHeights: Record<number, number> = {};
  type Part = { v: string | number; style?: CellStyle; span?: number };
  const add = (parts: Part[], minHeight = 0) => {
    const r = rows.length;
    const row: Cell[] = [];
    let c = 0;
    let lines = 1;
    for (const x of parts) {
      const n = x.span ?? 1;
      const w = widths.slice(c, c + n).reduce((a, b) => a + b, 0);
      row.push(x.v === "" && !x.style ? null : { v: x.v, style: x.style });
      // 합친 칸도 테두리가 끝까지 그려지게 같은 서식의 빈 칸을 채운다
      for (let k = 1; k < n; k++) row.push(x.style && BORDERED.has(x.style) ? { v: "", style: x.style } : null);
      if (n > 1) merges.push(`${colName(c)}${r + 1}:${colName(c + n - 1)}${r + 1}`);
      if (x.style && WRAPS.has(x.style)) lines = Math.max(lines, lineCount(String(x.v), w));
      c += n;
    }
    rows.push(row);
    const h = Math.max(lines > 1 ? heightFor(lines) : 0, minHeight);
    if (h) rowHeights[r] = h;
  };
  const all = widths.length;
  return {
    rows,
    merges,
    rowHeights,
    colWidths: Object.fromEntries(widths.map((w, i) => [i, w])) as Record<number, number>,
    add,
    blank: () => void rows.push([]),
    /** 시트 폭 전체를 쓰는 한 줄 */
    line: (v: string, style: CellStyle = "wrap", minHeight = 0) => add([{ v, style, span: all }], minHeight),
    section: (v: string) => add([{ v, style: "section", span: all }], 26),
  };
}

/** 머리줄 칸마다 '누르면 뜨는 적는 법'(고르기 목록이 있는 칸은 그 목록에 붙인다) */
function withPrompts(sheet: string, head: string[], rows: number, lists: { col: number; list: string }[]): NonNullable<WriteSheet["validations"]> {
  return head.flatMap((h, c) => {
    const f = fieldOf(sheet, h);
    const list = lists.find((l) => l.col === c)?.list;
    if (!f && !list) return [];
    return [
      {
        sqref: `${colName(c)}2:${colName(c)}${rows}`,
        list,
        promptTitle: f ? `${h}${f.req ? " (꼭 적기)" : ""}` : undefined,
        prompt: f ? `${f.how}${f.ex ? ` 예: ${f.ex}` : ""}` : undefined,
      },
    ];
  });
}

export function buildListWorkbook(input: ListExportInput): WriteSheet[] {
  /* 안내: 순서 · 칸별 적는 법 · 알아 둘 것 */
  const g = sheetDoc([10, 16, 8, 64, 24]);
  g.line("시간표 가져오기 양식 — 적는 법", "title", 30);
  g.line(
    "관리 › 시간표 양식 가져오기에 올리는 파일입니다. 적는 시트는 [선생님]·[수업]·[설정]·[과목] 네 장입니다. 과목 정식 이름은 [교육과정 과목] 시트에서 찾을 수 있습니다. 다른 프로그램에서 짠 시간표를 AI로 옮기려면 [AI에게 맡기기] 시트를 보세요.",
    "note",
  );
  g.blank();
  g.add([{ v: "꼭 적을 칸", style: "headReq", span: 2 }, { v: "" }, { v: "머리칸이 이 색이면 꼭 적습니다.", style: "note", span: 2 }], 20);
  g.add([{ v: "비워도 되는 칸", style: "head", span: 2 }, { v: "" }, { v: "칸을 누르면 적는 법이 말풍선으로 나옵니다.", style: "note", span: 2 }], 20);
  g.blank();
  g.section("순서");
  g.add([{ v: "단계", style: "head" }, { v: "할 일", style: "headLeft", span: 4 }], 22);
  [
    "[선생님] 시트에 모든 선생님을 한 줄에 한 분씩 적습니다.",
    "[수업] 시트에 수업 하나를 한 줄에 적습니다. 요일·교시·선생님·세트는 칸을 누르면 고르기 목록이 나옵니다.",
    "[설정] 시트에 학기와 요일별 교시 수를 적습니다.",
    "관리 › 시간표 양식 가져오기에 올립니다. 올려서 확인하기를 누르면 문제를 줄 번호로 알려 주니(예: 수업 시트 23번째 줄), 엑셀에서 그 줄을 고쳐 다시 올립니다.",
  ].forEach((v, i) => g.add([{ v: i + 1, style: "box" }, { v, style: "boxWrap", span: 4 }], 21));
  g.blank();
  g.section("칸별 적는 법");
  g.add([{ v: "시트", style: "head" }, { v: "칸", style: "head" }, { v: "꼭", style: "head" }, { v: "적는 법", style: "headLeft" }, { v: "예", style: "head" }], 22);
  for (const f of FIELDS) g.add([{ v: f.sheet, style: "box" }, { v: f.col, style: "box" }, { v: f.req ? "●" : "", style: "box" }, { v: f.how, style: "boxWrap" }, { v: num(f.ex), style: fitBox(f.ex, 24) }], 21);
  g.blank();
  g.section("알아 둘 것");
  [
    "· 시트 이름과 맨 위 머리줄(요일·교시·반…)은 바꾸지 마세요. 줄 순서는 마음대로 정렬해도 됩니다.",
    "· 담임 수업인데 부담임이나 다른 선생님이 맡는 반이 있으면, 그 반만 한 줄 더 적으세요(반·선생님 칸을 채워서). 그 반은 따로 적은 선생님으로 바뀝니다.",
    "· [과목] 시트에는 과목마다 짧은 이름을 적습니다(예: 확률과 통계 → 확통). 휴대폰 학교 밖 보기와 교체 화면에 짧은 이름이 나옵니다. 비워 두어도 됩니다.",
    "· [교육과정 과목] 시트는 2022 개정 교육과정(교육부 고시 제2022-33호) 고등학교 과목 이름 목록입니다. 읽기만 하는 시트이고, 줄임말 예는 학교마다 다를 수 있습니다.",
  ].forEach((v) => g.line(v));
  const guide: WriteSheet = { name: LIST_SHEETS.guide, rows: g.rows, merges: g.merges, colWidths: g.colWidths, rowHeights: g.rowHeights, portrait: true, tabColor: TAB.read };

  /* 선생님 */
  const headOf = (sheet: string) => (h: string) => text(h, fieldOf(sheet, h)?.req ? "headReq" : "head");
  const teachers: WriteSheet = {
    name: LIST_SHEETS.teachers,
    rows: [
      TEACHER_HEAD.map(headOf("선생님")),
      ...input.teachers.map((t, i) => {
        const blocks = t.blocks?.length ? formatBlocks(t.blocks) : "";
        const reason = t.blocks?.find((b) => b.label)?.label ?? "";
        const hours = input.lessons.filter((l) => l.teacher === t.name && !NOT_HOURS.test(l.subject)).length;
        return [text(i + 1), text(t.name, "boxLeft"), text(t.department), text(t.homeroom, "boxText"), text(blocks), text(reason), text(hours || ""), text(t.note, "boxLeft")];
      }),
    ],
    colWidths: fitHead(TEACHER_HEAD, { 0: 7, 1: 14, 2: 12, 3: 10, 4: 20, 5: 14, 6: 12, 7: 36 }),
    // 담임 반: 엑셀이 1-1 을 날짜로 바꾸지 않게 텍스트 칸
    colStyles: { 3: "text" },
    rowHeights: { 0: 24 },
    freezeRows: 1,
    autoFilter: `A1:H${Math.max(2, input.teachers.length + 1)}`,
    validations: withPrompts("선생님", TEACHER_HEAD, TEACHER_ROWS, [
      { col: 2, list: `'${LIST_SHEETS.lists}'!$A$2:$A$200` },
      { col: 3, list: `'${LIST_SHEETS.lists}'!$B$2:$B$300` },
      { col: 5, list: `'${LIST_SHEETS.lists}'!$E$2:$E$100` },
    ]),
    portrait: true,
    tabColor: TAB.write,
  };

  // 같은 요일·교시·과목을 반마다 그 반 담임이 맡는 수업(자율·동아리 등)은 선생님 칸 '담임' 한 줄로 묶는다
  const homeroomTeacher = new Map(input.teachers.filter((t) => t.homeroom).map((t) => [t.homeroom!, t.name]));
  const allHomerooms = [...homeroomTeacher.keys()].sort(classSort);
  const isHomeroomLesson = (l: ListExportInput["lessons"][number]) => l.classes.length === 1 && !l.groupName && !l.room && homeroomTeacher.get(l.classes[0]) === l.teacher;
  const homeroomGroups = new Map<string, ListExportInput["lessons"]>();
  for (const l of input.lessons) if (isHomeroomLesson(l)) homeroomGroups.set(`${l.weekday}|${l.period}|${l.subject}`, [...(homeroomGroups.get(`${l.weekday}|${l.period}|${l.subject}`) ?? []), l]);
  const merged: ListExportInput["lessons"] = [];
  const mergedAway = new Set<ListExportInput["lessons"][number]>();
  for (const group of homeroomGroups.values()) {
    if (group.length < 2) continue;
    const cls = group.map((l) => l.classes[0]).sort(classSort);
    // 담임이 있는 모든 반이면 반 칸을 비우고, 일부 반이면 그 반들을 적는다
    merged.push({ ...group[0], classes: cls.join() === allHomerooms.join() ? [] : cls, teacher: HOMEROOM_WORD });
    group.forEach((l) => mergedAway.add(l));
  }
  const lessonRows = [...input.lessons.filter((l) => !mergedAway.has(l)), ...merged].sort(
    (a, b) => a.weekday - b.weekday || a.period - b.period || classSort(a.classes[0] ?? "9-99", b.classes[0] ?? "9-99") || (a.groupName ?? "").localeCompare(b.groupName ?? "", "ko") || a.teacher.localeCompare(b.teacher, "ko"),
  );
  const maxPeriod = Math.max(1, ...input.periodsPerDay);
  const lessons: WriteSheet = {
    name: LIST_SHEETS.lessons,
    rows: [
      LESSON_HEAD.map(headOf("수업")),
      ...lessonRows.map((l) => [
        text(DAYS[l.weekday - 1]),
        text(l.period),
        text([...l.classes].sort(classSort).join(", "), "boxText"),
        text(l.subject, "boxLeft"),
        text(l.teacher, "boxLeft"),
        text(l.groupName, "boxLeft"),
        text(l.classes.length > 1 ? l.displayClass : null, "boxText"),
        text(l.room, "boxLeft"),
      ]),
    ],
    colWidths: fitHead(LESSON_HEAD, { 0: 7, 1: 7, 2: 18, 3: 22, 4: 12, 5: 16, 6: 9, 7: 12 }),
    // 반·표시 반: 엑셀이 2-1 을 2월 1일로 바꾸지 않게 텍스트 칸
    colStyles: { 2: "text", 6: "text" },
    rowHeights: { 0: 24 },
    freezeRows: 1,
    autoFilter: `A1:H${Math.max(2, lessonRows.length + 1)}`,
    // 고르기 목록은 고르기 편하게 보여 주기만 한다(아무 값이나 적을 수 있고, 틀리면 올릴 때 줄 번호로 알린다)
    validations: withPrompts("수업", LESSON_HEAD, LESSON_ROWS, [
      { col: 0, list: `"${DAYS.join(",")}"` },
      { col: 1, list: `"${Array.from({ length: maxPeriod }, (_, i) => i + 1).join(",")}"` },
      // 목록에서 고르거나 직접 적기(선생님 시트에 없는 이름은 올릴 때 줄 번호로 알려 준다)
      { col: 4, list: `'${LIST_SHEETS.teachers}'!$B$2:$B$${TEACHER_ROWS}` },
      { col: 5, list: `'${LIST_SHEETS.lists}'!$C$2:$C$400` },
      { col: 6, list: `'${LIST_SHEETS.lists}'!$B$2:$B$300` },
      { col: 7, list: `'${LIST_SHEETS.lists}'!$D$2:$D$200` },
    ]),
    tabColor: TAB.write,
  };

  /* 설정: 학기 한 줄, 요일 머리줄 + 교시 수 한 줄(읽을 때는 '학기' 칸과 월~금 머리줄 바로 아래 줄을 찾는다) */
  const term = fieldOf("설정", "학기")!;
  const periods = fieldOf("설정", "교시 수")!;
  const settingNotes = [`학기: ${term.how} 예: ${term.ex}`, `교시 수: ${periods.how}`];
  const settings: WriteSheet = {
    name: LIST_SHEETS.settings,
    rows: [
      [text("항목", "head"), text("값", "headReq")],
      [text("학기", "boxLeft"), text(input.term, "boxLeft")],
      [],
      [text("요일", "head"), ...DAYS.map((d) => text(d, "headReq"))],
      [text("교시 수", "boxLeft"), ...input.periodsPerDay.map((n) => text(n))],
      [],
      [{ v: settingNotes[0], style: "note" }],
      [{ v: settingNotes[1], style: "note" }],
    ],
    colWidths: { 0: 12, 1: 20, 2: 8, 3: 8, 4: 8, 5: 8 },
    merges: ["A7:F7", "A8:F8"],
    rowHeights: { 0: 22, 3: 22, 6: heightFor(lineCount(settingNotes[0], 64)), 7: heightFor(lineCount(settingNotes[1], 64)) },
    validations: [
      { sqref: "B2", promptTitle: "학기 (꼭 적기)", prompt: `${term.how} 예: ${term.ex}` },
      { sqref: "B5:F5", promptTitle: "교시 수 (꼭 적기)", prompt: periods.how },
    ],
    portrait: true,
    tabColor: TAB.write,
  };

  const sets = [...new Set(input.lessons.map((l) => l.groupName).filter((g): g is string => !!g))].sort((a, b) => a.localeCompare(b, "ko"));
  const reasons = [...new Set([...DEFAULT_BLOCK_REASONS, ...input.teachers.flatMap((t) => (t.blocks ?? []).map((b) => b.label).filter((x): x is string => !!x))])];
  const columns = [input.departments, [...input.classes].sort(classSort), sets, input.rooms, reasons];
  const height = Math.max(...columns.map((c) => c.length));
  const lists: WriteSheet = {
    name: LIST_SHEETS.lists,
    hidden: true,
    rows: [["교과", "반", "세트", "특별실", "교체 불가 사유"].map((h) => text(h, "head")), ...Array.from({ length: height }, (_, r) => columns.map((c) => (c[r] != null ? text(c[r], "plain") : null)))],
  };

  /* AI에게 맡기기 */
  const a = sheetDoc([12, 16, 64, 20]);
  a.line("AI에게 맡기기 — 다른 프로그램에서 짠 시간표를 이 양식으로 옮길 때", "title", 30);
  a.blank();
  AI_STEPS.forEach((v) => a.line(v));
  a.blank();
  a.add([{ v: "프롬프트 (아래 파란색 칸을 위에서 아래까지 한꺼번에 선택해 복사)", style: "headLeft", span: 4 }], 22);
  AI_PROMPT.forEach((v) => a.line(v, "prompt", 20));
  a.blank();
  a.section("규칙표");
  a.add([{ v: "시트", style: "head" }, { v: "열", style: "head" }, { v: "적는 법", style: "headLeft" }, { v: "예", style: "head" }], 22);
  AI_RULES.forEach((r) => a.add([{ v: r[0], style: "box" }, { v: r[1], style: fitBox(r[1], 16) }, { v: r[2], style: "boxWrap" }, { v: num(r[3]), style: fitBox(r[3], 20) }], 21));
  a.blank();
  a.section("원본 읽는 법 (선생님마다 과목 줄·반 줄로 된 '전체 교사 시간표' 모양 기준)");
  AI_SOURCE_RULES.forEach((v) => a.line(`· ${v}`));
  a.blank();
  a.section("편제표 쓰는 법 (교육과정 편제표를 함께 올렸을 때)");
  AI_CURRICULUM_RULES.forEach((v) => a.line(`· ${v}`));
  a.blank();
  a.section("자주 틀리는 것");
  AI_MISTAKES.forEach((v) => a.line(`· ${v}`));
  a.blank();
  a.section("점검 목록 (AI가 끝내기 전에 확인)");
  AI_CHECKS.forEach((v) => a.line(v));
  const ai: WriteSheet = { name: LIST_SHEETS.ai, rows: a.rows, merges: a.merges, colWidths: a.colWidths, rowHeights: a.rowHeights, portrait: true, tabColor: TAB.ai };

  /* 과목: 짧은 이름 ↔ 정식 이름(비워 두어도 됨) */
  const used = [...new Set(input.lessons.map((l) => l.subject).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  const subjectNote = [
    "과목마다 짧은 이름을 적습니다. 휴대폰 학교 밖 보기·교체 화면에 짧은 이름이 나옵니다.",
    `짧은 이름은 ${SHORT_NAME_MAX}글자까지. 비우면 앱에 있던 짧은 이름을 그대로 둡니다.`,
    "정식 이름은 [교육과정 과목] 시트에서 찾을 수 있습니다. 확실하지 않으면 '확인 필요'에 O를 적으세요.",
    "비워 두어도 됩니다.",
  ];
  const noteAt = (r: number): Cell[] => (subjectNote[r] ? [null, { v: subjectNote[r], style: "note" }] : []);
  const subjects: WriteSheet = {
    name: LIST_SHEETS.subjects,
    rows: [
      [...SUBJECT_HEAD.map(headOf("과목")), ...noteAt(0)],
      ...Array.from({ length: Math.max(used.length, subjectNote.length - 1) }, (_, i): Cell[] => {
        const s = used[i];
        return [...(s != null ? [text(input.subjectShort?.[s] ?? "", "boxLeft"), text(s, "boxLeft"), text("")] : [null, null, null]), ...noteAt(i + 1)];
      }),
    ],
    colWidths: { ...fitHead(SUBJECT_HEAD, { 0: 16, 1: 28, 2: 10 }, false), 3: 3, 4: 70 },
    rowHeights: { 0: 22 },
    freezeRows: 1,
    validations: withPrompts("과목", SUBJECT_HEAD, 500, [{ col: 2, list: `"O"` }]),
    portrait: true,
    tabColor: TAB.optional,
  };

  /* 교육과정 과목: 2022 개정 고등학교 과목 이름(읽기만) */
  const curriculum: WriteSheet = {
    name: LIST_SHEETS.curriculum,
    rows: [
      CURRICULUM_HEAD.map((h) => text(h, "head")),
      ...CURRICULUM_2022.map((x): Cell[] => [text(x.group, "boxLeft"), text(x.kind, "box"), text(x.name, "boxLeft"), text(x.short ?? "", "box")]),
      [],
      [{ v: "2022 개정 교육과정 총론(교육부 고시 제2022-33호)의 고등학교 과목입니다. 특목고 선택은 과학·체육·예술 계열 학교 과목입니다.", style: "note" }],
      [{ v: "줄임말 예는 흔히 쓰는 것만 적었고 학교마다 다를 수 있습니다. 이 시트는 올릴 때 읽지 않습니다.", style: "note" }],
    ],
    colWidths: fitHead(CURRICULUM_HEAD, { 0: 18, 1: 12, 2: 28, 3: 12 }),
    rowHeights: { 0: 22 },
    freezeRows: 1,
    autoFilter: `A1:D${CURRICULUM_2022.length + 1}`,
    portrait: true,
    tabColor: TAB.read,
  };
  return [guide, ai, teachers, lessons, settings, subjects, curriculum, lists];
}

/* ───────── 올리기 ───────── */

/** 앱 양식인지: '수업' 시트 머리줄에 요일·교시·반·과목·선생님이 있으면 */
export function isListWorkbook(sheets: Sheet[]): boolean {
  const s = sheets.find((x) => x.name.trim() === LIST_SHEETS.lessons);
  return !!s && headerRow(s, ["요일", "교시", "반", "과목", "선생님"]) != null;
}

/** 머리줄 찾기(위 10줄 안): 이름 → 열 번호 */
function headerRow(sheet: Sheet, need: string[]): { row: number; col: Map<string, number> } | null {
  for (let r = 0; r < Math.min(10, sheet.rows.length); r++) {
    const col = new Map<string, number>();
    (sheet.rows[r] ?? []).forEach((v, c) => {
      const k = v.replace(/\s+/g, "");
      if (k && !col.has(k)) col.set(k, c);
    });
    if (need.every((n) => col.has(n.replace(/\s+/g, "")))) return { row: r, col };
  }
  return null;
}

/** "1-01" "1 - 1" → "1-1". 틀린 모양이면 null.
 * 엑셀이 2-1 을 날짜(2월 1일)로 바꿔 저장한 칸은 날짜 일련번호(예: 46054)로 읽히므로 월-일로 되돌린다 */
export function classKey(raw: string): string | null {
  // "1학년 1반" "1학년1반" "1-1반" 도 받는다(AI가 흔히 이렇게 적음)
  const s = raw.trim().replace(/^(\d)\s*학년\s*-?\s*(\d{1,2})\s*반$/, "$1-$2").replace(/^(\d\s*-\s*\d{1,2})\s*반$/, "$1");
  const m = s.match(/^(\d)\s*-\s*(\d{1,2})$/);
  if (m) return `${Number(m[1])}-${Number(m[2])}`;
  if (/^\d{5}(\.0+)?$/.test(s)) {
    // 엑셀 날짜: 1899-12-30 부터 센 날 수
    const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5);
    const [mo, day] = [d.getUTCMonth() + 1, d.getUTCDate()];
    if (mo <= 6 && day <= 30) return `${mo}-${day}`;
  }
  return null;
}

export function parseListWorkbook(sheets: Sheet[]): TeacherSheetParse {
  const errors: string[] = [];
  const warnings: string[] = [];
  const byName = (n: string) => sheets.find((s) => s.name.trim() === n);

  /* 설정 */
  let term: string | null = null;
  let periodsPerDay = [7, 7, 7, 7, 7];
  const ss = byName(LIST_SHEETS.settings);
  if (ss) {
    for (let r = 0; r < ss.rows.length; r++) {
      const row = ss.rows[r] ?? [];
      if ((row[0] ?? "").trim() === "학기") term = (row[1] ?? "").trim() || null;
      const dayCols = DAYS.map((d) => row.findIndex((v) => v.trim() === d || v.trim() === `${d}요일`));
      if (dayCols.every((c) => c >= 0)) {
        const next = ss.rows[r + 1] ?? [];
        const nums = dayCols.map((c) => Number((next[c] ?? "").trim()));
        if (nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 12)) periodsPerDay = nums;
        else errors.push(`설정 시트 ${r + 2}번째 줄: 요일별 교시 수는 0~12 숫자로 적어 주세요.`);
      }
    }
  } else warnings.push(`'${LIST_SHEETS.settings}' 시트가 없어 요일별 교시 수는 수업에 맞춰 정합니다.`);

  /* 선생님 */
  const ts = byName(LIST_SHEETS.teachers);
  const th = ts ? headerRow(ts, ["이름"]) : null;
  if (!ts || !th) errors.push(`'${LIST_SHEETS.teachers}' 시트(머리줄에 '이름')를 찾지 못했습니다.`);
  const teachers: ImportTeacher[] = [];
  const teacherRow = new Map<string, number>();
  const teacherHours = new Map<string, number>();
  if (ts && th) {
    const get = (r: number, h: string) => {
      const c = th.col.get(h.replace(/\s+/g, ""));
      return c == null ? "" : (ts.rows[r]?.[c] ?? "").trim();
    };
    for (let r = th.row + 1; r < ts.rows.length; r++) {
      const name = get(r, "이름");
      if (!name) continue;
      const line = `선생님 시트 ${r + 1}번째 줄`;
      if (name.length > 50) {
        errors.push(`${line}: 이름이 너무 깁니다.`);
        continue;
      }
      if (teacherRow.has(name)) {
        errors.push(`${line}: '${name}' 선생님이 ${teacherRow.get(name)}번째 줄에도 있습니다. 다른 분이면 이름 뒤에 구분 글자를 붙여 주세요(예: 김민준A).`);
        continue;
      }
      teacherRow.set(name, r + 1);
      const hoursRaw = get(r, "시수(확인용)") || get(r, "시수");
      if (hoursRaw && Number.isFinite(Number(hoursRaw))) teacherHours.set(name, Number(hoursRaw));
      const hr = get(r, "담임반") || get(r, "담임");
      const homeroom = hr ? classKey(hr) : null;
      if (hr && !homeroom) errors.push(`${line}: 담임 반 ${josa(`'${hr}'`, "은/는")} 1-1처럼 적어 주세요.`);
      const order = Number(get(r, "순서"));
      // 교체 불가 시간 + 사유(옆 칸). 예전 양식처럼 시간 칸 끝 괄호에 적은 사유도 받는다: "화5-7 (겸임)"
      // 시간 칸이 없는 옛 양식이면 지금 그대로
      let blocks: { weekday: number; period: number }[] | undefined;
      let blockLabel: string | null = null;
      if (th.col.has("교체불가시간")) {
        const raw = get(r, "교체불가시간");
        const m = raw.match(/^(.*?)\s*[(（]([^()（）]*)[)）]\s*$/);
        blockLabel = (get(r, "교체불가사유") || (m ? m[2].trim() : "")).slice(0, 30) || null;
        const parsed = parseBlockText(m ? m[1] : raw, periodsPerDay);
        if (parsed.error) errors.push(`${line}: 교체 불가 시간 ${parsed.error}`);
        blocks = parsed.error ? undefined : parsed.slots;
      }
      teachers.push({
        name,
        order: Number.isFinite(order) && order > 0 ? order : teachers.length + 1,
        homeroom,
        note: get(r, "메모").slice(0, 500) || null,
        hours: null,
        department: get(r, "교과").replace(/\s+/g, "").slice(0, 50) || null,
        ...(blocks !== undefined ? { blocks, blockLabel } : {}),
      });
    }
    if (!teachers.length) errors.push(`'${LIST_SHEETS.teachers}' 시트에 선생님이 없습니다.`);
  }

  /* 수업 */
  const ls = byName(LIST_SHEETS.lessons)!;
  const lh = headerRow(ls, ["요일", "교시", "반", "과목", "선생님"])!;
  // 머리줄 이름은 빈칸을 뺀 채로 찾는다("표시 반" → "표시반")
  const has = (h: string) => lh.col.has(h.replace(/\s+/g, ""));
  const get = (r: number, h: string) => {
    const c = lh.col.get(h.replace(/\s+/g, ""));
    return c == null ? "" : (ls.rows[r]?.[c] ?? "").trim();
  };
  /** auto: '담임'·빈 선생님 칸으로 반마다 담임 수업을 만든 줄(같은 시간·반에 따로 적은 줄이 있으면 그 줄이 이긴다) */
  type Row = ImportLesson & { line: number; auto?: boolean };
  /** 선생님 칸이 비어 담임 수업으로 넣은 창체 줄 번호 */
  const autoHomeroomLines: number[] = [];
  const checks: string[] = [];
  const rows: Row[] = [];
  const homeroomOf = new Map<string, string>();
  for (const t of teachers) if (t.homeroom && !homeroomOf.has(t.homeroom)) homeroomOf.set(t.homeroom, t.name);
  for (let r = lh.row + 1; r < ls.rows.length; r++) {
    const cells = LESSON_HEAD.map((h) => get(r, h));
    if (cells.every((v) => !v)) continue;
    const line = `수업 시트 ${r + 1}번째 줄`;
    const bad: string[] = [];
    const dayRaw = get(r, "요일").replace(/요일$/, "");
    const weekday = DAYS.indexOf(dayRaw) + 1;
    if (!weekday) bad.push(`요일 ${josa(`'${get(r, "요일")}'`, "은/는")} 월~금 가운데 하나로 적어 주세요`);
    const period = Number(get(r, "교시").replace(/교시$/, "").trim());
    if (!Number.isInteger(period) || period < 1 || period > 12) bad.push(`교시 ${josa(`'${get(r, "교시")}'`, "은/는")} 1~12 숫자로 적어 주세요`);
    else if (weekday && period > periodsPerDay[weekday - 1]) bad.push(`${DAYS[weekday - 1]}요일은 ${periodsPerDay[weekday - 1]}교시까지입니다(설정 시트의 교시 수를 늘리거나 교시를 고치세요)`);
    const classRaw = get(r, "반");
    const parts = classRaw.split(/[,，、/]+/).map((x) => x.trim()).filter(Boolean);
    const classes = [...new Set(parts.map(classKey))];
    const teacher = get(r, "선생님").replace(/\s+/g, " ").trim();
    // 선생님 칸 '담임' = 각 반 담임 선생님 수업(반을 비우면 담임이 있는 모든 반).
    // 자율활동·동아리·진로활동은 선생님 칸이 비어 있어도 담임 수업으로 본다(부담임 등이 맡으면 그 반만 따로 적어 고친다)
    const subjectText = get(r, "과목").trim();
    const creativeBlank = !teacher && CREATIVE.test(subjectText.replace(/\s+/g, ""));
    const byHomeroom = teacher.replace(/\s+/g, "") === HOMEROOM_WORD || creativeBlank;
    if (!parts.length && !byHomeroom) bad.push("반을 적어 주세요(모든 반의 담임 수업이면 선생님 칸에 '담임')");
    else if (classes.includes(null)) bad.push(`반 ${josa(`'${classRaw}'`, "은/는")} 1-1처럼, 여러 반은 쉼표로 이어 적어 주세요`);
    if (!teacher && !creativeBlank) bad.push("선생님을 적어 주세요");
    else if (!byHomeroom && ts && th && !teacherRow.has(teacher)) bad.push(`선생님 시트에 없는 이름 '${teacher}'`);
    const groupName = (lh.col.has("세트") ? get(r, "세트") : "").slice(0, 50) || null;
    // 표시 반: 세트 수업에서 이 선생님이 들어가는 반. 칸이 없거나 비면 null(앱에 있던 값을 그대로 둔다)
    const displayRaw = has("표시 반") ? get(r, "표시 반") : "";
    const displayClass = displayRaw ? classKey(displayRaw) : null;
    if (displayRaw && !displayClass) bad.push(`표시 반 ${josa(`'${displayRaw}'`, "은/는")} 1-1처럼 반 하나만 적어 주세요`);
    else if (displayClass && !classes.includes(displayClass)) bad.push(`표시 반 ${josa(`'${displayRaw}'`, "은/는")} 반 칸에 적은 반 가운데 하나여야 합니다`);
    let subject = get(r, "과목").slice(0, 50);
    if (!subject) {
      if (groupName) subject = BARE_SET_SUBJECT;
      else bad.push("과목을 적어 주세요");
    }
    if (bad.length) {
      errors.push(`${line}: ${bad.join(", ")}.`);
      continue;
    }
    const cls = classes as string[];
    if (byHomeroom) {
      // 반마다 그 반 담임 선생님 수업 한 개씩
      const want = cls.length ? cls : [...homeroomOf.keys()].sort(classSort);
      const missing = want.filter((c) => !homeroomOf.has(c));
      if (missing.length) warnings.push(`${line}: 담임이 정해지지 않은 반(${missing.join(", ")})은 넣지 않았습니다. 선생님 시트의 '담임 반' 칸을 확인하세요.`);
      if (!want.length) errors.push(`${line}: 선생님 시트에 담임 반이 적힌 선생님이 없어 '담임' 수업을 넣을 수 없습니다.`);
      if (creativeBlank && want.length) autoHomeroomLines.push(r + 1);
      for (const c of want.filter((x) => homeroomOf.has(x))) {
        rows.push({
          auto: true,
          line: r + 1,
          weekday,
          period,
          subject: subject === BARE_SET_SUBJECT ? "" : subject,
          teacher: homeroomOf.get(c)!,
          classes: [c],
          groupName: null,
          displayClass: null,
          room: lh.col.has("특별실") ? get(r, "특별실").slice(0, 50) || null : undefined,
        });
      }
      continue;
    }
    rows.push({
      line: r + 1,
      weekday,
      period,
      subject: subject === BARE_SET_SUBJECT ? "" : subject,
      teacher,
      classes: cls,
      groupName,
      // 표시 반: 여러 반 수업에만 의미가 있다. 비워 두면 null(지금 값을 그대로 둔다)
      displayClass: cls.length > 1 ? displayClass : null,
      room: lh.col.has("특별실") ? get(r, "특별실").slice(0, 50) || null : undefined,
    });
  }
  if (!rows.length && !errors.some((e) => e.startsWith("수업 시트"))) errors.push("수업 시트에 수업이 없습니다.");

  // 담임 수업으로 만든 줄은, 같은 요일·교시·반에 따로 적은 줄이 있으면 빠진다(부담임·다른 선생님이 맡는 반)
  const explicit = new Set(rows.filter((r) => !r.auto).flatMap((r) => r.classes.map((c) => `${r.weekday}|${r.period}|${c}`)));
  const replaced: string[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.auto && explicit.has(`${r.weekday}|${r.period}|${r.classes[0]}`)) {
      replaced.push(`${DAYS[r.weekday - 1]} ${r.period}교시 ${r.classes[0]}`);
      rows.splice(i, 1);
    }
  }
  if (autoHomeroomLines.length)
    warnings.push(
      `수업 시트 ${autoHomeroomLines.join("·")}번째 줄: 선생님 칸이 비어 있는 자율활동·동아리·진로활동은 각 반 담임 선생님 수업으로 넣었습니다. 부담임이나 다른 선생님이 맡는 반이 있으면, 그 반만 한 줄 더 적어(반·선생님 칸을 채워) 고치세요. 그 반은 따로 적은 선생님으로 바뀝니다.`,
    );
  if (replaced.length) checks.push(`담임 수업 대신 따로 적은 선생님으로 넣은 반 ${replaced.length}곳: ${replaced.slice(0, 6).join(", ")}${replaced.length > 6 ? " …" : ""}`);

  /* 과목 시트: 정식 이름마다 짧은 이름(앱 과목의 짧은 이름으로 넣는다), AI가 '확인 필요'로 표시한 과목 */
  const subjectShorts: Record<string, string> = {};
  const sub = byName(LIST_SHEETS.subjects);
  const shh = sub ? headerRow(sub, ["정식 이름"]) : null;
  if (sub && shh) {
    // 예전 양식은 첫 칸 이름이 '원본 표기'(같은 뜻)
    const shortHead = shh.col.has("짧은이름") ? "짧은 이름" : OLD_SHORT_HEAD;
    const at2 = (r: number, h: string) => {
      const c = shh.col.get(h.replace(/\s+/g, ""));
      return c == null ? "" : (sub.rows[r]?.[c] ?? "").trim();
    };
    const doubt: string[] = [];
    const tooLong: string[] = [];
    for (let r = shh.row + 1; r < sub.rows.length; r++) {
      const short = at2(r, shortHead).replace(/\s+/g, " ");
      const full = at2(r, "정식 이름").replace(/\s+/g, " ").slice(0, 50);
      if (at2(r, "확인 필요")) doubt.push(`${short || "?"} → ${full || "?"}`);
      if (!short || !full) continue;
      if ([...short].length > SHORT_NAME_MAX) tooLong.push(`${r + 1}번째 줄 '${short}'`);
      else subjectShorts[full] = short;
    }
    if (doubt.length) warnings.push(`과목 시트에 '확인 필요' ${doubt.length}개: ${doubt.slice(0, 10).join(", ")}${doubt.length > 10 ? " …" : ""}. 정식 이름이 맞는지 확인하세요.`);
    if (tooLong.length) warnings.push(`과목 시트 ${tooLong.join(", ")}: 짧은 이름은 ${SHORT_NAME_MAX}글자까지라 넣지 않았습니다.`);
    // 수업 시트 과목 칸에 짧은 이름을 적었으면 정식 이름으로 바꾼다(그 짧은 이름이 다른 과목의 정식 이름이 아닐 때)
    const fullOf = new Map<string, string>();
    for (const [full, short] of Object.entries(subjectShorts)) if (short !== full && !(short in subjectShorts)) fullOf.set(short, full);
    const swapped = new Set<string>();
    for (const row of rows) {
      const full = fullOf.get(row.subject);
      if (full) {
        swapped.add(`${row.subject} → ${full}`);
        row.subject = full;
      }
    }
    if (swapped.size) checks.push(`수업 시트에 짧은 이름으로 적힌 과목을 과목 시트의 정식 이름으로 읽었습니다: ${[...swapped].slice(0, 8).join(", ")}${swapped.size > 8 ? " …" : ""}`);
    const nShort = Object.keys(subjectShorts).length;
    if (nShort) checks.push(`과목 시트의 짧은 이름 ${nShort}개를 앱 과목에 넣습니다(휴대폰 학교 밖 보기·교체 화면에 쓰임).`);
  }

  /* 시수(확인용)와 수업 줄 수: 빠지거나 더 들어간 줄을 찾는다. 창체·공강은 넣은 수·뺀 수 어느 쪽이든 맞으면 맞다 */
  if (teacherHours.size) {
    let ok = 0;
    for (const [name, h] of teacherHours) {
      const mine = rows.filter((r) => r.teacher === name);
      const n = mine.filter((r) => !NOT_HOURS.test(r.subject)).length;
      const e = mine.length - n;
      if (h >= n && h <= n + e) ok++;
      else warnings.push(`선생님 시트 ${teacherRow.get(name)}번째 줄: ${name} 선생님 시수(확인용)는 ${h}시간인데 수업 시트 줄은 ${n}개${e ? `(창체·공강 ${e}줄을 넣으면 ${n + e}개)` : ""}입니다. 빠지거나 더 들어간 줄이 없는지 확인하세요.`);
    }
    if (ok === teacherHours.size) checks.push(`선생님 ${ok}명의 시수(확인용)와 수업 줄 수가 모두 맞습니다.`);
  }


  /* 같은 시간 겹침(줄 번호로 알린다) */
  const at = (r: Row) => `${DAYS[r.weekday - 1]} ${r.period}교시`;
  const slotTeacher = new Map<string, Row[]>();
  const slotClass = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.weekday}|${r.period}|${r.teacher}`;
    slotTeacher.set(k, [...(slotTeacher.get(k) ?? []), r]);
    for (const c of r.classes) {
      const kc = `${r.weekday}|${r.period}|${c}`;
      slotClass.set(kc, [...(slotClass.get(kc) ?? []), r]);
    }
  }
  for (const list of slotTeacher.values()) {
    // 같은 선생님·같은 과목이면 한 수업(반을 합친다). 과목이 다르면 겹침
    if (new Set(list.map((r) => r.subject)).size > 1)
      errors.push(`수업 시트 ${list.map((r) => r.line).join("·")}번째 줄: ${at(list[0])}에 ${list[0].teacher} 선생님 수업이 겹칩니다(${[...new Set(list.map((r) => r.subject || BARE_SET_SUBJECT))].join(", ")}).`);
  }
  const reported = new Set<string>();
  for (const [k, list] of slotClass) {
    if (list.length < 2) continue;
    const sets = new Set(list.map((r) => r.groupName));
    if (sets.size === 1 && list[0].groupName) continue;
    const lines = list.map((r) => r.line).join("·");
    if (reported.has(lines)) continue;
    reported.add(lines);
    const cls = k.split("|")[2];
    errors.push(`수업 시트 ${lines}번째 줄: ${at(list[0])} ${cls} 수업이 ${list.length}개입니다. 나눠 맡는 수업(세트·코티칭)이면 세트 칸에 같은 이름을 적어 주세요.`);
  }

  const classes = [...new Set([...rows.flatMap((r) => r.classes), ...teachers.map((t) => t.homeroom).filter((x): x is string => !!x)])].sort(classSort);
  return {
    title: "시간표 가져오기 양식",
    term,
    periodsPerDay,
    teachers,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    lessons: rows.map(({ line, ...l }) => l),
    classes,
    warnings,
    errors,
    format: "list",
    checks,
    subjectShorts,
  };
}
