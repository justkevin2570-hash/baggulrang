/** 교사 표 한 줄(form="t{id}" 로 묶인 칸들)을 읽고, 저장한 뒤 지금 값을 새 '처음 값'으로 만든다. 줄별 저장과 '고친 줄 모두 저장'이 함께 쓴다 */

type Field = HTMLInputElement | HTMLSelectElement;

export type TeacherRow = { id: number; name: string; department: string; active: boolean; homeroom: number | null; loginId: string; password: string; publicName?: string };

const fieldsOf = (f: HTMLFormElement) => [...f.elements].filter((e): e is Field => (e instanceof HTMLInputElement || e instanceof HTMLSelectElement) && e.type !== "hidden");

/** 처음 값에서 바뀌었는지 */
function changed(el: Field): boolean {
  if (el instanceof HTMLSelectElement) return [...el.options].some((o) => o.selected !== o.defaultSelected);
  if (el.type === "checkbox") return el.checked !== el.defaultChecked;
  return el.value !== el.defaultValue;
}

export function readRow(f: HTMLFormElement): { dirty: boolean; row: TeacherRow } {
  const fields = fieldsOf(f);
  const get = (n: string) => fields.find((e) => e.name === n);
  return {
    dirty: fields.some(changed),
    row: {
      // 폼 안에 name="id" 칸이 있어 f.id 는 그 칸을 가리킨다: 속성으로 읽는다
      id: Number((f.getAttribute("id") ?? "").slice(1)),
      name: get("name")?.value ?? "",
      department: get("department")?.value ?? "",
      homeroom: Number(get("homeroom")?.value) || null,
      active: (get("active") as HTMLInputElement | undefined)?.checked ?? true,
      loginId: get("loginId")?.value ?? "",
      password: get("password")?.value ?? "",
      publicName: get("publicName")?.value,
    },
  };
}

/** 저장한 줄: 지금 값을 새 '처음 값'으로(다시 눌러도 또 보내지 않게), 비밀번호 칸은 비운다 */
export function markSaved(id: number) {
  const f = document.getElementById(`t${id}`);
  if (!(f instanceof HTMLFormElement)) return;
  for (const el of f.elements) {
    if (el instanceof HTMLSelectElement) for (const o of el.options) o.defaultSelected = o.selected;
    else if (el instanceof HTMLInputElement && el.type === "checkbox") el.defaultChecked = el.checked;
    else if (el instanceof HTMLInputElement && el.type !== "hidden") {
      if (el.name === "password") el.value = "";
      el.defaultValue = el.value;
    }
  }
}
