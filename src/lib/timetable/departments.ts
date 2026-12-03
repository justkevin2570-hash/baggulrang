/**
 * 선생님 교과: 대강을 서로 맡을 수 있는지, 가르치는 과목으로 교과를 짐작하기.
 *
 * 대강 규칙
 *  - 교과가 같으면 대강할 수 있다.
 *  - 사회 쪽(일반사회·역사·지리·도덕)끼리, 과학 쪽(물리·화학·생명과학·지구과학)끼리도 대강할 수 있다.
 *  - 그 밖에는 안 된다(음악과 미술도 서로 안 됨). 교과가 비어 있으면 누구와도 안 된다.
 */

/** 비교용: 빈칸·가운뎃점을 뺀다("기술 가정", "기술ㆍ가정", "기술·가정" → "기술가정") */
export const normDept = (s: string) => s.replace(/[\s·ㆍ・･.]/g, "");

/** 서로 대강할 수 있는 교과 묶음 */
const COVER_FAMILIES: string[][] = [
  ["사회", "일반사회", "역사", "지리", "도덕", "윤리"],
  ["과학", "물리", "물리학", "화학", "생명과학", "생물", "지구과학"],
];
const FAMILY_OF = new Map<string, number>();
COVER_FAMILIES.forEach((f, i) => f.forEach((d) => FAMILY_OF.set(normDept(d), i)));

/** 이 두 교과 선생님은 서로 대강할 수 있는가 */
export function canCoverDept(a: string | null | undefined, b: string | null | undefined): boolean {
  const da = normDept(a ?? "");
  const db = normDept(b ?? "");
  if (!da || !db) return false;
  if (da === db) return true;
  const fa = FAMILY_OF.get(da);
  return fa != null && fa === FAMILY_OF.get(db);
}

/* ───────── 과목으로 교과 짐작 ───────── */

/** 교과 → 과목(정식 이름). 여러 교과가 함께 가르치는 과목(통합사회·통합과학 등)은 넣지 않는다 */
const SUBJECTS_BY_DEPT: Record<string, string[]> = {
  국어: ["국어", "공통국어1", "공통국어2", "화법과 작문", "독서", "언어와 매체", "문학", "실용 국어", "심화 국어", "고전 읽기", "화법과 언어", "독서와 작문", "주제 탐구 독서", "문학과 영상", "직무 의사소통", "독서 토론과 글쓰기", "매체 의사소통", "언어생활 탐구"],
  수학: ["수학", "공통수학1", "공통수학2", "기본수학1", "기본수학2", "수학Ⅰ", "수학Ⅱ", "미적분", "확률과 통계", "실용 수학", "기하", "경제 수학", "수학과제 탐구", "인공지능 수학", "대수", "미적분Ⅰ", "미적분Ⅱ", "심화 수학Ⅰ", "심화 수학Ⅱ", "고급 수학Ⅰ", "고급 수학Ⅱ", "수학과 문화", "실용 통계"],
  영어: ["영어", "공통영어1", "공통영어2", "기본영어1", "기본영어2", "영어 회화", "영어Ⅰ", "영어Ⅱ", "영어 독해와 작문", "실용 영어", "영어권 문화", "진로 영어", "영미 문학 읽기", "영어 발표와 토론", "심화 영어", "심화 영어 독해와 작문", "직무 영어", "세계 문화와 영어", "심화 영어 회화"],
  일반사회: ["경제", "정치와 법", "사회·문화", "사회문제 탐구", "사회와 문화", "정치", "법과 사회", "국제 관계의 이해", "금융과 경제생활"],
  역사: ["한국사", "한국사1", "한국사2", "세계사", "동아시아사", "동아시아 역사 기행", "역사로 탐구하는 현대 세계"],
  지리: ["한국지리", "세계지리", "여행지리", "한국지리 탐구", "세계시민과 지리", "도시의 미래 탐구", "기후변화와 지속가능한 세계"],
  도덕: ["생활과 윤리", "윤리와 사상", "고전과 윤리", "현대사회와 윤리", "인문학과 윤리", "윤리문제 탐구"],
  물리: ["물리학", "물리학Ⅰ", "물리학Ⅱ", "역학과 에너지", "전자기와 양자"],
  화학: ["화학", "화학Ⅰ", "화학Ⅱ", "물질과 에너지", "화학 반응의 세계"],
  생명과학: ["생명과학", "생명과학Ⅰ", "생명과학Ⅱ", "세포와 물질대사", "생물의 유전"],
  지구과학: ["지구과학", "지구과학Ⅰ", "지구과학Ⅱ", "지구시스템과학", "행성우주과학"],
  체육: ["체육", "체육1", "체육2", "운동과 건강", "스포츠 생활", "스포츠 생활1", "스포츠 생활2", "체육 탐구", "스포츠 문화", "스포츠 과학"],
  음악: ["음악", "음악 연주", "음악 감상과 비평", "음악 연주와 창작", "음악과 미디어"],
  미술: ["미술", "미술 창작", "미술 감상과 비평", "미술과 매체"],
  "기술·가정": ["기술·가정", "가정과학", "생활과학 탐구", "공학 일반", "창의 경영", "농업 생명 과학", "해양 문화와 기술", "지식 재산 일반", "로봇과 공학세계"],
  정보: ["정보", "인공지능 기초", "소프트웨어와 생활", "데이터 과학"],
  한문: ["한문", "한문Ⅰ", "한문Ⅱ", "언어생활과 한자"],
  진로: ["진로와 직업"],
  보건: ["보건"],
  중국어: ["중국어", "중국어Ⅰ", "중국어Ⅱ", "중국어 회화", "중국 문화"],
  일본어: ["일본어", "일본어Ⅰ", "일본어Ⅱ", "일본어 회화", "일본 문화"],
  독일어: ["독일어", "독일어Ⅰ", "독일어Ⅱ", "독일어 회화", "독일 문화"],
  프랑스어: ["프랑스어", "프랑스어Ⅰ", "프랑스어Ⅱ", "프랑스 문화"],
  스페인어: ["스페인어", "스페인어Ⅰ", "스페인어Ⅱ", "스페인어권 문화"],
  러시아어: ["러시아어", "러시아어Ⅰ", "러시아어Ⅱ", "러시아 문화"],
  아랍어: ["아랍어", "아랍어Ⅰ", "아랍어Ⅱ"],
  베트남어: ["베트남어", "베트남어Ⅰ", "베트남어Ⅱ"],
};

/** 띄어쓰기·가운뎃점을 빼고, 끝의 1/2 를 Ⅰ/Ⅱ 로 맞춘다 */
const normSubject = (s: string) =>
  s
    .replace(/\(.*\)$/, "")
    .replace(/[\s·.,ㆍ]/g, "")
    .replace(/1$/, "Ⅰ")
    .replace(/2$/, "Ⅱ");

const DEPT_OF_SUBJECT = new Map<string, string>();
const SUBJECT_KEYS: [string, string][] = [];
for (const [dept, list] of Object.entries(SUBJECTS_BY_DEPT))
  for (const s of list) {
    DEPT_OF_SUBJECT.set(normSubject(s), dept);
    SUBJECT_KEYS.push([normSubject(s), dept]);
  }

/**
 * 과목 이름(잘린 이름 포함)의 교과. 모르거나 여러 교과가 가르치는 과목이면 null.
 * 잘린 이름("사회문")은 앞글자가 같은 과목들이 모두 한 교과일 때만 그 교과.
 */
export function deptOfSubject(subject: string): string | null {
  const key = normSubject(subject.trim());
  if (!key) return null;
  const exact = DEPT_OF_SUBJECT.get(key);
  if (exact) return exact;
  const raw = key.replace(/Ⅰ$/, "1").replace(/Ⅱ$/, "2");
  const hits = new Set(SUBJECT_KEYS.filter(([k]) => k.startsWith(key) || k.startsWith(raw)).map(([, d]) => d));
  return hits.size === 1 ? [...hits][0] : null;
}

/**
 * 선생님이 가르치는 과목들로 교과를 짐작한다: 교과를 알 수 있는 수업 가운데 가장 많은 교과.
 * 1등이 둘 이상이면(예: 국어 3시간, 한문 3시간) 짐작하지 않는다.
 * @param subjects 그 선생님 수업마다 과목 이름(같은 과목이 여러 번 나와도 됨)
 */
export function guessDepartment(subjects: string[]): string | null {
  const count = new Map<string, number>();
  for (const s of subjects) {
    const d = deptOfSubject(s);
    if (d) count.set(d, (count.get(d) ?? 0) + 1);
  }
  const ranked = [...count.entries()].sort((a, b) => b[1] - a[1]);
  if (!ranked.length || (ranked.length > 1 && ranked[0][1] === ranked[1][1])) return null;
  return ranked[0][0];
}

/**
 * 교과가 비어 있는 재직 선생님마다 짐작한 교과. 짐작하지 못한 선생님은 dept 가 null.
 * 수업이 없는 선생님은 넣지 않는다.
 */
export function guessEmptyDepartments(
  teachers: { id: number; name: string; department: string | null; active: boolean }[],
  lessons: { teacherId: number; subjectId: number }[],
  subjectName: (id: number) => string,
): { id: number; name: string; dept: string | null }[] {
  const taught = new Map<number, string[]>();
  for (const l of lessons) (taught.get(l.teacherId) ?? taught.set(l.teacherId, []).get(l.teacherId)!).push(subjectName(l.subjectId));
  return teachers.filter((t) => t.active && !t.department?.trim() && taught.has(t.id)).map((t) => ({ id: t.id, name: t.name, dept: guessDepartment(taught.get(t.id)!) }));
}
