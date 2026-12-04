import type { Sheet } from "./xlsx";

/**
 * "전체 교사 시간표" 양식 해석.
 *
 *   번호 | 교사 | 월 1…7 | 화 1…7 | 수 | 목 | 금 1…6 | 시수 | 교사 | 담임 | 비고
 *   교사 한 명 = 3줄: ① 과목 ② 반(1-3) ③ 빈 줄
 *
 * 칸 읽는 규칙
 *  - "A세계사" + "3-2": 앞 영문 대문자 한 글자가 세트. 같은 시간·학년·세트 수업은 그 반들을 함께 맡는 세트수업
 *    ("3학년 A세트"). 글자만 있으면("D") 과목 없는 세트수업.
 *  - 같은 시간·같은 반에 세트가 아닌 수업이 둘 이상(코티칭 등)이면 함께 움직이는 묶음.
 *  - "동아"·"동아리": 반이 적혀 있으면 그 반 수업(담당 교사 있음), 반이 없으면 넣지 않고 경고.
 *  - "(녹)일본"처럼 괄호로 시작: 다른 학교 겸임 등 → 가져오지 않고 알린다.
 *  - 반이 없는 자율·진로: 담임 반 수업. 담임이 아니면 가져오지 않고 알린다.
 *  - "공강" + 반: 그 반을 맡는 수업으로 그대로 넣는다.
 */
export type ImportLesson = {
  weekday: number;
  period: number;
  /** 엑셀에 적힌 과목(세트 글자 뺀 것). 과목 없는 세트수업은 "" */
  subject: string;
  teacher: string;
  /** "2-3" */
  classes: string[];
  groupName: string | null;
  /** 엑셀 둘째 줄에 적힌 반 */
  displayClass: string | null;
  /** 특별실 이름(앱 양식만). 없으면(undefined) 지금 특별실을 그대로 둔다, null 은 특별실 없음 */
  room?: string | null;
};
export type ImportTeacher = {
  name: string;
  order: number;
  homeroom: string | null;
  note: string | null;
  hours: number | null;
  /** 교과(앱 양식만). 비어 있으면 지금 교과를 그대로 둔다 */
  department?: string | null;
  /** 교체 불가 시간(앱 양식만). undefined 면 지금 그대로, [] 면 모두 지움 */
  blocks?: { weekday: number; period: number }[];
  /** 교체 불가 시간 사유(예: 겸임) */
  blockLabel?: string | null;
};
export type TeacherSheetParse = {
  title: string | null;
  term: string | null;
  periodsPerDay: number[];
  teachers: ImportTeacher[];
  lessons: ImportLesson[];
  classes: string[];
  warnings: string[];
  /** 반영할 수 없는 문제(줄 번호와 함께). 앱 양식만 */
  errors?: string[];
  /** 확인해서 맞은 것(예: 점검표와 모두 일치) */
  checks?: string[];
  /** grid: 전체 교사 시간표(나이스 모양), list: 앱 양식(수업 한 줄씩) */
  format?: "grid" | "list";
  /** 과목 정식 이름 → 짧은 이름(앱 양식 [과목] 시트). 반영할 때 앱 과목의 짧은 이름으로 넣는다 */
  subjectShorts?: Record<string, string>;
};

export class TemplateError extends Error {}

const DAYS: Record<string, number> = { 월: 1, 화: 2, 수: 3, 목: 4, 금: 5 };
const CLASS_RE = /^(\d)\s*-\s*(\d{1,2})$/;
export const HOMEROOM_ACTIVITIES = new Set(["자율", "진로"]);
const CLUB = new Set(["동아", "동아리"]);
/** 시수 칸에 넣지 않는 활동 */
export const NOT_COUNTED = new Set(["자율", "진로", "공강", ...CLUB]);

/** 시수에 넣는 칸인가 */
export const countsAsHours = (label: string) => !NOT_COUNTED.has(label) && !label.startsWith("(");

export const normClass = (s: string | undefined | null): string | null => {
  const m = (s ?? "").trim().match(CLASS_RE);
  return m ? `${Number(m[1])}-${Number(m[2])}` : null;
};

/** "A세계사" → { set: "A", subject: "세계사" }, "D" → { set: "D", subject: "" }, "AI기초" → 세트 아님 */
export function splitSetLabel(label: string): { set: string | null; subject: string } {
  const m = label.match(/^([A-Z])(?![A-Za-z])\s*(.*)$/);
  return m ? { set: m[1], subject: m[2].trim() } : { set: null, subject: label };
}

const WD = ["", "월", "화", "수", "목", "금"];

export function parseTeacherSheet(sheet: Sheet): TeacherSheetParse {
  const rows = sheet.rows;
  const cell = (r: number, c: number) => (rows[r]?.[c] ?? "").trim();
  const warnings: string[] = [];

  // 요일 머리글 줄 + 바로 아래 교시 줄
  let header = -1;
  for (let r = 0; r < Math.min(rows.length, 15) && header < 0; r++) {
    const days = rows[r].filter((v) => DAYS[v.trim()] != null).length;
    if (days >= 5) header = r;
  }
  if (header < 0) throw new TemplateError("요일 머리글(월 화 수 목 금)이 있는 줄을 찾지 못했습니다. '전체 교사 시간표' 양식인지 확인해 주세요.");
  const headRow = rows[header];
  const findCol = (name: string, from = 0) => headRow.findIndex((v, i) => i >= from && v.trim() === name);
  const teacherCol = findCol("교사");
  if (teacherCol < 0) throw new TemplateError("머리글에서 '교사' 칸을 찾지 못했습니다.");
  const numberCol = findCol("번호");
  const hoursCol = findCol("시수");
  const homeroomCol = findCol("담임");
  const noteCol = findCol("비고");

  const slots = new Map<number, { weekday: number; period: number }>();
  let day = 0;
  for (let c = 0; c < Math.max(headRow.length, rows[header + 1]?.length ?? 0); c++) {
    const d = DAYS[(headRow[c] ?? "").trim()];
    if (d) day = d;
    if (c === hoursCol) day = 0;
    const p = Number(cell(header + 1, c));
    if (day && Number.isInteger(p) && p >= 1 && p <= 12 && cell(header + 1, c) !== "") slots.set(c, { weekday: day, period: p });
  }
  if (slots.size === 0) throw new TemplateError("교시 번호 줄(1 2 3 …)을 찾지 못했습니다.");
  const periodsPerDay = [1, 2, 3, 4, 5].map((d) => Math.max(0, ...[...slots.values()].filter((s) => s.weekday === d).map((s) => s.period)));

  // 교사 블록
  type Raw = { teacher: string; weekday: number; period: number; label: string; cls: string | null; rawCls: string; at: string };
  const raws: Raw[] = [];
  const teachers: ImportTeacher[] = [];
  const seen = new Map<string, ImportTeacher>();
  const colName = (c: number) => {
    let s = "";
    for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  };
  let lastTeacherRow = header + 1;
  for (let r = header + 2; r < rows.length; r++) {
    const name = cell(r, teacherCol);
    if (!name || name === "교사" || name === "계") continue;
    lastTeacherRow = r;
    // 아래쪽 집계표(COUNTIF 등)는 교사 이름 칸이 비어 있어 여기 오지 않는다.
    let t = seen.get(name);
    if (!t) {
      const hours = hoursCol >= 0 ? Number(cell(r, hoursCol)) : NaN;
      t = {
        name,
        order: numberCol >= 0 && Number(cell(r, numberCol)) ? Number(cell(r, numberCol)) : teachers.length + 1,
        homeroom: homeroomCol >= 0 ? normClass(cell(r, homeroomCol)) : null,
        note: noteCol >= 0 ? cell(r, noteCol) || null : null,
        hours: Number.isFinite(hours) && cell(r, hoursCol) !== "" ? hours : null,
      };
      if (homeroomCol >= 0 && cell(r, homeroomCol) && !t.homeroom) warnings.push(`${name}: 담임 칸 "${cell(r, homeroomCol)}"를 반으로 읽지 못했습니다.`);
      seen.set(name, t);
      teachers.push(t);
    } else {
      warnings.push(`${name} 선생님이 두 번 나와 한 사람으로 합칩니다(${r + 1}행).`);
    }
    for (const [c, s] of slots) {
      const label = cell(r, c);
      const rawCls = cell(r + 1, c);
      if (!label) {
        if (rawCls) warnings.push(`${name} ${WD[s.weekday]} ${s.period}교시(${colName(c)}${r + 2}): 과목 없이 반 "${rawCls}"만 있어 뺐습니다.`);
        continue;
      }
      raws.push({ teacher: name, ...s, label, cls: normClass(rawCls), rawCls, at: `${colName(c)}${r + 1}` });
    }
    r += 1; // 반 줄 건너뛰기(셋째 빈 줄은 다음 반복에서 이름이 없어 넘어간다)
  }

  const lessons: ImportLesson[] = [];
  /** 수업으로 넣지 않은 칸(겸임 등 괄호 칸, 반 없는 칸) */
  const skipped: string[] = [];
  let clubSkipped = 0;
  const setMembers = new Map<string, Set<string>>(); // 시간|학년|세트 → 반들
  const pendingSets: { raw: Raw; set: string; subject: string; grade: number }[] = [];

  for (const raw of raws) {
    const t = seen.get(raw.teacher)!;
    // 동아리: 반이 있으면 아래에서 일반 수업으로, 반이 없으면 넣지 않는다
    if (CLUB.has(raw.label) && !raw.cls) {
      clubSkipped++;
      continue;
    }
    if (raw.label.startsWith("(")) {
      skipped.push(`${raw.teacher} ${WD[raw.weekday]} ${raw.period}교시 '${raw.label}'`);
      continue;
    }
    if (!raw.cls) {
      if (raw.rawCls) {
        warnings.push(`${raw.teacher} ${WD[raw.weekday]} ${raw.period}교시(${raw.at}): 반 "${raw.rawCls}"를 알 수 없어 넣지 않습니다.`);
      } else if (HOMEROOM_ACTIVITIES.has(raw.label) && t.homeroom) {
        lessons.push({ weekday: raw.weekday, period: raw.period, subject: raw.label, teacher: raw.teacher, classes: [t.homeroom], groupName: null, displayClass: null });
        continue;
      }
      if (!raw.rawCls) skipped.push(`${raw.teacher} ${WD[raw.weekday]} ${raw.period}교시 '${raw.label}'`);
      continue;
    }
    const { set, subject } = splitSetLabel(raw.label);
    if (set) {
      const grade = Number(raw.cls.split("-")[0]);
      const key = `${raw.weekday}|${raw.period}|${grade}|${set}`;
      (setMembers.get(key) ?? setMembers.set(key, new Set()).get(key)!).add(raw.cls);
      pendingSets.push({ raw, set, subject, grade });
      continue;
    }
    lessons.push({ weekday: raw.weekday, period: raw.period, subject: raw.label, teacher: raw.teacher, classes: [raw.cls], groupName: null, displayClass: raw.cls });
  }

  for (const { raw, set, subject, grade } of pendingSets) {
    const members = [...setMembers.get(`${raw.weekday}|${raw.period}|${grade}|${set}`)!].sort(classOrder);
    lessons.push({ weekday: raw.weekday, period: raw.period, subject, teacher: raw.teacher, classes: members, groupName: `${grade}학년 ${set}세트`, displayClass: raw.cls });
  }

  // 같은 시간·같은 반에 세트 아닌 수업이 여럿: 함께 움직이는 묶음(코티칭 등)
  const bySlotClass = new Map<string, ImportLesson[]>();
  for (const l of lessons) {
    for (const c of l.classes) {
      const k = `${l.weekday}|${l.period}|${c}`;
      bySlotClass.set(k, [...(bySlotClass.get(k) ?? []), l]);
    }
  }
  for (const [k, ls] of bySlotClass) {
    if (ls.length < 2) continue;
    const [wd, p, c] = k.split("|");
    const sets = new Set(ls.map((l) => l.groupName).filter((g) => g && /세트$/.test(g)));
    const plain = ls.filter((l) => !l.groupName || !/세트$/.test(l.groupName));
    if (sets.size > 1 || (sets.size === 1 && plain.length > 0)) {
      warnings.push(`${c}반 ${WD[Number(wd)]} ${p}교시: 세트수업과 다른 수업이 겹칩니다(${ls.map((l) => l.subject || "세트").join(", ")}).`);
      continue;
    }
    if (plain.length >= 2) {
      const co = plain.some((l) => /코티칭/.test(l.subject));
      const name = `${c} ${co ? "코티칭" : "함께수업"}`;
      for (const l of plain) l.groupName = name;
      // '코티칭'만 적힌 칸은 짝 수업의 과목명 그대로(코티칭인 것은 시간표의 네모 "코"로 보인다)
      const partner = plain.find((l) => !/코티칭/.test(l.subject) && l.subject);
      if (partner) for (const l of plain) if (l.subject === "코티칭") l.subject = partner.subject;
    }
  }

  // 시수 검산: 공강·동아리·겸임(괄호)·자율·진로를 뺀 칸 수. 반이 적힌 자율·진로(3학년 진로 등)는 시수에 넣기도 하고
  // 빼기도 해서(같은 파일 안에서도 선생님마다 다름), 넣은 수·뺀 수 어느 쪽과 맞아도 맞는 것으로 본다
  const counted = new Map<string, number>();
  const extra = new Map<string, number>();
  for (const raw of raws) {
    if (countsAsHours(raw.label)) counted.set(raw.teacher, (counted.get(raw.teacher) ?? 0) + 1);
    else if (HOMEROOM_ACTIVITIES.has(raw.label) && raw.cls) extra.set(raw.teacher, (extra.get(raw.teacher) ?? 0) + 1);
  }
  const checks: string[] = [];
  let hoursAll = 0;
  let hoursOk = 0;
  for (const t of teachers) {
    if (t.hours == null) continue;
    hoursAll++;
    const n = counted.get(t.name) ?? 0;
    const e = extra.get(t.name) ?? 0;
    if (t.hours >= n && t.hours <= n + e) hoursOk++;
    else warnings.push(`${t.name}: 시수 칸은 ${t.hours}시간인데 시간표 칸을 세면 ${n}시간${e ? `(반이 적힌 자율·진로 ${e}칸을 넣으면 ${n + e}시간)` : ""}입니다. 빠지거나 잘못 적힌 칸이 없는지 확인하세요.`);
  }
  if (hoursAll && hoursOk === hoursAll) checks.push(`선생님 ${hoursAll}명의 시수 칸과 시간표 칸 수가 모두 맞습니다.`);

  if (clubSkipped) warnings.push(`반이 적히지 않은 '동아' 칸 ${clubSkipped}개는 넣지 않았습니다. 동아리를 수업으로 넣으려면 그 칸 아래 줄에 반을 적으세요.`);
  // "(겸)일본"처럼 괄호로 시작하는 칸 = 다른 학교 겸임 등 → 그 선생님의 교체 불가 시간으로
  const blocked = raws.filter((r) => r.label.startsWith("("));
  for (const t of teachers) {
    const mine = blocked.filter((r) => r.teacher === t.name);
    if (!mine.length) continue;
    const inner = mine[0].label.match(/^\(([^)]*)\)/)?.[1]?.trim() ?? "";
    t.blocks = [...new Map(mine.map((r) => [`${r.weekday}|${r.period}`, { weekday: r.weekday, period: r.period }])).values()];
    t.blockLabel = /겸/.test(inner) || /겸임/.test(t.note ?? "") ? "겸임" : inner.slice(0, 30) || null;
  }
  const blockedNames = [...new Set(blocked.map((r) => r.teacher))];
  if (blocked.length) warnings.push(`괄호로 시작하는 칸(겸임 등) ${blocked.length}개는 수업 대신 그 선생님의 교체 불가 시간으로 넣습니다(${blockedNames.join(", ")}). 바꿀 수는 있지만 경고가 나옵니다.`);
  const otherSkipped = skipped.filter((x) => !blocked.some((r) => x.startsWith(`${r.teacher} ${WD[r.weekday]} ${r.period}교시 '${r.label}'`)));
  if (otherSkipped.length) warnings.push(`반이 없는 칸 ${otherSkipped.length}개는 수업이 아니라서 넣지 않았습니다: ${otherSkipped.slice(0, 5).join(", ")}${otherSkipped.length > 5 ? " …" : ""}`);

  const classes = [...new Set([...lessons.flatMap((l) => l.classes), ...teachers.map((t) => t.homeroom).filter((x): x is string => !!x)])].sort(classOrder);

  // 점검표: 교사 칸 아래에 반마다 한 줄씩(학년 사이 빈 줄) '그 시간에 그 반이 적힌 칸 수'가 있다.
  // 읽은 칸과 하나하나 맞춰 보아, 칸을 잘못 읽었거나 빠뜨린 곳을 찾는다.
  const slotCols = [...slots.keys()].sort((a, b) => a - b);
  const numeric = (r: number) => slotCols.every((c) => /^\d?$/.test(cell(r, c))) && slotCols.some((c) => cell(r, c) !== "");
  const gridRows: number[] = [];
  for (let r = lastTeacherRow + 1; r < rows.length && gridRows.length < classes.length; r++) {
    if (numeric(r)) gridRows.push(r);
    else if (gridRows.length && slotCols.some((c) => cell(r, c) !== "")) break;
  }
  if (classes.length && gridRows.length === classes.length) {
    const cellCount = new Map<string, number>();
    for (const raw of raws) if (raw.cls) cellCount.set(`${raw.weekday}|${raw.period}|${raw.cls}`, (cellCount.get(`${raw.weekday}|${raw.period}|${raw.cls}`) ?? 0) + 1);
    const diffs: string[] = [];
    classes.forEach((c, i) => {
      for (const col of slotCols) {
        const s = slots.get(col)!;
        const want = Number(cell(gridRows[i], col) || 0);
        const got = cellCount.get(`${s.weekday}|${s.period}|${c}`) ?? 0;
        if (want !== got) diffs.push(`${c} ${WD[s.weekday]} ${s.period}교시(점검표 ${want}, 읽은 칸 ${got})`);
      }
    });
    if (diffs.length) warnings.push(`점검표(맨 아래 0·1·2 표)와 다른 곳 ${diffs.length}칸: ${diffs.slice(0, 8).join(", ")}${diffs.length > 8 ? " …" : ""}. 원본 파일의 그 칸을 확인해 주세요.`);
    else checks.push(`점검표(반 ${classes.length}개 × ${slotCols.length}시간)와 읽은 칸이 모두 일치합니다.`);
  }

  const firstText = (r: number) => rows[r]?.find((v) => v.trim())?.trim() ?? null;
  return {
    title: header > 0 ? firstText(0) : null,
    term: header > 1 ? firstText(1) : null,
    periodsPerDay,
    teachers,
    lessons: lessons.sort((a, b) => a.weekday - b.weekday || a.period - b.period),
    classes,
    warnings,
    checks,
  };
}

export function classOrder(a: string, b: string) {
  const [ag, an] = a.split("-").map(Number);
  const [bg, bn] = b.split("-").map(Number);
  return ag - bg || an - bn;
}
