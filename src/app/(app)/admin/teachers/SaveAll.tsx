"use client";

import { useState, useTransition } from "react";
import { actionErrorMessage } from "@/lib/actionError";
import { useRouter } from "next/navigation";
import { saveTeacherRows } from "../actions";
import { markSaved, readRow } from "./rowForm";

/**
 * 교사 표에서 고친 줄을 한꺼번에 저장한다(줄마다 저장을 누르지 않아도 되게).
 * 표의 칸들은 줄마다 form="t{id}" 로 묶여 있어, 그 묶음에서 바뀐 줄만 골라 보낸다.
 */
export default function SaveAll() {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; errors?: string[] } | null>(null);

  function run() {
    const rows = [...document.querySelectorAll<HTMLFormElement>('form[id^="t"]')]
      .filter((f) => /^t\d+$/.test(f.getAttribute("id") ?? ""))
      .map(readRow)
      .filter((x) => x.dirty)
      .map((x) => x.row);
    if (!rows.length) return setMsg({ ok: "고친 줄이 없습니다." });
    start(async () => {
      const res = await saveTeacherRows(rows).catch((e: unknown) => ({ saved: 0, savedIds: [] as number[], errors: [actionErrorMessage(e)], left: [] as string[] }));
      setMsg({
        ok: res.saved ? `${res.saved}줄을 저장했습니다.${res.left.length ? ` ${res.left.join(" ")}` : ""}` : undefined,
        errors: res.errors,
      });
      for (const id of res.savedIds) markSaved(id);
      if (res.saved) router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-primary" onClick={run} disabled={busy}>
        {busy ? "저장하는 중…" : "고친 줄 모두 저장"}
      </button>
      {msg?.ok && (
        <span role="status" className="text-sm font-semibold">
          {msg.ok}
        </span>
      )}
      {msg?.errors && msg.errors.length > 0 && (
        <ul role="alert" className="w-full box-warn p-3 text-sm">
          <li className="font-semibold">저장하지 못한 줄 {msg.errors.length}개</li>
          {msg.errors.map((e) => (
            <li key={e}>· {e}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
