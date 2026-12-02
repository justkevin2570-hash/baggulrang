/**
 * 데모 데이터: 실제 학교의 '전체 교사 시간표' 양식(tests/fixtures, 이름은 가상)을 가져오기 기능으로 반영
 * (3개 학년 × 6학급, 2·3학년 세트수업, 코티칭, 수요일 동아리)
 * 실행: npm run db:seed   (기존 데이터는 모두 지워집니다)
 */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { client, db } from "../src/db";
import * as s from "../src/db/schema";
import { schoolDaysOfWeek, todayKST, addDays } from "../src/lib/timetable/dates";
import { readXlsx } from "../src/lib/import/xlsx";
import { parseTeacherSheet } from "../src/lib/import/teacherSheet";
import { applyImport, planImport } from "../src/lib/server/importTimetable";

const FIXTURE = "tests/fixtures/teacher-timetable.xlsx"; // 실제 학교 시간표 양식(이름은 익명화)

const SURNAMES = "김이박최정강조윤장임한오서신권황안송류홍".split("");
const GIVEN = ["민준", "서연", "지훈", "수빈", "현우", "지은", "도윤", "하은", "준호", "예린", "성민", "유진", "태현", "소희", "재원", "미경", "정훈", "혜진", "상우", "은지", "동현", "수정", "영호", "지혜", "진우", "가영", "승현", "다은", "형준", "보람"];
const fakeName = (i: number) => `${SURNAMES[i % SURNAMES.length]}${GIVEN[(i * 7) % GIVEN.length]}`;

// 엑셀 표기(줄임) → 교과, 정식 과목명
const SUBJECTS: Record<string, [string, string]> = {
  공통국어: ["국어", "공통국어"], 언어와: ["국어", "언어와 매체"], 화법과: ["국어", "화법과 언어"], 독서와: ["국어", "독서와 작문"], 고전읽: ["국어", "고전 읽기"], 논술: ["국어", "논술"],
  공통수학: ["수학", "공통수학"], 미적분: ["수학", "미적분"], 미적분Ⅰ: ["수학", "미적분Ⅰ"], 심화수학: ["수학", "심화수학"],
  공통영어: ["영어", "공통영어"], 영어Ⅱ: ["영어", "영어Ⅱ"], 심화영: ["영어", "심화 영어"], 영어독: ["영어", "영어 독해와 작문"], 코티칭: ["영어", "코티칭"],
  통합사회: ["사회", "통합사회"], 사회문: ["사회", "사회와 문화"], 정치와: ["사회", "정치와 법"], 경제: ["사회", "경제"], 세계지: ["사회", "세계지리"], 여행지: ["사회", "여행지리"],
  동아시: ["사회", "동아시아사"], 한국사2: ["사회", "한국사2"], 세계사: ["사회", "세계사"], 윤리와: ["사회", "윤리와 사상"], 생활과: ["", "생활과 윤리·과학"],
  통합과학: ["과학", "통합과학"], 생명과: ["과학", "생명과학"], 물리학: ["과학", "물리학"], 과학과: ["과학", "과학과 사회"], 과학탐구: ["과학", "과학탐구실험"], 융합과: ["과학", "융합과학"], 화학Ⅱ: ["과학", "화학Ⅱ"], 지구과: ["과학", "지구과학"],
  체육1: ["체육", "체육1"], 운동과: ["체육", "운동과 건강"], 스포츠문: ["체육", "스포츠 문화"],
  음악감: ["예술", "음악 감상과 비평"], 음악: ["예술", "음악"], 미술감: ["예술", "미술 감상과 비평"], 미술: ["예술", "미술"],
  소프트: ["정보", "소프트웨어와 생활"], 정보: ["정보", "정보"], 일본문: ["제2외국어", "일본어 문화"], 중국문: ["제2외국어", "중국어 문화"],
  진로와: ["진로", "진로와 직업"], 보건: ["보건", "보건"], 교육학: ["교양", "교육학"], 자율: ["", "자율활동"], 진로: ["", "진로활동"], 공강: ["", "공강(자습 감독)"],
};

async function main() {
  // 실수로 운영 데이터를 지우지 않도록: 운영 서버이거나 실제 계정이 있으면 --force 없이는 멈춘다
  if (!process.argv.includes("--force")) {
    const users = await db.select({ loginId: s.users.loginId }).from(s.users);
    const real = users.filter((u) => u.loginId !== "admin" && !/^t\d{2}$/.test(u.loginId));
    if (process.env.NODE_ENV === "production" || real.length > 0) {
      console.error(
        "데모 데이터는 기존 데이터를 모두 지우고 가짜 계정(admin/admin1234, t01~/1234)을 만듭니다.\n" +
          (process.env.NODE_ENV === "production" ? "운영 서버에서는 실행하지 않습니다. " : `실제 계정 ${real.length}개가 있어 멈췄습니다. `) +
          "처음 설치라면 npm run db:setup -- <아이디> <비밀번호> 를 쓰세요.\n그래도 데모 데이터를 넣으려면: npm run db:seed -- --force",
      );
      process.exitCode = 1;
      client.close();
      return;
    }
  }
  console.log("기존 데이터 삭제…");
  // 모든 표를 비우고 번호(AUTOINCREMENT)도 처음부터
  const tables = (await client.execute("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'")).rows.map((r) => String(r.name));
  await client.execute("PRAGMA foreign_keys = OFF");
  for (const t of tables) await client.execute(`DELETE FROM "${t}"`);
  await client.execute("DELETE FROM sqlite_sequence");
  await client.execute("PRAGMA foreign_keys = ON");

  const sheet = readXlsx(new Uint8Array(readFileSync(FIXTURE))).find((x) => x.rows.length > 10)!;
  const parse = parseTeacherSheet(sheet);

  // 익명 이름(교사01…)을 그럴듯한 가상 이름으로
  const rename = new Map(parse.teachers.map((t, i) => [t.name, fakeName(i)]));
  const rn = (n: string) => rename.get(n) ?? n;
  parse.teachers.forEach((t) => (t.name = rn(t.name)));
  parse.lessons.forEach((l) => (l.teacher = rn(l.teacher)));

  await db.insert(s.settings).values({
    id: 1,
    schoolName: "한빛고등학교",
    termStart: "2026-08-17",
    termEnd: "2027-02-12",
    periodsPerDay: parse.periodsPerDay,
    maxDailyLessons: 5,
    maxConsecutiveLessons: 3,
  });
  const times = [["08:40", "09:30"], ["09:40", "10:30"], ["10:40", "11:30"], ["11:40", "12:30"], ["13:30", "14:20"], ["14:30", "15:20"], ["15:30", "16:20"]];
  await db.insert(s.periods).values(times.map(([a, b], i) => ({ number: i + 1, startTime: a, endTime: b })));

  // 가져오기 기능 그대로 반영
  const plan = await planImport(parse);
  const fullNames = Object.fromEntries(Object.entries(SUBJECTS).map(([k, [, full]]) => [k, full]));
  await applyImport(parse, plan, fullNames);

  // 교과(대강 추천용): 가장 많이 가르치는 과목의 교과
  const teacherRows = await db.select().from(s.teachers).orderBy(s.teachers.sortOrder);
  for (const t of teacherRows) {
    const count = new Map<string, number>();
    for (const l of parse.lessons) if (l.teacher === t.name) { const d = SUBJECTS[l.subject]?.[0]; if (d) count.set(d, (count.get(d) ?? 0) + 1); }
    const dept = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (dept) await db.update(s.teachers).set({ department: dept }).where(eq(s.teachers.id, t.id));
  }
  console.log(`교사 ${teacherRows.length}명, 학급 ${parse.classes.length}개, 수업 ${plan.insertCount}개`);

  // 사용자
  const adminHash = await bcrypt.hash("admin1234", 10);
  const teacherHash = await bcrypt.hash("1234", 10);
  await db.insert(s.users).values({ loginId: "admin", name: "교무부장", passwordHash: adminHash, role: "admin", teacherId: null });
  await db.insert(s.users).values(teacherRows.map((t, i) => ({ loginId: `t${String(i + 1).padStart(2, "0")}`, name: t.name, passwordHash: teacherHash, role: "teacher" as const, teacherId: t.id, canManageEvents: i === 1 })));

  // 이번 주(주말이면 다음 주) 샘플 복무
  let base = todayKST();
  const wd = new Date(`${base}T00:00:00Z`).getUTCDay();
  if (wd === 0 || wd === 6) base = addDays(base, wd === 6 ? 2 : 1);
  const week = schoolDaysOfWeek(base);
  const pick = (i: number) => teacherRows[i % teacherRows.length].id;
  const sample = [
    { teacherId: pick(0), date: week[1], periodFrom: 1, periodTo: 7, type: "출장" as const, reason: "교육청 회의" },
    { teacherId: pick(5), date: week[1], periodFrom: 5, periodTo: 7, type: "조퇴" as const, reason: "병원 진료" },
    { teacherId: pick(12), date: week[2], periodFrom: 1, periodTo: 4, type: "연수" as const, reason: "직무연수" },
  ];
  for (const a of sample) await db.insert(s.absences).values({ ...a, batchId: randomUUID() });

  // 샘플 행사: 이번 주 1건, 다음 주 2건(1학년 진로 체험은 수업 하지 않음, 나머지는 수업과 함께 적기)
  const [admin] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.loginId, "admin"));
  const [eventTeacher] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.loginId, "t02"));
  const next = schoolDaysOfWeek(addDays(week[0], 7));
  await db.insert(s.events).values([
    { name: "학생 안전교육(방송)", dateFrom: week[3], dateTo: week[3], periods: [3], scope: "all" as const, createdBy: admin.id },
    { name: "1학년 진로 체험", dateFrom: next[2], dateTo: next[2], periods: [1, 2, 3, 4], scope: "grade" as const, grades: [1], cancelsLessons: true, note: "강당", createdBy: admin.id },
    { name: "체육대회", dateFrom: next[3], dateTo: next[4], periods: [5, 6, 7], scope: "all" as const, note: "우천 시 강당", createdBy: eventTeacher.id },
  ]);
  console.log(`완료. 관리자: admin / admin1234, 교사: t01~t${String(teacherRows.length).padStart(2, "0")} / 1234`);
  client.close();
}

main().catch(async (e) => {
  console.error(e);
  client.close();
  process.exit(1);
});
