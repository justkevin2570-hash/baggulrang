"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconBellRinging } from "@tabler/icons-react";
import { NOTIFY_HINT_COOKIE, NOTIFY_HINT_HIDE_DAYS as HIDE_DAYS, type NotifyHintKind } from "@/lib/notifyHint";

const TEXT: Record<NotifyHintKind, { title: string; body: string; button: string }> = {
  none: {
    title: "PC 알림 프로그램을 설치해 보세요",
    body: "내 수업이 바뀌거나 교체 신청 결과가 나오면 브라우저를 닫아 두어도 화면 오른쪽 아래에 알려 드립니다.",
    button: "설치하기",
  },
  never: {
    title: "내려받은 PC 알림 프로그램이 아직 연결되지 않았습니다",
    body: "압축을 푼 폴더에서 install.cmd 를 더블클릭해야 알림이 옵니다.",
    button: "설치 방법 보기",
  },
  idle: {
    title: "PC 알림 프로그램이 일주일 넘게 소식을 확인하지 않았습니다",
    body: "꺼져 있거나 지워졌을 수 있습니다. 시계 옆에 바꿀랑 아이콘이 없으면 다시 내려받아 설치해 주세요.",
    button: "다시 설치하기",
  },
};

/**
 * 선생님 화면 위쪽의 'PC 알림 프로그램 설치' 안내.
 * 서버가 설치 안 함·연결 안 됨·오래 확인 없음일 때만 그린다. 내 계정(설치하는 곳)에서는 감춘다.
 */
export default function NotifyHint({ kind }: { kind: NotifyHintKind }) {
  const [hidden, setHidden] = useState(false);
  const path = usePathname();
  if (hidden || path.startsWith("/account")) return null;
  const t = TEXT[kind];
  const later = () => {
    document.cookie = `${NOTIFY_HINT_COOKIE}=1; max-age=${HIDE_DAYS * 86400}; path=/; samesite=lax`;
    setHidden(true);
  };
  return (
    <section aria-label="PC 알림 안내" className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-orange-200 bg-orange-50 px-4 py-3 text-sm print:hidden">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-white text-orange-700">
        <IconBellRinging size={20} stroke={1.75} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold text-ink">{t.title}</p>
        <p className="text-muted">{t.body}</p>
      </div>
      <div className="flex items-center gap-2">
        <Link href="/account" className="btn-primary min-h-9 px-3 text-sm">
          {t.button}
        </Link>
        <button type="button" onClick={later} className="btn min-h-9 px-3 text-sm" title={`이 브라우저에서 ${HIDE_DAYS}일 동안 안 보이게 합니다`}>
          나중에
        </button>
      </div>
    </section>
  );
}
