"use client";

import { useEffect } from "react";
import { MOBILE_COOKIE, PC_ONLY_PATH, PHONE_MEDIA } from "@/lib/device";

/**
 * PC 처럼 알리는 휴대폰·태블릿을 화면에서 알아본다(iPad 는 맥이라고, 'PC 버전 사이트'는 리눅스 PC 라고 알린다).
 * 알아보면 쿠키를 적고 'PC에서만' 안내로 보낸다. 그 뒤로는 서버(middleware)가 바로 막는다.
 * 터치가 되는 윈도우 노트북·크롬북은 PC 로 둔다.
 */
export default function MobileGate() {
  useEffect(() => {
    if (location.pathname === PC_ONLY_PATH || location.pathname.startsWith("/guide")) return;
    const ua = navigator.userAgent;
    const touch = navigator.maxTouchPoints > 0;
    const ipad = touch && /Macintosh/.test(ua);
    const desktopMode = touch && /X11; Linux/.test(ua) && !/CrOS/.test(ua) && matchMedia("(pointer: coarse)").matches;
    if (!ipad && !desktopMode && !matchMedia(PHONE_MEDIA).matches) return;
    document.cookie = `${MOBILE_COOKIE}=1; path=/; max-age=31536000; samesite=lax`;
    location.replace(PC_ONLY_PATH);
  }, []);
  return null;
}
