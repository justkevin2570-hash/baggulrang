import { josa } from "../josa";
/**
 * 학교 밖 보기에 실명 대신 보이는 '공개 이름'.
 *
 *  - 기본값(앱이 정함): 교과명. 같은 교과 선생님이 둘 이상이면 교과명 + 번호(국어1, 국어2 …, 교사 표 순서).
 *  - 번호는 한 번 정하면 그대로 둔다. 새로 온 선생님은 그 교과의 다음 번호를 받는다.
 *    (혼자라 '국어'였던 선생님은 같은 교과 선생님이 생기면 '국어1'이 된다)
 *  - 교과가 비어 있으면 이름도 비운다(학교 밖 보기에 이름 없이).
 *  - 선생님·관리자가 직접 정한 이름은 그대로 둔다(5자까지, 한글·영문·숫자만, 선생님 실명이 든 이름·남이 쓰는 이름은 안 됨).
 */

export const PUBLIC_NAME_MAX = 5;

export type PublicNameRow = {
  id: number;
  name: string;
  department: string | null;
  active: boolean;
  sortOrder: number | null;
  publicName: string | null;
  publicNameAuto: boolean;
};

/** 화면에 보이지 않는 글자(폭 없는 공백·방향 표시·한글 채움 글자 등) */
export const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/g;

/** 공개 이름 정리: 비슷한 글자를 표준 글자로(NFKC), 보이지 않는 글자 빼기, 앞뒤 공백 빼기(10차 점검 AE7) */
export const cleanPublicName = (s: string) => s.normalize("NFKC").replace(INVISIBLE, "").trim();

const key = (s: string) => cleanPublicName(s).replace(/\s+/g, "").toLowerCase();

/** 공개 이름으로 쓸 수 없는 까닭(글자·실명). 다른 선생님과 겹치는지는 보지 않는다 */
export function unsafePublicName(name: string, teachers: Pick<PublicNameRow, "name">[]): string | null {
  if (!/^[가-힣A-Za-z0-9]+$/.test(name)) return "공개 이름은 한글·영문·숫자만 쓸 수 있습니다(띄어쓰기·기호 없이).";
  const k = key(name);
  if (teachers.some((t) => key(t.name).length >= 2 && k.includes(key(t.name)))) return "선생님 실명이 들어간 이름은 공개 이름으로 쓸 수 없습니다.";
  return null;
}
const deptOf = (t: PublicNameRow) => (t.department ?? "").replace(/\s+/g, "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 앱이 정한 이름이 그 교과의 이름인지, 번호는 몇인지("국어" → 0, "국어2" → 2, 다른 교과면 null) */
function autoNumber(name: string | null, dept: string): number | null {
  if (!name || !dept) return null;
  const m = name.match(new RegExp(`^${esc(dept)}(\\d*)$`));
  if (!m) return null;
  return m[1] ? Number(m[1]) : 0;
}

/**
 * 앱이 정하는 공개 이름을 맞춘다. 바꿀 것만 돌려준다(id → 새 이름, null 은 비움).
 * 재직 해제한 선생님은 그대로 둔다(이름은 남겨 번호가 다시 쓰이지 않게).
 */
export function assignPublicNames(teachers: PublicNameRow[]): Map<number, string | null> {
  const out = new Map<number, string | null>();
  const order = [...teachers].sort((a, b) => (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9) || a.name.localeCompare(b.name, "ko") || a.id - b.id);
  // 이미 쓰는 이름(직접 정한 이름 + 그대로 둘 자동 이름 + 재직 해제한 선생님 이름)
  const taken = new Set<string>();
  const keep = new Map<number, number>(); // 그대로 둘 자동 이름의 번호
  for (const t of order) {
    if (!t.publicNameAuto || !t.active) {
      if (t.publicName) taken.add(key(t.publicName));
      continue;
    }
    const n = autoNumber(t.publicName, deptOf(t));
    if (n != null) {
      keep.set(t.id, n);
      taken.add(key(t.publicName!));
    }
  }
  const byDept = new Map<string, PublicNameRow[]>();
  for (const t of order) {
    if (!t.active || !t.publicNameAuto) continue;
    const d = deptOf(t);
    if (!d) {
      if (t.publicName != null) out.set(t.id, null);
      continue;
    }
    (byDept.get(d) ?? byDept.set(d, []).get(d)!).push(t);
  }
  for (const [dept, list] of byDept) {
    const set = (t: PublicNameRow, name: string) => {
      if (name !== t.publicName) out.set(t.id, name);
      taken.add(key(name));
    };
    // 그 교과에서 이미 쓴 가장 큰 번호(재직 해제한 선생님·직접 정한 이름 포함): 다음 번호는 그 뒤부터
    let max = 0;
    for (const t of teachers) {
      const n = autoNumber(t.publicName, dept);
      if (n) max = Math.max(max, n);
    }
    const fresh = list.filter((t) => !keep.has(t.id));
    if (list.length === 1 && fresh.length === 1 && !taken.has(key(dept))) {
      set(fresh[0], dept);
      continue;
    }
    // 둘 이상: 번호 없는 '국어'는 '국어1'로(1 이 비어 있으면), 새 선생님은 다음 번호
    for (const t of list) {
      if (keep.get(t.id) !== 0 || list.length === 1) continue;
      taken.delete(key(t.publicName!));
      if (!taken.has(key(`${dept}1`))) {
        set(t, `${dept}1`);
        max = Math.max(max, 1);
      } else {
        fresh.push(t);
      }
    }
    for (const t of fresh) {
      let n = max + 1;
      while (taken.has(key(`${dept}${n}`))) n++;
      max = n;
      set(t, `${dept}${n}`);
    }
  }
  return out;
}

/**
 * 직접 정하는 공개 이름 검사. 문제가 없으면 null, 있으면 까닭.
 * @param teacherId 이름을 정하는 선생님
 */
export function publicNameError(raw: string, teacherId: number, teachers: Pick<PublicNameRow, "id" | "name" | "publicName">[]): string | null {
  const name = cleanPublicName(raw);
  if (!name) return null;
  if ([...name].length > PUBLIC_NAME_MAX) return `공개 이름은 ${PUBLIC_NAME_MAX}자까지입니다.`;
  const unsafe = unsafePublicName(name, teachers);
  if (unsafe) return unsafe;
  if (teachers.some((t) => t.id !== teacherId && t.publicName && key(t.publicName) === key(name))) return `${josa(`'${name}'`, "은/는")} 다른 선생님이 쓰고 있습니다.`;
  return null;
}
