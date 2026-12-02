"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * 교실·교무실에 띄워 두는 화면: 몇 분마다 새 내용을 읽어 온다(날짜를 주소에 적지 않았으면 다음 날로도 넘어간다).
 * 화면 구석에 마지막으로 읽은 시각을 적는다.
 */
export default function AutoRefresh({ minutes = 5 }: { minutes?: number }) {
  const router = useRouter();
  const [at, setAt] = useState("");
  useEffect(() => {
    const stamp = () => setAt(new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Seoul" }));
    stamp();
    const refresh = () => {
      router.refresh();
      stamp();
    };
    const id = setInterval(refresh, minutes * 60_000);
    // 다른 창을 보다 돌아오면 바로 새로
    const onShow = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [router, minutes]);
  if (!at) return null;
  return (
    <p className="text-xs text-muted print:hidden" aria-live="polite">
      {at}에 새로 읽음 · {minutes}분마다 저절로 새로 고칩니다
    </p>
  );
}
