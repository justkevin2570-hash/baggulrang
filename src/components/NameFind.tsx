"use client";

import { useId, useState } from "react";

/**
 * 이름으로 찾기: 몇 글자 적으면 맞는 이름이 목록으로 나오고, 고르면(또는 다 적고 Enter) 그 사람으로 넘어간다.
 * 이름이 같은 사람은 "이름 (교과)"로 구분한다.
 */
export default function NameFind({ people, onPick, placeholder = "이름 찾기", className = "inline-flex" }: { people: { id: number; name: string; group?: string | null }[]; onPick: (id: number) => void; placeholder?: string; className?: string }) {
  const listId = useId();
  const [text, setText] = useState("");
  const [miss, setMiss] = useState(false);
  const count = new Map<string, number>();
  for (const p of people) count.set(p.name, (count.get(p.name) ?? 0) + 1);
  const label = (p: { name: string; group?: string | null }) => ((count.get(p.name) ?? 0) > 1 && p.group ? `${p.name} (${p.group})` : p.name);
  const find = (v: string, loose: boolean) => {
    const q = v.trim();
    if (!q) return undefined;
    const exact = people.find((p) => label(p) === q);
    // 적는 중(Enter 전): 더 긴 다른 이름의 앞부분이면 아직 넘어가지 않는다(예: '김민'과 '김민준')
    if (!loose) return exact && !people.some((p) => p !== exact && label(p).startsWith(q)) ? exact : undefined;
    if (exact) return exact;
    // Enter: 한 사람만 맞으면 그 사람으로
    const hits = people.filter((p) => p.name.includes(q));
    return hits.length === 1 ? hits[0] : undefined;
  };
  const go = (v: string, loose: boolean) => {
    const p = find(v, loose);
    if (p) {
      setText("");
      setMiss(false);
      onPick(p.id);
    } else if (loose) setMiss(!!v.trim());
  };
  return (
    <span className={`items-center gap-1 ${className}`}>
      <input
        type="search"
        list={listId}
        value={text}
        aria-label={placeholder}
        placeholder={placeholder}
        autoComplete="off"
        className={`input min-h-11 w-28 text-[15px] sm:w-36 ${miss ? "border-[#b42318]" : ""}`}
        onChange={(e) => {
          setText(e.target.value);
          setMiss(false);
          // 목록에서 고르면 바로 넘어간다
          go(e.target.value, false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            go(text, true);
          }
        }}
      />
      <datalist id={listId}>
        {people.map((p) => (
          <option key={p.id} value={label(p)} />
        ))}
      </datalist>
      {miss && (
        <span role="status" className="text-xs text-[#b42318]">
          한 명으로 좁혀지지 않습니다
        </span>
      )}
    </span>
  );
}
