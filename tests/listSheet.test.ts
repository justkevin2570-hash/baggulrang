import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readXlsx, type Sheet } from "@/lib/import/xlsx";
import { writeXlsx } from "@/lib/import/xlsxWrite";
import { buildListWorkbook, classKey, isListWorkbook, parseListWorkbook, type ListExportInput } from "@/lib/import/listSheet";
import { buildImportPlan, type ExistingData } from "@/lib/import/plan";

const input = (): ListExportInput => ({
  term: "2027학년도 1학기",
  periodsPerDay: [7, 7, 7, 7, 6],
  teachers: [
    { name: "서진우", department: "국어", homeroom: "1-1", note: null },
    { name: "홍길동", department: "사회", homeroom: null, note: "부장" },
    { name: "김하나", department: "일본어", homeroom: null, note: "겸임" },
  ],
  lessons: [
    { weekday: 1, period: 1, classes: ["1-1"], subject: "공통국어", teacher: "서진우", groupName: null, room: null },
    { weekday: 1, period: 7, classes: ["3-1", "3-2"], subject: "세계사", teacher: "홍길동", groupName: "3학년 A세트", room: null },
    { weekday: 1, period: 7, classes: ["3-1", "3-2"], subject: "일본어", teacher: "김하나", groupName: "3학년 A세트", room: "어학실" },
    { weekday: 5, period: 6, classes: ["1-1"], subject: "문학", teacher: "서진우", groupName: null, room: null },
  ],
  departments: ["국어", "사회", "일본어"],
  classes: ["1-1", "3-1", "3-2"],
  rooms: ["어학실"],
});

const roundTrip = (i = input()) => readXlsx(writeXlsx(buildListWorkbook(i)));

/** 수업 시트 줄을 바꿔 끼운 통합 문서 */
function withLessons(rows: string[][]): Sheet[] {
  const sheets = roundTrip();
  const s = sheets.find((x) => x.name === "수업")!;
  s.rows = [s.rows[0], ...rows];
  return sheets;
}

describe("앱 양식(수업 한 줄씩)", () => {
  it("내려받은 파일을 다시 읽으면 같은 내용", () => {
    const sheets = roundTrip();
    expect(sheets.map((s) => s.name)).toEqual(["안내", "AI에게 맡기기", "선생님", "수업", "설정", "과목", "교육과정 과목", "목록"]);
    expect(isListWorkbook(sheets)).toBe(true);
    const p = parseListWorkbook(sheets);
    expect(p.errors).toEqual([]);
    expect(p.format).toBe("list");
    expect(p.term).toBe("2027학년도 1학기");
    expect(p.periodsPerDay).toEqual([7, 7, 7, 7, 6]);
    expect(p.teachers.map((t) => [t.name, t.department, t.homeroom, t.note])).toEqual([
      ["서진우", "국어", "1-1", null],
      ["홍길동", "사회", null, "부장"],
      ["김하나", "일본어", null, "겸임"],
    ]);
    const norm = (ls: { weekday: number; period: number; classes: string[]; subject: string; teacher: string; groupName: string | null; room?: string | null }[]) =>
      ls.map((l) => JSON.stringify([l.weekday, l.period, [...l.classes].sort(), l.subject, l.teacher, l.groupName, l.room ?? null])).sort();
    expect(norm(p.lessons)).toEqual(norm(input().lessons));
    expect(p.classes).toEqual(["1-1", "3-1", "3-2"]);
  });

  it("숨긴 목록 시트에 고르기 목록 재료가 들어 있다", () => {
    const sheets = roundTrip();
    const lists = sheets.find((s) => s.name === "목록")!;
    expect(lists.rows[0]).toEqual(["교과", "반", "세트", "특별실", "교체 불가 사유"]);
    expect(lists.rows.map((r) => r[2]).filter(Boolean)).toEqual(["세트", "3학년 A세트"]);
  });

  it("잘못 적은 곳은 줄 번호로 알린다", () => {
    const p = parseListWorkbook(
      withLessons([
        ["월", "1", "1-1", "공통국어", "서진우", "", ""],
        ["토", "1", "1-1", "공통국어", "서진우", "", ""],
        ["화", "9", "1-1", "공통국어", "서진우", "", ""],
        ["수", "1", "1반", "공통국어", "서진우", "", ""],
        ["목", "1", "1-1", "공통국어", "이몽룡", "", ""],
        ["금", "1", "1-1", "", "서진우", "", ""],
      ]),
    );
    expect(p.errors).toEqual([
      expect.stringContaining("수업 시트 3번째 줄: 요일 '토'"),
      expect.stringContaining("수업 시트 4번째 줄: 화요일은 7교시까지"),
      expect.stringContaining("수업 시트 5번째 줄: 반 '1반'"),
      expect.stringContaining("수업 시트 6번째 줄: 선생님 시트에 없는 이름 '이몽룡'"),
      expect.stringContaining("수업 시트 7번째 줄: 과목을 적어 주세요"),
    ]);
    expect(p.lessons).toHaveLength(1);
  });

  it("같은 시간 같은 반은 세트 이름이 같아야 하고, 선생님 겹침도 알린다", () => {
    const p = parseListWorkbook(
      withLessons([
        ["월", "2", "1-1", "공통국어", "서진우", "", ""],
        ["월", "2", "1-1", "통합사회", "홍길동", "", ""],
        ["월", "3", "1-1", "공통국어", "서진우", "1-1 코티칭", ""],
        ["월", "3", "1-1", "공통국어", "김하나", "1-1 코티칭", ""],
        ["화", "1", "3-1", "세계사", "홍길동", "", ""],
        ["화", "1", "3-2", "동아시아사", "홍길동", "", ""],
      ]),
    );
    expect(p.errors).toEqual([
      expect.stringContaining("6·7번째 줄: 화 1교시에 홍길동 선생님 수업이 겹칩니다"),
      expect.stringContaining("2·3번째 줄: 월 2교시 1-1 수업이 2개"),
    ]);
  });

  it("교체 불가 시간·사유 칸, 틀리면 줄 번호로 알린다", () => {
    const i = input();
    i.teachers[2].blocks = [
      { weekday: 2, period: 5, label: "겸임" },
      { weekday: 2, period: 6, label: "겸임" },
      { weekday: 2, period: 7, label: "겸임" },
    ];
    const sheets = roundTrip(i);
    const ts = sheets.find((s) => s.name === "선생님")!;
    expect(ts.rows[0].slice(4, 8)).toEqual(["교체 불가 시간", "교체 불가 사유", "시수(확인용)", "메모"]);
    expect(ts.rows[3].slice(4, 8)).toEqual(["화5-7", "겸임", "1", "겸임"]);
    // 사유 고르기 목록(숨긴 목록 시트 E열)
    expect(sheets.find((s) => s.name === "목록")!.rows.map((r) => r[4]).filter(Boolean)).toEqual(["교체 불가 사유", "겸임"]);
    const p = parseListWorkbook(sheets);
    expect(p.errors).toEqual([]);
    expect(p.teachers[2]).toMatchObject({ blockLabel: "겸임", blocks: [{ weekday: 2, period: 5 }, { weekday: 2, period: 6 }, { weekday: 2, period: 7 }] });
    // 비운 선생님은 [](지움), 금7은 금요일 교시 수(6)를 넘는다
    expect(p.teachers[0].blocks).toEqual([]);
    sheets.find((s) => s.name === "선생님")!.rows[1][4] = "금7";
    expect(parseListWorkbook(sheets).errors).toEqual([expect.stringContaining("선생님 시트 2번째 줄: 교체 불가 시간 금요일은 6교시까지")]);
  });

  it("예전처럼 시간 칸 끝 괄호에 적은 사유도 받고, 사유 칸이 있으면 그것을 따른다", () => {
    const sheets = roundTrip();
    const ts = sheets.find((s) => s.name === "선생님")!;
    ts.rows[3][4] = "화5-7 (겸임)";
    ts.rows[3][5] = "";
    expect(parseListWorkbook(sheets).teachers[2]).toMatchObject({ blockLabel: "겸임", blocks: [{ weekday: 2, period: 5 }, { weekday: 2, period: 6 }, { weekday: 2, period: 7 }] });
    ts.rows[3][5] = "연수";
    expect(parseListWorkbook(sheets).teachers[2].blockLabel).toBe("연수");
    // 사유 칸이 없는 예전 파일(시간 · 메모만)
    for (const row of ts.rows) row.splice(5, 2);
    ts.rows[3][4] = "목6 (겸임)";
    const old = parseListWorkbook(sheets).teachers[2];
    expect(old).toMatchObject({ blockLabel: "겸임", blocks: [{ weekday: 4, period: 6 }], note: "겸임" });
  });

  it("엑셀이 날짜로 바꿔 버린 반(2-1 → 2월 1일)도 반으로 읽는다", () => {
    const serial = (y: number, m: number, d: number) => String((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5);
    expect(classKey(serial(2026, 2, 1))).toBe("2-1");
    expect(classKey(serial(2027, 3, 12))).toBe("3-12");
    expect(classKey("1-01")).toBe("1-1");
    expect(classKey("2반")).toBeNull();
    const p = parseListWorkbook(withLessons([["월", "1", serial(2026, 1, 1), "공통국어", "서진우", "", ""]]));
    expect(p.errors).toEqual([]);
    expect(p.lessons[0].classes).toEqual(["1-1"]);
  });

  it("선생님 칸 '담임': 반을 비우면 모든 담임 반, 반을 적으면 그 반만", () => {
    const i = input();
    i.teachers[1].homeroom = "3-1";
    i.teachers[2].homeroom = "3-2";
    const sheets = readXlsx(writeXlsx(buildListWorkbook({ ...i, lessons: [] })));
    sheets.find((s) => s.name === "수업")!.rows.push(["금", "6", "", "자율활동", "담임", "", ""], ["수", "7", "3-1, 3-2", "동아리", "담임", "", ""], ["목", "7", "2-9", "동아리", "담임", "", ""]);
    const p = parseListWorkbook(sheets);
    expect(p.errors).toEqual([]);
    const pick = (subject: string) => p.lessons.filter((l) => l.subject === subject).map((l) => `${l.classes[0]} ${l.teacher}`).sort();
    expect(pick("자율활동")).toEqual(["1-1 서진우", "3-1 홍길동", "3-2 김하나"]);
    expect(pick("동아리")).toEqual(["3-1 홍길동", "3-2 김하나"]);
    expect(p.warnings).toEqual([expect.stringContaining("담임이 정해지지 않은 반(2-9)")]);
  });

  it("자율활동·동아리·진로활동은 선생님 칸이 비면 담임, 따로 적은 반은 그 선생님으로", () => {
    const i = input();
    i.teachers[1].homeroom = "3-1";
    i.teachers[2].homeroom = "3-2";
    const sheets = readXlsx(writeXlsx(buildListWorkbook({ ...i, lessons: [] })));
    sheets.find((s) => s.name === "수업")!.rows.push(
      ["금", "6", "", "자율활동", "", "", ""],
      ["수", "6", "3-1, 3-2", "동아리", "", "", ""],
      ["수", "6", "3-2", "동아리", "서진우", "", ""], // 3-2 동아리는 부담임 서진우
      ["월", "2", "1-1", "공통국어", "", "", ""], // 창체가 아니면 선생님 칸 필수
    );
    const p = parseListWorkbook(sheets);
    expect(p.errors).toEqual([expect.stringContaining("선생님을 적어 주세요")]);
    const pick = (subject: string) => p.lessons.filter((l) => l.subject === subject).map((l) => `${l.classes.join()} ${l.teacher}`).sort();
    expect(pick("자율활동")).toEqual(["1-1 서진우", "3-1 홍길동", "3-2 김하나"]);
    expect(pick("동아리")).toEqual(["3-1 홍길동", "3-2 서진우"]);
    expect(p.warnings).toContainEqual(expect.stringContaining("선생님 칸이 비어 있는 자율활동·동아리·진로활동은 각 반 담임 선생님 수업으로 넣었습니다"));
    expect(p.checks).toContainEqual(expect.stringContaining("따로 적은 선생님으로 넣은 반 1곳: 수 6교시 3-2"));
  });

  it("내려받기: 반마다 담임이 맡는 수업은 '담임' 한 줄로 묶이고, 다시 읽으면 같은 수업", () => {
    const i = input();
    i.teachers[1].homeroom = "3-1";
    i.teachers[2].homeroom = "3-2";
    const hr = [["1-1", "서진우"], ["3-1", "홍길동"], ["3-2", "김하나"]];
    i.lessons = [
      ...hr.map(([c, t]) => ({ weekday: 5, period: 6, classes: [c], subject: "자율활동", teacher: t, groupName: null, room: null })),
      ...hr.slice(1).map(([c, t]) => ({ weekday: 3, period: 7, classes: [c], subject: "동아리", teacher: t, groupName: null, room: null })),
      { weekday: 1, period: 1, classes: ["1-1"], subject: "공통국어", teacher: "서진우", groupName: null, room: null },
    ];
    const sheets = readXlsx(writeXlsx(buildListWorkbook(i)));
    const rows = sheets.find((s) => s.name === "수업")!.rows.slice(1).map((r) => r.slice(0, 5).join("|"));
    expect(rows).toEqual(["월|1|1-1|공통국어|서진우", "수|7|3-1, 3-2|동아리|담임", "금|6||자율활동|담임"]);
    const back = parseListWorkbook(sheets).lessons.map((l) => `${l.weekday}|${l.period}|${l.classes.join()}|${l.subject}|${l.teacher}`).sort();
    expect(back).toEqual(i.lessons.map((l) => `${l.weekday}|${l.period}|${l.classes.join()}|${l.subject}|${l.teacher}`).sort());
  });

  it("AI에게 맡기기 시트: 프롬프트·규칙표·원본 읽는 법·점검 목록이 들어 있다", () => {
    const ai = roundTrip().find((s) => s.name === "AI에게 맡기기")!;
    const all = ai.rows.map((r) => r.join(" ")).join("\n");
    for (const w of ["프롬프트", "규칙표", "원본 읽는 법", "점검 목록", "(겸)일본", "공통영어, 뒤에", "편제표 쓰는 법", "운영학점", "확인 필요", ".xlsx"]) expect(all).toContain(w);
    // 특정 프로그램 이름은 쓰지 않는다
    expect(all).not.toMatch(new RegExp("\\uCEF4\\uC2DC\\uAC04|나이스"));
  });

  it("시수(확인용)와 수업 줄 수를 맞춰 보고, 과목 시트 '확인 필요'를 알린다", () => {
    const sheets = roundTrip();
    expect(parseListWorkbook(sheets).checks).toEqual(["선생님 3명의 시수(확인용)와 수업 줄 수가 모두 맞습니다."]);
    const ts = sheets.find((s) => s.name === "선생님")!;
    ts.rows[1][6] = "5"; // 서진우: 실제 2줄
    const subj = sheets.find((s) => s.name === "과목")!;
    subj.rows.push(["사회문", "사회·문화", "O"]);
    const p = parseListWorkbook(sheets);
    expect(p.warnings).toContainEqual(expect.stringContaining("선생님 시트 2번째 줄: 서진우 선생님 시수(확인용)는 5시간인데 수업 시트 줄은 2개"));
    expect(p.warnings).toContainEqual(expect.stringContaining("과목 시트에 '확인 필요' 1개: 사회문 → 사회·문화"));
  });

  it("과목 시트의 짧은 이름: 내려받기에 앱의 짧은 이름이 적히고, 올리면 정식 이름 → 짧은 이름으로 읽는다", () => {
    const sheets = roundTrip({ ...input(), subjectShort: { 세계사: "세사" } });
    const subj = sheets.find((s) => s.name === "과목")!;
    expect(subj.rows[0].slice(0, 3)).toEqual(["짧은 이름", "정식 이름", "확인 필요"]);
    expect(subj.rows.find((r) => r[1] === "세계사")?.[0]).toBe("세사");
    subj.rows.push(["확통", "확률과 통계", ""], ["열한글자가넘는긴이름이다", "인공지능 수학", ""]);
    const p = parseListWorkbook(sheets);
    expect(p.subjectShorts).toEqual({ 세계사: "세사", "확률과 통계": "확통" });
    expect(p.warnings).toContainEqual(expect.stringContaining("짧은 이름은 10글자까지"));
    expect(p.checks).toContainEqual(expect.stringContaining("짧은 이름 2개"));
  });

  it("예전 양식('원본 표기')도 짧은 이름으로 읽고, 수업 시트에 짧은 이름으로 적힌 과목은 정식 이름으로 바꾼다", () => {
    const sheets = withLessons([["월", "1", "1-1", "사회문", "서진우", "", ""]]);
    const subj = sheets.find((s) => s.name === "과목")!;
    subj.rows = [["원본 표기", "정식 이름", "확인 필요"], ["사회문", "사회와 문화", ""]];
    const p = parseListWorkbook(sheets);
    expect(p.errors).toEqual([]);
    expect(p.subjectShorts).toEqual({ "사회와 문화": "사회문" });
    expect(p.lessons[0].subject).toBe("사회와 문화");
  });

  it("교육과정 과목 시트: 2022 개정 고등학교 과목 이름(읽기만, 올릴 때 읽지 않음)", () => {
    const sheets = roundTrip();
    const cur = sheets.find((s) => s.name === "교육과정 과목")!;
    expect(cur.rows[0]).toEqual(["교과(군)", "구분", "과목 정식 이름", "줄임말 예"]);
    const names = cur.rows.map((r) => r[2]);
    for (const n of ["공통국어1", "확률과 통계", "세계시민과 지리", "기후변화와 환경생태", "스포츠 생활2", "아랍 문화", "고급 미적분", "동아리 활동"]) expect(names).toContain(n);
    expect(cur.rows.find((r) => r[2] === "확률과 통계")).toEqual(["수학", "일반 선택", "확률과 통계", "확통"]);
  });

  it("AI가 흔히 쓰는 모양도 받는다: '1학년 1반', '3교시', 이름 앞뒤 빈칸", () => {
    const p = parseListWorkbook(withLessons([["화요일", "3교시", "1학년 1반, 3학년2반", "공통국어", "  서진우 ", "", ""]]));
    expect(p.errors).toEqual([]);
    expect(p.lessons[0]).toMatchObject({ weekday: 2, period: 3, classes: ["1-1", "3-2"], teacher: "서진우" });
  });

  it("세트에 과목이 없으면 '세트수업'으로 본다", () => {
    const p = parseListWorkbook(withLessons([["월", "7", "3-1, 3-2", "", "홍길동", "3학년 D세트", ""]]));
    expect(p.errors).toEqual([]);
    expect(p.lessons[0]).toMatchObject({ subject: "", groupName: "3학년 D세트", classes: ["3-1", "3-2"] });
  });

  it("표시 반: 세트 수업에서 그 선생님이 들어가는 반. 내려받기에 적히고, 틀리면 줄 번호로 알린다", () => {
    const i = input();
    i.lessons[1].displayClass = "3-1";
    i.lessons[2].displayClass = "3-2";
    const p = parseListWorkbook(roundTrip(i));
    expect(p.errors).toEqual([]);
    expect(p.lessons.filter((l) => l.groupName).map((l) => [l.teacher, l.displayClass]).sort()).toEqual([
      ["김하나", "3-2"],
      ["홍길동", "3-1"],
    ]);
    const bad = parseListWorkbook(
      withLessons([
        ["월", "7", "3-1, 3-2", "세계사", "홍길동", "3학년 A세트", "3-3", ""],
        ["월", "7", "3-1, 3-2", "일본어", "김하나", "3학년 A세트", "삼반", ""],
      ]),
    );
    expect(bad.errors).toEqual([expect.stringContaining("수업 시트 2번째 줄: 표시 반 '3-3'은(는) 반 칸에 적은 반"), expect.stringContaining("수업 시트 3번째 줄: 표시 반 '삼반'")]);
    // 비워 두면 null(앱에 있던 값을 그대로 둔다)
    expect(parseListWorkbook(withLessons([["월", "7", "3-1, 3-2", "세계사", "홍길동", "3학년 A세트", "", ""]])).lessons[0].displayClass).toBeNull();
  });

  it("전체 교사 시간표 양식은 앱 양식으로 보지 않는다", () => {
    const grid = readXlsx(new Uint8Array(readFileSync(path.join(__dirname, "fixtures", "teacher-timetable.xlsx"))));
    expect(isListWorkbook(grid)).toBe(false);
  });
});

describe("가져오기 계획: 특별실", () => {
  const ex = (): ExistingData => ({
    teachers: [{ id: 1, name: "서진우", active: true }],
    subjects: [{ id: 1, name: "공통국어", shortName: null }],
    classes: [{ id: 1, grade: 1, number: 1 }],
    lessons: [{ id: 10, weekday: 1, period: 1, subjectId: 1, teacherId: 1, roomId: 7, groupName: null, displayClassId: 1, classIds: [1] }],
    periodsPerDay: [7, 7, 7, 7, 7],
    rooms: [{ id: 7, name: "국어실" }],
  });
  const L = (room?: string | null) => ({ weekday: 1, period: 1, subject: "공통국어", teacher: "서진우", classes: ["1-1"], groupName: null, displayClass: "1-1", ...(room !== undefined ? { room } : {}) });

  it("특별실 칸이 없으면(표 양식) 지금 특별실 그대로", () => {
    const plan = buildImportPlan([L()], ["1-1"], ex());
    expect(plan.lessons[0]).toMatchObject({ id: 10, roomId: 7 });
    expect(plan.updateIds).toEqual([]);
  });

  it("같은 특별실이면 그대로, 비우면 없앤다", () => {
    expect(buildImportPlan([L("국어실")], ["1-1"], ex()).updateIds).toEqual([]);
    const cleared = buildImportPlan([L(null)], ["1-1"], ex());
    expect(cleared.lessons[0].roomId).toBeNull();
    expect(cleared.updateIds).toEqual([10]);
  });

  it("없는 특별실은 새로 만든다", () => {
    const plan = buildImportPlan([L("과학실")], ["1-1"], ex());
    expect(plan.newRooms).toEqual(["과학실"]);
    expect(plan.lessons[0]).toMatchObject({ id: 10, newRoom: "과학실" });
    expect(plan.updateIds).toEqual([10]);
  });
});
