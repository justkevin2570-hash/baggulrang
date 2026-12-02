import Link from "next/link";
import { IconArrowRight } from "@tabler/icons-react";
import { and, desc, eq, isNull, like } from "drizzle-orm";
import { db, schema } from "@/db";
import type { SessionUser } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { formatStamp } from "@/lib/timetable/dates";
import { notifyCard, type NotifyTone } from "@/lib/timetable/notifyCard";
import { readNewsAction } from "@/app/(app)/actions";

/** 띠에 보이는 소식 수 */
const SHOW = 3;

/** 소식 종류별 배지 색(PC 알림 상자와 같은 색) */
const TONE: Record<NotifyTone, string> = {
  change: "bg-[#FAECE7] text-[#712B13]",
  request: "bg-[#E6F1FB] text-[#0C447C]",
  ask: "bg-[#FAEEDA] text-[#633806]",
  bad: "bg-[#FCEBEB] text-[#791F1F]",
  info: "bg-[#F1EFE8] text-[#444441]",
};

const openLabel = (url: string) => (url.startsWith("/timetable") ? "시간표에서 보기" : url.startsWith("/requests") ? "신청 내역 보기" : "열기");

/**
 * 시간표 위 '새 소식' 띠: 아직 안 본 소식(내 수업이 바뀜, 신청 결과)을 첫 화면에서 바로 보이게 한다.
 * 소식마다 PC 알림 상자처럼 배지 · 짧은 제목 · 수업마다 한 줄(반·과목 │ 원래 → 바뀐 뒤, 내 수업 먼저)로 보여 준다.
 * 관리자는 '내 수업이 바뀜'만(신청 소식은 신청함 숫자로 충분).
 */
export default async function NewsBand({ user }: { user: SessionUser }) {
  if (user.role === "admin" && !user.teacherId) return null;
  const N = schema.notifications;
  const rows = await db
    .select()
    .from(N)
    .where(and(eq(N.userId, user.id), isNull(N.readAt), user.role === "admin" ? like(N.url, "/timetable%") : undefined))
    .orderBy(desc(N.createdAt))
    .limit(20);
  if (!rows.length) return null;
  const m = await getMaster();
  const me = user.teacherId ? m.names.teacher(user.teacherId) : null;
  return (
    <section aria-labelledby="news-band-h" className="box-warn space-y-2 p-3 text-sm print:hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="news-band-h" className="font-bold">
          새 소식 {rows.length}건
        </h2>
        <Link href="/requests" className="underline underline-offset-4">
          모두 보기
        </Link>
        <form action={readNewsAction} className="ml-auto">
          <button className="btn min-h-9 px-3 text-xs">확인했어요</button>
        </form>
      </div>
      <ul className="space-y-2">
        {rows.slice(0, SHOW).map((n) => {
          const card = notifyCard(n.title, n.body, me);
          const tail = [card.more ? `외 ${card.more}개` : "", card.note ?? ""].filter(Boolean).join(" · ");
          return (
            <li key={n.id} className="rounded-md border border-line bg-white px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${TONE[card.tone]}`}>{card.badge}</span>
                <b className="text-ink">{card.heading}</b>
                <span className="ml-auto text-xs text-muted">{formatStamp(n.createdAt)}</span>
              </div>
              {card.lead && <p className="mt-1 text-xs text-muted">{card.lead}</p>}
              {card.lines.length > 0 && (
                // 화살표 칸은 좌우 여백을 똑같이(px-3): 칸 사이 간격(gap)을 쓰지 않고 화살표 칸에만 여백을 준다
                <div className="mt-2 grid w-fit grid-cols-[auto_auto_auto_auto] items-center gap-y-1">
                  {card.lines.map((l, i) => (
                    <div key={i} className="contents">
                      <span className={`pr-5 ${l.mine ? "font-bold text-ink" : "text-muted"}`}>{l.what}</span>
                      {/* 원래 칸은 오른쪽 정렬: 글이 짧은 줄도 화살표와의 간격이 같게 */}
                      <span className="text-right text-muted">{l.from}</span>
                      <span className="px-3">
                        <IconArrowRight size={15} stroke={2} className={l.mine ? "text-[#D85A30]" : "text-[#b4b2a9]"} aria-hidden />
                      </span>
                      <span className={l.mine ? "font-bold text-ink" : "text-muted"}>{l.to}</span>
                    </div>
                  ))}
                </div>
              )}
              {card.text && <p className="mt-1">{card.text}</p>}
              {(tail || n.url) && (
                <p className="mt-1.5 flex flex-wrap gap-x-2 text-xs text-muted">
                  {tail && <span>{tail}</span>}
                  {tail && n.url && <span aria-hidden>·</span>}
                  {n.url && (
                    <Link href={n.url} className="underline underline-offset-4 hover:text-ink">
                      {openLabel(n.url)} ›
                    </Link>
                  )}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length > SHOW && <p className="text-xs text-muted">외 {rows.length - SHOW}건은 &apos;모두 보기&apos;에서</p>}
    </section>
  );
}
