import { describe, expect, it } from "vitest";
import { groupTeachersByDept } from "@/lib/timetable/teacherGroups";

const T = (id: number, name: string, dept: string | null) => ({ id, name, dept });

describe("선생님 고르기 교과 순서", () => {
  it("정해진 순서: 국어 수학 영어 사회 과학 체육 예술 기술·가정/정보 제2외국어/한문 특수 교양", () => {
    const g = groupTeachersByDept([
      T(1, "가", "보건"), T(2, "나", "미술"), T(3, "다", "국어"), T(4, "라", "정보"), T(5, "마", "일본어"),
      T(6, "바", "수학"), T(7, "사", "체육"), T(8, "아", "영어"), T(9, "자", "과학"), T(10, "차", "사회"), T(11, "카", "특수"),
    ]);
    expect(g.map((x) => x.dept)).toEqual(["국어", "수학", "영어", "사회", "과학", "체육", "예술", "기술·가정/정보", "제2외국어/한문", "특수", "교양"]);
  });

  it("교양에 보건·영양·사서·전문상담·진로가 모이고, 섞인 묶음은 교과를 옆에 적는다", () => {
    const g = groupTeachersByDept([T(1, "진", "진로"), T(2, "보", "보건"), T(3, "사", "사서"), T(4, "상", "전문상담"), T(5, "영", "영양")]);
    expect(g).toHaveLength(1);
    expect(g[0].dept).toBe("교양");
    // 교양 안 순서: 보건 → 영양 → 사서 → 전문상담 → 진로
    expect(g[0].list.map((t) => t.sub)).toEqual(["보건", "영양", "사서", "전문상담", "진로"]);
  });

  it("원어민은 영어, 중국어·한문은 제2외국어/한문, 한 교과뿐인 묶음은 교과를 적지 않는다", () => {
    const g = groupTeachersByDept([T(1, "B", "원어민"), T(2, "A", "영어"), T(3, "중", "중국어"), T(4, "한", "한문"), T(5, "국", "국어")]);
    expect(g.find((x) => x.dept === "영어")!.list.map((t) => t.name)).toEqual(["A", "B"]);
    expect(g.find((x) => x.dept === "제2외국어/한문")!.list).toHaveLength(2);
    expect(g.find((x) => x.dept === "국어")!.list[0].sub).toBeUndefined();
  });

  it("목록에 없는 교과는 교양 뒤에 그 이름으로, 교과가 없으면 맨 끝", () => {
    const g = groupTeachersByDept([T(1, "없", null), T(2, "로", "로봇"), T(3, "보", "보건"), T(4, "국", "국어")]);
    expect(g.map((x) => x.dept)).toEqual(["국어", "교양", "로봇", "교과 없음"]);
  });

  it("빈칸·가운뎃점 모양이 달라도 같은 교과로 본다", () => {
    const g = groupTeachersByDept([T(1, "a", "기술 가정"), T(2, "b", "기술ㆍ가정")]);
    expect(g).toHaveLength(1);
    expect(g[0].dept).toBe("기술·가정/정보");
  });
});
