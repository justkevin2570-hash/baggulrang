import { describe, expect, it } from "vitest";
import { assignPublicNames, publicNameError, type PublicNameRow } from "@/lib/timetable/publicNames";
import { buildPublicSnapshot, scrubNames, type SnapshotInput } from "@/lib/outsideView/snapshot";
import type { Occurrence } from "@/lib/timetable/types";
import type { SchoolEvent } from "@/lib/timetable/events";
import { VIEWER_HTML } from "@/lib/outsideView/viewer";

const row = (id: number, name: string, department: string | null, extra: Partial<PublicNameRow> = {}): PublicNameRow => ({
  id,
  name,
  department,
  active: true,
  sortOrder: id,
  publicName: null,
  publicNameAuto: true,
  ...extra,
});
const apply = (rows: PublicNameRow[]) => {
  const ch = assignPublicNames(rows);
  return rows.map((r) => ({ ...r, publicName: ch.has(r.id) ? ch.get(r.id)! : r.publicName }));
};
const names = (rows: PublicNameRow[]) => Object.fromEntries(rows.map((r) => [r.name, r.publicName]));

describe("공개 이름 정하기", () => {
  it("혼자인 교과는 교과명, 둘 이상이면 교사 표 순서로 번호, 교과가 비면 이름 없음", () => {
    const out = apply([row(1, "김국어", "국어"), row(2, "이국어", "국어"), row(3, "박수학", "수학"), row(4, "최무교", null)]);
    expect(names(out)).toEqual({ 김국어: "국어1", 이국어: "국어2", 박수학: "수학", 최무교: null });
  });

  it("번호는 그대로 두고, 새 선생님은 다음 번호", () => {
    let rows = apply([row(1, "김국어", "국어"), row(2, "이국어", "국어")]);
    // 앞 사람이 떠나도 뒷사람 번호는 그대로
    rows = rows.map((r) => (r.id === 1 ? { ...r, active: false } : r));
    rows = apply([...rows, row(3, "정국어", "국어", { sortOrder: 0 })]);
    expect(names(rows)).toEqual({ 김국어: "국어1", 이국어: "국어2", 정국어: "국어3" });
    // 다시 맞춰도 바뀌는 것이 없다
    expect(assignPublicNames(rows).size).toBe(0);
  });

  it("혼자였던 '국어'는 같은 교과 선생님이 오면 '국어1'", () => {
    let rows = apply([row(1, "김국어", "국어")]);
    expect(rows[0].publicName).toBe("국어");
    rows = apply([...rows, row(2, "이국어", "국어")]);
    expect(names(rows)).toEqual({ 김국어: "국어1", 이국어: "국어2" });
  });

  it("직접 정한 이름은 건드리지 않고, 그 이름과 겹치지 않게 번호를 준다", () => {
    const rows = apply([row(1, "김국어", "국어", { publicName: "국어1", publicNameAuto: false }), row(2, "이국어", "국어"), row(3, "정국어", "국어")]);
    expect(names(rows)).toEqual({ 김국어: "국어1", 이국어: "국어2", 정국어: "국어3" });
  });

  it("교과를 바꾸면 새 교과 이름으로", () => {
    let rows = apply([row(1, "김선생", "국어")]);
    rows = apply(rows.map((r) => ({ ...r, department: "한문" })));
    expect(rows[0].publicName).toBe("한문");
  });

  it("직접 정하는 이름 검사: 5자, 실명, 남이 쓰는 이름", () => {
    const t = [
      { id: 1, name: "김국어", publicName: "국어1" },
      { id: 2, name: "이국어", publicName: "국어2" },
    ];
    expect(publicNameError("국어s", 1, t)).toBeNull();
    expect(publicNameError("", 1, t)).toBeNull();
    expect(publicNameError("여섯글자이름", 1, t)).toMatch(/5자/);
    expect(publicNameError("이국어", 1, t)).toMatch(/실명/);
    expect(publicNameError("김국어", 1, t)).toMatch(/실명/);
    expect(publicNameError("국어2", 1, t)).toMatch(/다른 선생님/);
    expect(publicNameError("국어1", 1, t)).toBeNull();
    expect(publicNameError("<b>", 1, t)).not.toBeNull();
  });

  it("직접 정하는 이름 검사: 보이지 않는 글자·띄어쓰기·비슷한 글자로 실명을 숨기지 못함(AE7)", () => {
    const t = [{ id: 1, name: "홍길동", publicName: null }];
    expect(publicNameError("홍\u200B길동", 1, t)).toMatch(/실명/);
    expect(publicNameError("홍길동쌤", 1, t)).toMatch(/실명/);
    expect(publicNameError("홍 길동", 1, t)).toMatch(/한글·영문·숫자/);
    expect(publicNameError("국어-1", 1, t)).toMatch(/한글·영문·숫자/);
    expect(publicNameError("ＫＩＭ", 1, [{ id: 1, name: "KIM", publicName: null }])).toMatch(/실명/);
    expect(publicNameError("김쌤", 1, t)).toBeNull();
  });
});

const occ = (o: Partial<Occurrence> & Pick<Occurrence, "lessonId" | "date" | "period" | "teacherId">): Occurrence => ({
  key: `${o.lessonId}@${o.date}`,
  origDate: o.date,
  origPeriod: o.period,
  origTeacherId: o.teacherId ?? 0,
  subjectId: 1,
  roomId: null,
  groupName: null,
  classIds: [1],
  status: "normal",
  moved: false,
  substituted: false,
  ...o,
});

function input(over: Partial<SnapshotInput> = {}): SnapshotInput {
  const events: SchoolEvent[] = [
    { id: 1, name: "김국어 선생님 공개수업", dateFrom: "2026-12-01", dateTo: "2026-12-01", periods: [1], scope: "all", grades: [], classIds: [], cancelsLessons: false, note: "비밀 메모: 병가 대체", createdBy: 5, createdByName: "관리자 홍길동" },
  ];
  return {
    generatedAt: "2026-12-01T00:00:00.000Z",
    today: "2026-12-01",
    dates: ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"],
    periodsPerDay: [7, 7, 7, 7, 7],
    periods: [{ number: 1, startTime: "09:00" }],
    teachers: [
      { id: 1, name: "김국어", active: true, publicName: "국어1" },
      { id: 2, name: "이국어", active: true, publicName: "국어2" },
      { id: 3, name: "최무교", active: true, publicName: null },
    ],
    classes: [{ id: 1, grade: 1, number: 1 }],
    lessons: [
      { id: 10, displayClassId: null, groupName: null, weekday: 2, period: 1, subjectId: 1 },
      { id: 11, displayClassId: null, groupName: null, weekday: 2, period: 2, subjectId: 1 },
      { id: 12, displayClassId: null, groupName: null, weekday: 2, period: 3, subjectId: 2 },
    ],
    subjectName: (id) => (id === 1 ? "국어" : "수학"),
    roomName: () => undefined,
    occs: [
      occ({ lessonId: 10, date: "2026-12-01", period: 1, teacherId: 1 }),
      // 김국어 수업을 이국어가 대강
      occ({ lessonId: 11, date: "2026-12-01", period: 2, teacherId: 2, origTeacherId: 1, substituted: true }),
      // 교과가 빈 선생님 수업
      occ({ lessonId: 12, date: "2026-12-01", period: 3, teacherId: 3, subjectId: 2 }),
    ],
    ghosts: [],
    events,
    dayPlan: () => undefined,
    ...over,
  };
}

describe("학교 밖 보기 사본", () => {
  it("실명·아이디·복무·메모가 들어가지 않는다", () => {
    const s = buildPublicSnapshot(input());
    const text = JSON.stringify(s);
    for (const bad of ["김국어", "이국어", "최무교", "홍길동", "비밀 메모", "병가"]) expect(text).not.toContain(bad);
  });

  it("공개 이름으로 대강을 적고, 이름이 없는 선생님은 목록에서 빠진다", () => {
    const s = buildPublicSnapshot(input());
    expect(s.teachers.map((t) => t.label)).toEqual(["국어1", "국어2"]);
    const cls = s.cells[s.classes[0].k];
    expect(cls["2026-12-01|2"].chips[0]).toEqual(["substitute", "국어", "국어2", ""]);
    // 교과가 빈 선생님 수업은 이름 없이
    expect(cls["2026-12-01|3"].chips[0]).toEqual(["normal", "수학", "", ""]);
    const t2 = s.teachers.find((t) => t.label === "국어2")!.k;
    // 선생님 보기는 반만("국어1 대신"은 적지 않음)
    expect(s.cells[t2]["2026-12-01|2"].chips[0]).toEqual(["substitute", "국어", "1-1", ""]);
    // 대강 넘긴 원래 자리는 흔적
    const t1 = s.teachers.find((t) => t.label === "국어1")!.k;
    expect(s.cells[t1]["2026-12-01|2"]).toEqual({ chips: [], trace: true });
  });

  it("세트 수업: 선생님 보기는 들어가는 반 하나(세트 글자 없음), 표시 반이 없으면 세트 이름. 학급 보기는 'A세트'", () => {
    const set = (lessonId: number, teacherId: number, subjectId: number) =>
      occ({ lessonId, date: "2026-12-02", period: 1, teacherId, subjectId, classIds: [1, 2], groupName: "1학년 A세트", roomId: 1 });
    const s = buildPublicSnapshot(
      input({
        classes: [
          { id: 1, grade: 1, number: 1 },
          { id: 2, grade: 1, number: 2 },
        ],
        lessons: [
          { id: 20, displayClassId: 2, groupName: "1학년 A세트", weekday: 3, period: 1, subjectId: 1 },
          { id: 21, displayClassId: null, groupName: "1학년 A세트", weekday: 3, period: 1, subjectId: 2 },
        ],
        roomName: () => "과학실1",
        occs: [set(20, 1, 1), set(21, 2, 2)],
      }),
    );
    const k = (label: string) => s.teachers.find((t) => t.label === label)!.k;
    expect(s.cells[k("국어1")]["2026-12-02|1"].chips[0]).toEqual(["normal", "국어", "1-2", ""]);
    expect(s.cells[k("국어2")]["2026-12-02|1"].chips[0]).toEqual(["normal", "수학", "1학년 A세트", ""]);
    expect(s.cells[s.classes[0].k]["2026-12-02|1"].chips).toEqual([["normal", "A세트", "국어·수학", ""]]);
    // 장소는 선생님·학급 어디에도 적지 않는다
    expect(JSON.stringify(s)).not.toContain("과학실1");
  });

  it("과목은 짧은 이름이 있으면 그것으로 적는다", () => {
    const s = buildPublicSnapshot(input({ subjectName: (id) => (id === 1 ? "국어" : "통합과학1"), subjectLabel: (id) => (id === 2 ? "통과" : "") }));
    const k = (label: string) => s.teachers.find((t) => t.label === label)!.k;
    expect(s.cells[k("국어1")]["2026-12-01|1"].chips[0][1]).toBe("국어");
    expect(s.cells[s.classes[0].k]["2026-12-01|3"].chips[0][1]).toBe("통과");
    expect(JSON.stringify(s)).not.toContain("통합과학1");
  });

  it("행사는 이름만(실명은 지움), 메모는 넣지 않는다", () => {
    const s = buildPublicSnapshot(input());
    expect(s.cells[s.classes[0].k]["2026-12-01|1"].ev).toEqual([["○○ 선생님 공개수업", false]]);
  });

  it("결원(복무) 표시가 없다: 칸 색에 vacant 가 나오지 않는다", () => {
    const s = buildPublicSnapshot(input());
    const tones = Object.values(s.cells).flatMap((c) => Object.values(c).flatMap((x) => x.chips.map((ch) => ch[0])));
    expect(tones).not.toContain("vacant");
  });

  it("과목·특별실 이름에 실명이 들어가도 지운다", () => {
    const s = buildPublicSnapshot(input({ roomName: () => "김국어 연구실", occs: [occ({ lessonId: 10, date: "2026-12-01", period: 1, teacherId: 1, roomId: 1 })] }));
    expect(JSON.stringify(s)).not.toContain("김국어");
  });

  it("scrubNames: 보이지 않는 글자·띄어쓰기를 끼운 실명도 지움, 두 글자 이름은 붙어 있을 때만(AE7)", () => {
    expect(scrubNames({ a: ["홍 길동 출장", "홍\u200B길동", "홍  길 동"] }, ["홍길동"])).toEqual({ a: ["○○ 출장", "○○", "○○"] });
    expect(scrubNames({ a: ["이 수업", "이수 출장", "미적분Ⅰ"] }, ["이수"])).toEqual({ a: ["이 수업", "○○ 출장", "미적분Ⅰ"] });
  });

  it("scrubNames: 긴 이름부터, 한 글자 이름은 건드리지 않음", () => {
    expect(scrubNames({ a: ["남궁민수 선생님", "김"] }, ["남궁민수", "김"])).toEqual({ a: ["○○ 선생님", "김"] });
  });

  it("보기 화면은 data.json 을 글자로만 넣는다(innerHTML 없음)", () => {
    expect(VIEWER_HTML).toContain("<title>바꿀랑 시간표</title>");
    expect(VIEWER_HTML).toContain('name="robots" content="noindex');
    expect(VIEWER_HTML).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
    // 내 시간표 고정(별)은 이 기기 브라우저에만
    expect(VIEWER_HTML).toContain('id="pin"');
    // 선생님·학급을 따로 고정하고, 열 때는 선생님 고정이 먼저
    expect(VIEWER_HTML).toContain('find(load("bgpin.t")) || find(load("bgpin.c"))');
  });
});
