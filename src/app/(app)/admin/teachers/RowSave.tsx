"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveTeacherRows } from "../actions";
import { markSaved, readRow } from "./rowForm";

/**
 * 교사 표 한 줄의 '저장': 화면을 새로 불러오지 않고 그 줄만 저장한다(스크롤 위치·다른 줄에서 고치던 값 그대로).
 * 줄의 칸들은 form="t{id}" 로 이 폼에 묶여 있어 칸에서 Enter 를 눌러도 여기로 온다.
 */
export default function RowSave({ id }: { id: number }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  // 화면이 다 준비되기 전에 누르면 브라우저가 칸 값(비밀번호 포함)을 주소에 붙여 보내므로, 준비될 때까지 단추를 막는다
  // (막힌 단추가 있으면 칸에서 Enter 를 눌러도 보내지지 않는다)
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  // '저장됨'은 잠깐만
  useEffect(() => {
    if (!msg?.ok) return;
    const t = setTimeout(() => setMsg(null), 2500);
    return () => clearTimeout(t);
  }, [msg]);

  return (
    <form
      id={`t${id}`}
      method="post"
      className="flex items-center gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        const { dirty, row } = readRow(e.currentTarget);
        if (!dirty) return setMsg({ ok: "바뀐 것 없음" });
        setMsg(null);
        start(async () => {
          try {
            const res = await saveTeacherRows([row]);
            if (res.errors.length) return setMsg({ error: res.errors.join(" ") });
            markSaved(id);
            setMsg({ ok: res.left.length ? `저장됨 · ${res.left.join(" ")}` : "저장됨 ✓" });
            router.refresh();
          } catch {
            setMsg({ error: "저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요." });
          }
        });
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="btn text-xs whitespace-nowrap" disabled={busy || !ready}>
        {busy ? "저장 중…" : "저장"}
      </button>
      {msg?.ok && (
        <span role="status" className="text-xs font-semibold whitespace-nowrap text-green-800">
          {msg.ok}
        </span>
      )}
      {msg?.error && (
        <span role="alert" className="max-w-56 text-xs font-semibold text-red-700">
          {msg.error}
        </span>
      )}
    </form>
  );
}
