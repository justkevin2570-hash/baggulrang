"use client";

import { useState } from "react";
import { IconDownload } from "@tabler/icons-react";

/**
 * PC 알림 프로그램 내려받기 단추: 누를 때만 새 연결 코드를 만든다(POST, 10차 점검 AE12).
 * 받은 zip 을 이름을 붙여 저장한다.
 */
export default function NotifyDownload({ again }: { again: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/account/notify-app", { method: "POST" });
      if (!r.ok) throw new Error(await r.text());
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "바꿀랑 알림.zip";
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError("내려받지 못했습니다. 잠시 뒤 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="btn-primary" onClick={run} disabled={busy}>
        <IconDownload size={18} stroke={1.75} aria-hidden />
        {busy ? "만드는 중…" : again ? "다시 내려받기" : "알림 프로그램 내려받기"}
      </button>
      {error && <span className="text-sm text-red-800">{error}</span>}
    </>
  );
}
