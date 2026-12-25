import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { IconArrowRight, IconNotebook } from "@tabler/icons-react";
import { getUser, rememberedAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { isLocalHost } from "@/lib/httpsOnly";
import LoginForm from "./LoginForm";

export const metadata = { title: "로그인" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  if (await getUser()) redirect("/");
  const m = await getMaster();
  // 바탕화면 '바꿀랑 (관리자)' 는 localhost, '바꿀랑 (교사)'·선생님 PC 는 교무실 PC 주소로 연다.
  // 어느 쪽으로 열었는지(또는 이 브라우저로 관리자가 로그인한 적이 있는지)에 따라 설명서 안내만 바꾼다.
  // 로그인·권한과는 상관없다. '관리자 PC' 표시는 관리자 아이콘(localhost)으로 열었을 때만
  const adminPc = isLocalHost((await headers()).get("host"));
  const guide = adminPc || (await rememberedAdmin())
    ? { href: "/guide/admin.html", title: "관리자용 설명서", sub: "설치 · 처음 준비 · 매일 관리", note: "본인 교사 아이디로 쓰는 법은", other: "교사용 설명서", otherHref: "/guide/teacher.html" }
    : { href: "/guide/teacher.html", title: "처음 쓰시나요? 교사용 설명서", sub: "시간표 보기 · 교체 신청", note: "관리자이신가요?", other: "관리자용 설명서", otherHref: "/guide/admin.html" };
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
              {adminPc && <span className="mt-1 inline-block rounded-sm bg-signal px-2 text-xs font-bold leading-5 text-white">관리자 PC</span>}
            </div>
          </div>
          <LoginForm next={sp.next ?? "/"} />
        </div>
        <a
          href={guide.href}
          className="mt-3.5 flex items-center gap-3 rounded-lg border border-line border-l-[5px] border-l-signal bg-white px-3.5 py-3 text-ink hover:bg-faint"
        >
          <IconNotebook size={24} stroke={1.8} aria-hidden className="shrink-0" />
          <span className="flex-1">
            <b className="text-sm">{guide.title}</b>
            <span className="block text-xs text-muted">{guide.sub}</span>
          </span>
          <IconArrowRight size={18} aria-hidden className="shrink-0" />
        </a>
        <p className="mt-2 text-center text-xs text-muted">
          {guide.note}{" "}
          <a href={guide.otherHref} className="underline underline-offset-2">
            {guide.other}
          </a>
        </p>
      </div>
    </div>
  );
}
