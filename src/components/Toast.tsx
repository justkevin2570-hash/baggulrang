"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { IconAlertTriangle, IconCircleCheck, IconX } from "@tabler/icons-react";

type Toast = { id: number; ok: boolean; text: string };
const Ctx = createContext<(ok: boolean, text: string) => void>(() => {});

/** 저장 결과를 화면 아래쪽에 잠깐 띄우는 알림. 잘 됐으면 4초 뒤 사라지고, 오류는 닫을 때까지 남는다 */
export function useToast() {
  return useContext(Ctx);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const seq = useRef(0);
  const close = useCallback((id: number) => setList((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback((ok: boolean, text: string) => {
    const id = ++seq.current;
    // 같은 종류는 새 것 하나만(연달아 저장해도 쌓이지 않게)
    setList((l) => [...l.filter((t) => t.ok !== ok).slice(-2), { id, ok, text }]);
  }, []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2 px-4 print:hidden">
        {list.map((t) => (
          <ToastBox key={t.id} t={t} onClose={() => close(t.id)} />
        ))}
      </div>
    </Ctx.Provider>
  );
}

function ToastBox({ t, onClose }: { t: Toast; onClose: () => void }) {
  useEffect(() => {
    if (!t.ok) return;
    const h = setTimeout(onClose, 4000);
    return () => clearTimeout(h);
  }, [t.ok, onClose]);
  return (
    <div
      role={t.ok ? "status" : "alert"}
      className={`pointer-events-auto flex max-w-[560px] items-start gap-2.5 p-3.5 text-sm shadow-lg ${t.ok ? "box font-semibold" : "box-warn whitespace-pre-line"}`}
    >
      {t.ok ? (
        <IconCircleCheck size={18} stroke={1.75} className="mt-px shrink-0 text-green-700" aria-hidden />
      ) : (
        <IconAlertTriangle size={18} stroke={1.75} className="mt-px shrink-0 text-red-600" aria-hidden />
      )}
      <div className="min-w-0">{t.text}</div>
      <button type="button" onClick={onClose} aria-label="알림 닫기" className="-m-1 ml-1 shrink-0 rounded p-1 text-muted hover:text-ink">
        <IconX size={16} stroke={1.75} aria-hidden />
      </button>
    </div>
  );
}
