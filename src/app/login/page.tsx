import { redirect } from "next/navigation";
import { getUser } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import LoginForm from "./LoginForm";

export const metadata = { title: "로그인" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  if (await getUser()) redirect("/");
  const m = await getMaster();
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-4 p-6">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={52} height={52} className="h-[52px] w-[52px] shrink-0" />
          <div>
            <h1 className="h1">바꿀랑</h1>
            <p className="text-sm text-slate-500">{m.settings.schoolName} 시간표 · 수업교체</p>
          </div>
        </div>
        <LoginForm next={sp.next ?? "/"} />
      </div>
    </div>
  );
}
