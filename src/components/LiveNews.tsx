"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/** 탭 제목 앞 "(3) " 숫자 */
const PREFIX = /^\(\d+\)\s/;

/**
 * 화면 안 자동 새로 고침: 30초마다(다른 창을 보다 돌아오면 바로) 새 소식이 있는지 묻고,
 * 있으면 F5 없이 화면(위 메뉴 숫자·신청 목록 등)을 새로 그린다. 탭 제목에도 확인할 것 수를 붙인다.
 * @param sig 지금 화면을 그릴 때의 소식 상태(바뀌면 새로 그림), badge 위 메뉴 숫자
 */
export default function LiveNews({ sig, badge }: { sig: string; badge: number }) {
  const router = useRouter();
  const path = usePathname();
  const last = useRef(sig);
  const count = useRef(badge);

  // 화면을 새로 그리면(새로 고침·이동) 그때 상태를 기준으로
  useEffect(() => {
    last.current = sig;
    count.current = badge;
  }, [sig, badge]);

  // 탭 제목: 화면을 옮길 때마다 Next 가 제목을 다시 쓰므로 바뀔 때마다 숫자를 다시 붙인다
  useEffect(() => {
    const apply = () => {
      const base = document.title.replace(PREFIX, "");
      const want = count.current > 0 ? `(${count.current}) ${base}` : base;
      if (document.title !== want) document.title = want;
    };
    apply();
    const el = document.querySelector("title");
    const mo = el ? new MutationObserver(apply) : null;
    if (el && mo) mo.observe(el, { childList: true, characterData: true, subtree: true });
    return () => mo?.disconnect();
  }, [path, badge]);

  useEffect(() => {
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const r = await fetch("/api/notify?since=-1", { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { sig: string; badge: number };
        if (j.sig !== last.current) {
          last.current = j.sig;
          count.current = j.badge;
          router.refresh();
        }
      } catch {
        // 교무실 PC가 잠깐 꺼져 있어도 조용히 다음에 다시
      } finally {
        busy = false;
      }
    };
    const id = setInterval(check, 30_000);
    const onShow = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [router]);

  return null;
}
