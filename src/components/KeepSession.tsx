"use client";

import { useEffect } from "react";
import { keepSessionAction } from "@/app/(app)/actions";

/** 쓰는 동안 로그인 기간을 늘린다(화면을 열 때 한 번, 서버 액션으로 쿠키를 다시 적는다) */
export default function KeepSession() {
  useEffect(() => {
    keepSessionAction().catch(() => {});
  }, []);
  return null;
}
