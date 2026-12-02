"use client";

import { useEffect, useId, useRef, useState } from "react";

/** sub: 여러 교과가 섞인 묶음(예술·교양 등)에서 이름 옆에 작게 적는 교과 */
export type TeacherGroup = { dept: string; list: { id: number; name: string; sub?: string }[] };

/**
 * 선생님 고르기: 단추를 누르면 교과별로 펼친 창이 열린다.
 * 교과 이름 아래에 선생님이 한 줄에 한 명씩 놓이고, 맨 위 칸에 이름을 적으면 맞는 선생님만 남는다.
 * @param marked 이름 앞에 ● 를 붙일 선생님(예: 바꾸는 내용에 든 선생님)
 * @param meId 내 이름 옆에 '나'를 붙인다
 * @param allLabel 주면 창 맨 위에 '전체 선생님' 같은 항목을 둔다(고르면 onChange(0))
 */
export default function TeacherPicker({
  groups,
  value,
  onChange,
  marked,
  meId,
  label = "선생님",
  allLabel,
  hideLabel,
}: {
  groups: TeacherGroup[];
  value: number;
  onChange: (id: number) => void;
  marked?: Set<number>;
  meId?: number | null;
  label?: string;
  allLabel?: string;
  /** 위쪽 '선생님' 글자를 숨긴다(시간표 화면처럼 줄 안에 놓을 때) */
  hideLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  /** 창이 화면 오른쪽 밖으로 넘치면 그만큼 왼쪽으로 당긴다(px) */
  const [shift, setShift] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const current = groups.flatMap((g) => g.list).find((t) => t.id === value);
  const text = q.trim();
  const shown = groups.map((g) => ({ ...g, list: text ? g.list.filter((t) => t.name.includes(text)) : g.list })).filter((g) => g.list.length);

  // 열 때 창이 화면 밖으로 넘치지 않게 위치를 맞춘다
  useEffect(() => {
    if (!open) return setShift(0);
    const box = boxRef.current?.getBoundingClientRect();
    const panel = panelRef.current?.getBoundingClientRect();
    if (!box || !panel) return;
    const over = box.left + panel.width - (window.innerWidth - 16);
    setShift(over > 0 ? Math.min(over, box.left - 16) : 0);
  }, [open]);

  // 창 밖을 누르면 닫는다
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function close(focusButton = true) {
    setOpen(false);
    setQ("");
    if (focusButton) btnRef.current?.focus();
  }
  function pick(id: number) {
    onChange(id);
    close();
  }
  /** 방향키: 선생님 이름 단추 사이를 위아래로 옮겨 다닌다 */
  function moveFocus(step: number) {
    const items = [...(gridRef.current?.querySelectorAll<HTMLButtonElement>("button[data-tid]") ?? [])];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[i < 0 ? (step > 0 ? 0 : items.length - 1) : (i + step + items.length) % items.length].focus();
  }

  return (
    <div ref={boxRef} className="relative">
      <span className={hideLabel ? "sr-only" : "label"}>{label}</span>
      <button
        ref={btnRef}
        type="button"
        className="input flex min-h-11 min-w-32 items-center justify-between gap-3 text-left text-[15px]"
        aria-label={`${label}: ${current?.name ?? (allLabel && value === 0 ? allLabel : "고르지 않음")} (누르면 교과별 목록)`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => (open ? close(false) : setOpen(true))}
      >
        <span>
          {current && marked?.has(current.id) ? "● " : ""}
          {current?.name ?? (allLabel && value === 0 ? allLabel : "선생님 고르기")}
        </span>
        <span aria-hidden className="text-xs">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          style={shift ? { left: -shift } : undefined}
          aria-label="선생님 고르기"
          className="absolute top-full left-0 z-40 mt-1 max-h-[70vh] w-[min(46rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-edge bg-white p-3 shadow-lg"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              moveFocus(e.key === "ArrowDown" ? 1 : -1);
            }
          }}
        >
          <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <input
              type="search"
              autoFocus
              value={q}
              aria-label="이름 찾기"
              placeholder="이름 찾기"
              autoComplete="off"
              className="input min-h-10 w-40 text-[15px]"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  const first = shown[0]?.list[0];
                  if (first) pick(first.id);
                }
              }}
            />
            <span className="text-xs text-muted">
              {text && !shown.length ? "맞는 이름이 없습니다" : (
                <>
                  {marked?.size ? "● 바꾸는 내용에 든 선생님 · " : ""}
                  {text ? "Enter: 첫 번째 선생님" : "Esc: 닫기"}
                </>
              )}
            </span>
          </div>
          <div ref={gridRef}>
          {allLabel && !text && (
            <button
              type="button"
              data-tid={0}
              aria-current={value === 0 || undefined}
              className={`mb-3 block min-h-9 w-full rounded-md border px-2 text-center text-[15px] ${value === 0 ? "border-ink bg-ink font-semibold text-white" : "border-line hover:bg-paper focus-visible:bg-paper"}`}
              onClick={() => pick(0)}
            >
              {allLabel}
            </button>
          )}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-3 gap-y-4">
            {shown.map((g) => (
              <div key={g.dept} role="group" aria-label={g.dept}>
                <div className="mb-1 border-b border-line pb-0.5 text-center text-[13px] font-bold">{g.dept}</div>
                {g.list.map((t) => {
                  const on = t.id === value;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      data-tid={t.id}
                      aria-current={on || undefined}
                      className={`block min-h-9 w-full px-1.5 text-center text-[15px] ${on ? "bg-ink font-semibold text-white" : "hover:bg-paper focus-visible:bg-paper"}`}
                      onClick={() => pick(t.id)}
                    >
                      {marked?.has(t.id) ? <span className={on ? "" : "text-[#b42318]"}>● </span> : null}
                      {t.name}
                      {t.sub ? <span className={`ml-1 text-xs ${on ? "text-white/80" : "text-muted"}`}>{t.sub}</span> : null}
                      {t.id === meId ? <span className={`ml-1 text-xs ${on ? "text-white/80" : "text-muted"}`}>나</span> : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
