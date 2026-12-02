/**
 * 창체(창의적 체험활동) 과목인지 이름으로 짐작한다. 과목을 새로 만들 때 기본값으로만 쓰고,
 * 실제 판단은 관리 화면에서 고친 과목의 '창체' 표시를 따른다.
 * 예: 자율활동·진로활동·동아리활동·자율·진로·동아리·창체 → 창체 / 진로와 직업 → 아님
 */
export function looksCreative(name: string): boolean {
  const n = name.replace(/\s+/g, "");
  return /^(자율|진로|동아리?|봉사)(활동)?$/.test(n) || n.includes("창체");
}
