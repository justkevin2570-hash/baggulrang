/**
 * 선생님 고르기 창의 교과 묶음과 순서.
 * 선생님의 교과(department) 값은 그대로 두고(대강 판단에 쓰임) 보여 주는 묶음·순서만 정한다.
 * 묶음은 왼쪽에서 오른쪽, 다 차면 다음 줄 순서로 놓인다.
 */
export const TEACHER_GROUP_ORDER: { name: string; depts: string[] }[] = [
  { name: "국어", depts: ["국어"] },
  { name: "수학", depts: ["수학"] },
  { name: "영어", depts: ["영어", "원어민"] },
  { name: "사회", depts: ["사회", "역사", "지리", "일반사회", "도덕", "윤리"] },
  { name: "과학", depts: ["과학", "물리", "화학", "생명과학", "지구과학"] },
  { name: "체육", depts: ["체육"] },
  { name: "예술", depts: ["예술", "음악", "미술"] },
  { name: "기술·가정/정보", depts: ["기술·가정", "기술가정", "기술", "가정", "정보", "정보컴퓨터"] },
  { name: "제2외국어/한문", depts: ["제2외국어", "중국어", "일본어", "독일어", "프랑스어", "스페인어", "러시아어", "아랍어", "베트남어", "한문"] },
  { name: "특수", depts: ["특수"] },
  // 교양: 보건·영양·사서·전문상담·진로 선생님
  { name: "교양", depts: ["교양", "보건", "영양", "사서", "전문상담", "상담", "진로", "진로진학"] },
];
export const NO_DEPT_GROUP = "교과 없음";

/** 비교용: 빈칸·가운뎃점 모양 차이를 없앤다("기술 가정", "기술ㆍ가정" → "기술·가정") */
const norm = (s: string) => s.replace(/\s+/g, "").replace(/[ㆍ・･.]/g, "·");

const GROUP_OF = new Map<string, { group: number; rank: number }>();
TEACHER_GROUP_ORDER.forEach((g, gi) => g.depts.forEach((d, di) => GROUP_OF.set(norm(d), { group: gi, rank: di })));

export type GroupedTeacher = { id: number; name: string; /** 여러 교과가 섞인 묶음에서 이름 옆에 작게 적는 교과 */ sub?: string };
export type TeacherGroupOut = { dept: string; list: GroupedTeacher[] };

/** 선생님들을 정해진 교과 순서대로 묶는다. 목록에 없는 교과는 '교양' 뒤에 그 이름으로, 교과가 없으면 맨 끝 '교과 없음' */
export function groupTeachersByDept(teachers: { id: number; name: string; dept: string | null | undefined }[]): TeacherGroupOut[] {
  type Row = { t: (typeof teachers)[number]; dept: string; key: string; rank: number };
  const known = new Map<number, Row[]>();
  const other = new Map<string, Row[]>();
  const none: Row[] = [];
  for (const t of teachers) {
    const dept = (t.dept ?? "").trim();
    if (!dept) {
      none.push({ t, dept, key: NO_DEPT_GROUP, rank: 0 });
      continue;
    }
    const hit = GROUP_OF.get(norm(dept));
    if (hit) (known.get(hit.group) ?? known.set(hit.group, []).get(hit.group)!).push({ t, dept, key: TEACHER_GROUP_ORDER[hit.group].name, rank: hit.rank });
    else (other.get(dept) ?? other.set(dept, []).get(dept)!).push({ t, dept, key: dept, rank: 0 });
  }
  const build = (name: string, rows: Row[]): TeacherGroupOut => {
    rows.sort((a, b) => a.rank - b.rank || a.dept.localeCompare(b.dept, "ko") || a.t.name.localeCompare(b.t.name, "ko"));
    const mixed = new Set(rows.map((r) => r.dept)).size > 1;
    return { dept: name, list: rows.map((r) => ({ id: r.t.id, name: r.t.name, ...(mixed ? { sub: r.dept } : {}) })) };
  };
  const out: TeacherGroupOut[] = [];
  TEACHER_GROUP_ORDER.forEach((g, gi) => {
    const rows = known.get(gi);
    if (rows?.length) out.push(build(g.name, rows));
  });
  for (const name of [...other.keys()].sort((a, b) => a.localeCompare(b, "ko"))) out.push(build(name, other.get(name)!));
  if (none.length) out.push(build(NO_DEPT_GROUP, none));
  return out;
}
