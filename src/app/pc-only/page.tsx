import { IconArrowRight, IconDeviceDesktop, IconNotebook } from "@tabler/icons-react";
import { getMaster } from "@/lib/server/data";
import { outsideStatus } from "@/lib/server/outsideView";

export const metadata = { title: "PC에서만" };
export const dynamic = "force-dynamic";

/** 휴대폰·태블릿으로 열었을 때: 로그인 화면 대신 보여 준다(middleware 가 이리로 보낸다) */
export default async function PcOnlyPage() {
  const m = await getMaster();
  const outside = outsideStatus();
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="card space-y-4 p-6">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" width={52} height={52} className="h-[52px] w-[52px] shrink-0" />
            <div>
              <h1 className="h1">바꿀랑</h1>
              <p className="text-sm text-slate-500">{m.settings.schoolName} 시간표 · 수업교체</p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-lg bg-faint p-3.5">
            <IconDeviceDesktop size={26} stroke={1.8} aria-hidden className="mt-0.5 shrink-0" />
            <div>
              <p className="text-[17px] font-bold">학교 PC에서만 쓸 수 있습니다</p>
              <p className="mt-1 text-sm text-muted">휴대폰·태블릿에서는 로그인할 수 없습니다.</p>
            </div>
          </div>
          {outside && (
            <a href={outside.url} className="btn-primary min-h-12 w-full">
              휴대폰으로 시간표 보기
              <IconArrowRight size={18} aria-hidden />
            </a>
          )}
        </div>
        <a href="/guide/teacher.html" className="mt-3.5 flex items-center gap-3 rounded-lg border border-line border-l-[5px] border-l-signal bg-white px-3.5 py-3 text-ink hover:bg-faint">
          <IconNotebook size={24} stroke={1.8} aria-hidden className="shrink-0" />
          <span className="flex-1">
            <b className="text-sm">교사용 설명서</b>
            <span className="block text-xs text-muted">시간표 보기 · 교체 신청</span>
          </span>
          <IconArrowRight size={18} aria-hidden className="shrink-0" />
        </a>
      </div>
    </div>
  );
}
