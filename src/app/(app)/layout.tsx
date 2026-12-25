import type { Metadata } from "next";
import Link from "next/link";
import LiveNews from "@/components/LiveNews";
import { notifyTokenStatus, pollNotifications } from "@/lib/server/notifyApp";
import { cookies } from "next/headers";
import NotifyHint from "@/components/NotifyHint";
import { NOTIFY_HINT_COOKIE, notifyHintKind } from "@/lib/notifyHint";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { canManageEvents, isSharedSession, needsExtend, requireUser } from "@/lib/server/auth";
import KeepSession from "@/components/KeepSession";
import { formatStamp } from "@/lib/timetable/dates";
import { expirePastRequests } from "@/lib/server/requests";
import { getMaster } from "@/lib/server/data";
import NavLinks from "@/components/NavLinks";
import PasswordForm from "@/components/PasswordForm";
import { ToastProvider } from "@/components/Toast";
import { logoutAction } from "./actions";
import { isPhone } from "@/lib/server/device";

/**
 * 관리자로 로그인한 창은 탭 제목 끝을 '바꿀랑 관리자'로 한다.
 * 관리자 선생님이 관리자 창과 교사 창을 함께 띄워 쓸 때 탭만 보고도 구분하게.
 */
export async function generateMetadata(): Promise<Metadata> {
  const user = await requireUser({ allowTemporaryPassword: true });
  return user.role === "admin" ? { title: { template: "%s | 바꿀랑 관리자", absolute: "바꿀랑 관리자" } } : {};
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser({ allowTemporaryPassword: true });
  const m = await getMaster();
  // 관리자가 정해 준 비밀번호로 처음 들어왔으면 먼저 본인 비밀번호로 바꾼다
  if (user.mustChangePassword) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="w-full max-w-md space-y-4">
          <div>
            <h1 className="h1">비밀번호를 먼저 바꿔 주세요</h1>
            <p className="mt-1 text-sm text-muted">
              {m.settings.schoolName} · 아이디 {user.loginId}. 관리자가 정해 준 비밀번호입니다. 본인만 아는 비밀번호로 바꾼 뒤에 쓸 수 있습니다.
            </p>
          </div>
          <PasswordForm forced />
          <form action={logoutAction}>
            <button className="text-sm text-muted underline underline-offset-4">로그아웃</button>
          </form>
        </div>
      </div>
    );
  }
  const [{ unread }] = await db
    .select({ unread: sql<number>`count(*)` })
    .from(schema.notifications)
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
  // 수업 시간이 지난 채 남은 신청은 무효로 돌린 뒤에 센다
  await expirePastRequests();
  // 관리자: 처리할 신청(승인 대기 + 알림 전) 수
  const [{ open }] =
    user.role === "admin"
      ? await db.select({ open: sql<number>`count(*)` }).from(schema.changeRequests).where(inArray(schema.changeRequests.status, ["pending", "approved"]))
      : [{ open: 0 }];

  // 관리자 겸 교사: 아직 안 본 '내 수업이 바뀜' 소식
  const [{ mineUnread }] =
    user.role === "admin" && user.teacherId
      ? await db
          .select({ mineUnread: sql<number>`count(*)` })
          .from(schema.notifications)
          .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt), sql`${schema.notifications.url} like '/timetable%'`))
      : [{ mineUnread: 0 }];

  // 화면 안 자동 새로 고침의 기준(새 소식 상태)
  const live = await pollNotifications(user, -1);

  // 선생님 화면: PC 알림 프로그램을 안 깔았거나 오래 연결이 없으면 위쪽에 설치 안내.
  // 공용 PC 로그인에는 깔 일이 없고, '나중에'를 누른 브라우저에는 한동안 안 띄운다
  const hint =
    user.role === "teacher" && !isSharedSession(user) && !(await cookies()).has(NOTIFY_HINT_COOKIE) ? notifyHintKind(await notifyTokenStatus(user.id)) : null;

  // 신청함 숫자: 관리자는 처리할 신청, 교사는 아직 안 본 소식
  // 관리자는 관리 전용 메뉴(선생님 일은 교사용 아이디로), 선생님은 그대로
  // 수업 교체는 PC에서만: 휴대폰에서는 '교체' 메뉴를 두지 않는다
  const phone = await isPhone();
  const links =
    user.role === "admin"
      ? [
          // 자주 하는 일 순서로 넷: 오늘(할 일·신청) · 시간표(보기·바꾸기) · 기록 · 관리(기초 자료·학사·학교)
          { href: "/admin", label: "오늘", badge: open + mineUnread, exact: true, also: ["=/requests"] },
          { href: "/timetable", label: "시간표", also: ["/swap", "/changes"] },
          { href: "/records", label: "기록", also: ["/requests/history"] },
          { href: "/admin/settings", label: "관리", also: ["/admin/lessons", "/admin/import", "/admin/teachers", "/admin/basics", "/admin/absences", "/admin/blocks", "/events"] },
        ]
      : [
          { href: "/timetable", label: "시간표" },
          ...(phone ? [] : [{ href: "/swap", label: "교체" }]),
          // 신청 내역을 열면 그 화면이 소식을 읽음으로 바꾸므로, 숫자도 바로 지운다(clearOnVisit)
          { href: "/requests", label: "신청 내역", badge: unread, clearOnVisit: true },
          ...(canManageEvents(user) ? [{ href: "/events", label: "행사" }] : []),
        ];

  return (
    <div className="flex min-h-screen flex-col">
      {/* 관리자 창은 머리띠 아래에 노란 선과 '관리자' 표시: 교사 창과 함께 띄워도 어느 창인지 바로 보이게 */}
      <header className={`sticky top-0 z-40 bg-head text-white print:hidden border-b-[5px] ${user.role === "admin" ? "border-[#ffcf3f]" : "border-head-deep"}`}>
        <div className="mx-auto flex w-full max-w-[1080px] flex-wrap items-center gap-x-8 px-4 sm:px-8">
          <Link href="/timetable" className="flex h-14 items-center gap-2.5 jua text-xl text-white lg:h-[60px]">
            {m.settings.schoolName}
            {user.role === "admin" && <span className="rounded-full bg-[#ffcf3f] px-2.5 py-0.5 text-[14px] leading-snug text-ink">관리자</span>}
          </Link>
          <NavLinks links={links} sig={live.sig} />
          <div className="ml-auto flex min-h-14 items-center gap-3 text-sm lg:ml-0 lg:min-h-[60px] lg:gap-5">
            {/* 공용 PC 로그인: 쓰고 나면 로그아웃하라고 알려 준다 */}
            {isSharedSession(user) && (
              <span className="tag bg-amber-100 text-amber-800" title={`공용 PC로 로그인했습니다. ${formatStamp(user.sessionExpires)}에 자동으로 로그아웃됩니다. 다 쓰면 로그아웃을 눌러 주세요.`}>
                공용 PC
              </span>
            )}
            {/* 관리자 전용 계정(선생님과 연결 안 됨)은 이름 없이 "관리자"만 */}
            <Link href="/account" className="max-w-[9rem] truncate text-white hover:underline" title="내 계정 · 비밀번호 바꾸기">
              {user.role === "admin" && !user.teacherId ? (
                "관리자"
              ) : (
                <>
                  {user.name}
                  {user.role === "admin" && <span className="text-[#d6e4fb]"> · 관리자</span>}
                </>
              )}
            </Link>
            <Link href="/help" className="min-h-11 content-center text-[13px] text-[#d6e4fb] hover:text-white hover:underline">
              도움말
            </Link>
            {/* 휴대폰에서는 이름을 누르면 같은 곳으로 가므로 감춘다 */}
            <Link href="/account" className="hidden min-h-11 content-center text-[13px] text-[#d6e4fb] hover:text-white hover:underline sm:block">
              내 계정
            </Link>
            <form action={logoutAction}>
              <button className="min-h-11 text-[13px] text-[#d6e4fb] hover:text-white hover:underline">로그아웃</button>
            </form>
          </div>
        </div>
      </header>
      <ToastProvider>
        <main className="mx-auto w-full max-w-[1080px] px-4 py-5 has-[[data-wide-page]]:max-w-[1520px] sm:px-8 sm:py-10">
          {hint && <NotifyHint kind={hint} />}
          {children}
        </main>
      </ToastProvider>
      {/* 새 소식이 오면 F5 없이 화면을 새로 그리고, 탭 제목에 숫자를 붙인다 */}
      <LiveNews sig={live.sig} badge={live.badge} />
      {needsExtend(user) && <KeepSession />}
    </div>
  );
}
