/**
 * 관리자: '관련 선생님께 알리기' 체크 칸(기본 켬). 기록만 고칠 때는 끄고 저장한다.
 * name 을 주면 양식(form) 안에서 notifyField·notify 값으로 함께 보낸다.
 */
export default function NotifyCheck({ checked, onChange, names, name }: { checked: boolean; onChange: (v: boolean) => void; names?: string[]; name?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm">
      {name && <input type="hidden" name="notifyField" value="1" />}
      <input type="checkbox" className="mt-0.5 size-4 accent-teal-700" checked={checked} onChange={(e) => onChange(e.target.checked)} {...(name ? { name: "notify", value: "1" } : {})} />
      <span>
        관련 선생님께 알리기
        {names?.length ? <span className="text-muted"> ({names.join("·")} 선생님)</span> : null}
        {!checked && <span className="block text-xs text-muted">알리지 않으면 시간표·기록만 바뀌고 소식은 가지 않습니다(바뀐 기록에 &apos;알리지 않음&apos;으로 남음).</span>}
      </span>
    </label>
  );
}
