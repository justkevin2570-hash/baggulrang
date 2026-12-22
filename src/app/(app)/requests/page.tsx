import ActionForm from "@/components/ActionForm";
import Link from "next/link";
import { IconInbox } from "@tabler/icons-react";
import { redirect } from "next/navigation";
import { and, desc, eq, inArray, isNull, like, notInArray } from "drizzle-orm";
import { db, schema } from "@/db";
import type { RequestStatus } from "@/db/schema";
import { requireUser } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import SubmitButton from "@/components/SubmitButton";
import { addDays, formatStamp, nextSchoolDay, todayKST } from "@/lib/timetable/dates";
import { isReChanged } from "@/lib/server/changes";
import { expirePastRequests } from "@/lib/server/requests";
import { cancel, decide, publish, publishOne, withdraw } from "./actions";
import History from "./History";
import RequestDetail from "@/components/RequestDetail";
import { requestViews, type RequestView } from "@/lib/server/requestView";
import { isPhone } from "@/lib/server/device";
import { PC_ONLY_MESSAGE, PC_ONLY_SHORT } from "@/lib/device";
import { readFlash } from "@/lib/server/flash";
import { josa } from "@/lib/josa";

/** 탭 제목도 메뉴 이름과 같게: 관리자는 신청함, 교사는 신청 내역 */
export async function generateMetadata() {
  const user = await requireUser();
  return { title: user.role === "admin" ? "신청" : "신청 내역" };
}

type Row = typeof schema.changeRequests.$inferSelect;

/** 상태를 쉬운 말로: 기다리는 중 / 반영됨 / 안 됨 */
const STATUS: Record<RequestStatus, { label: string; cls: string; help?: string }> = {
  pending: { label: "기다리는 중", cls: "bg-red-100 text-red-700", help: "관리자 승인을 기다리고 있습니다." },
  approved: { label: "승인됨 · 아직 반영 전", cls: "bg-sky-100 text-sky-800", help: "승인됐습니다. 관리자가 반영하면 시간표가 바뀝니다." },
  applied: { label: "반영됨", cls: "bg-green-100 text-green-800" },
  rejected: { label: "안 됨 · 돌려보냄", cls: "bg-[#fde8e6] text-[#b42318]" },
  withdrawn: { label: "신청 취소함", cls: "bg-slate-100 text-muted" },
  // 까닭(다른 교체가 먼저 됨·행사·시간표 다시 가져오기)은 아래 '까닭' 줄에 따로 적힌다
  expired: { label: "안 됨 · 무효가 됨", cls: "bg-slate-100 text-muted" },
  cancelled: { label: "취소됨 · 원래대로 되돌림", cls: "bg-slate-100 text-muted line-through" },
};

const when = formatStamp;
/** 소식·처리한 신청을 한 번에 보여 주는 수와 '더 보기'로 늘리는 수 */
const NEWS = 30;
const DONE_STEP = 20;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string; tab?: string; q?: string; page?: string; n?: string; dq?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const m = await getMaster();
  const isAdmin = user.role === "admin";
  const history = sp.tab === "history";
  // 관리자의 바뀐 기록은 '기록' 메뉴로 옮겼다
  if (isAdmin && history) redirect(`/records${sp.q ? `?q=${encodeURIComponent(sp.q)}` : ""}`);
  const R = schema.changeRequests;

  // 소식(내 수업이 바뀜, 신청 결과): 교사에게만 보여 주고, 열어 보면 읽음 처리
  const N = schema.notifications;
  // 관리자 겸 교사는 '내 수업이 바뀜' 소식(시간표로 가는 것)만 본다. 신청 소식은 아래 목록이 대신한다
  const news = history || (isAdmin && !user.teacherId)
    ? []
    : await db
        .select()
        .from(N)
        .where(and(eq(N.userId, user.id), isAdmin ? like(N.url, "/timetable%") : undefined))
        .orderBy(desc(N.createdAt))
        .limit(NEWS);
  if (!history) await db.update(N).set({ readAt: new Date() }).where(and(eq(N.userId, user.id), isNull(N.readAt)));

  const phone = await isPhone();
  const head = (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <h1 className="h1">{isAdmin ? "신청" : "신청 내역"}</h1>
        {/* 수업 교체는 PC에서만 */}
        {phone ? (
          <span className="text-sm text-muted">{PC_ONLY_MESSAGE}</span>
        ) : (
          <Link href="/swap" className="btn-primary min-h-11">
            {isAdmin ? "시간표 바꾸기" : "새 교체 신청"}
          </Link>
        )}
      </div>
      {!isAdmin && (
      <nav aria-label="보기" className="flex w-fit overflow-hidden rounded-md border border-edge bg-white">
        <Link href="/requests" aria-current={!history ? "page" : undefined} className={`flex min-h-11 items-center px-5 text-[15px] ${!history ? "bg-ink font-semibold text-white" : "hover:bg-paper"}`}>
          {isAdmin ? "들어온 신청" : "내 신청"}
        </Link>
        <Link href="/requests?tab=history" aria-current={history ? "page" : undefined} className={`flex min-h-11 items-center border-l border-edge px-5 text-[15px] ${history ? "bg-ink font-semibold text-white" : "hover:bg-paper"}`}>
          바뀐 기록
        </Link>
      </nav>
      )}
      {fl.done && (
        <div role="status" className="box p-4 text-[15px] font-semibold">
          {fl.done}
        </div>
      )}
      {fl.error && (
        <div role="alert" className="box-warn p-4 text-sm whitespace-pre-line">
          {fl.error}
        </div>
      )}
    </>
  );

  if (history) return <History head={head} isAdmin={isAdmin} q={(sp.q ?? "").trim().slice(0, 30)} page={Math.max(1, Number(sp.page) || 1)} />;

  // 신청 내용: 수업마다 한 줄 표와 옮겨 가는 그림(아래에서 목록을 읽은 뒤 채운다)
  let views = new Map<number, RequestView>();
  const Item = ({ r, children }: { r: Row; children?: React.ReactNode }) => (
    <li className="flex flex-col gap-3 border-b border-line p-4 last:border-b-0">
      <div className="min-w-0 flex-1 space-y-1.5 text-[15px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`tag ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
          {r.status === "applied" && isReChanged(r.adminComment) && <span className="tag bg-sky-100 text-sky-800">다시 바뀜</span>}
          {isAdmin && <b>{m.names.teacher(r.teacherId)} 선생님</b>}
          {(views.get(r.id)?.others ?? 0) > 0 && <span className="tag bg-amber-100 text-amber-900">다른 선생님 수업 {views.get(r.id)!.others}</span>}
          <span className="text-sm text-muted">
            {r.absenceType && `${r.absenceType} · `}
            {when(r.createdAt)} 신청
          </span>
        </div>
        {views.get(r.id)?.lines.length ? (
          <RequestDetail view={views.get(r.id)!} />
        ) : (
          <ul>
            {r.summary.split(" / ").map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        )}
        {!isAdmin && STATUS[r.status].help && <p className="text-sm text-muted">{STATUS[r.status].help}</p>}
        {r.warnings.length > 0 && (
          <p className="text-sm font-semibold text-[#b42318]">
            주의: {r.warnings.join(", ")}
          </p>
        )}
        {r.reason && <p className="text-sm text-muted">사유: {r.reason}</p>}
        {r.adminComment && (
          <p className="text-sm">
            {r.status === "expired" ? "이유" : "관리자 의견"}: {r.adminComment}
          </p>
        )}
        {/* 글만 보고 정하지 않게: 그 주 시간표를 바로 연다 */}
        <p className="text-sm">
          <Link href={`/timetable?view=teacher&id=${r.teacherId}&date=${r.date}`} className="underline underline-offset-4">
            {isAdmin ? `${m.names.teacher(r.teacherId)} 선생님` : "내"} 그 주 시간표 보기
          </Link>
        </p>
      </div>
      {children && <div className="flex flex-wrap items-start justify-end gap-2">{children}</div>}
    </li>
  );

  const fresh = news.filter((n) => !n.readAt);
  const old = news.filter((n) => n.readAt);
  const NewsBody = ({ n }: { n: (typeof news)[number] }) => (
    <>
      <div className="mt-1 text-sm">
        {n.body.split(" / ").map((s, i) => (
          <div key={i}>{s}</div>
        ))}
      </div>
      {n.url?.startsWith("/timetable") && (
        <Link href={n.url} className="mt-1 inline-block text-sm underline underline-offset-4">
          시간표에서 보기
        </Link>
      )}
    </>
  );

  if (!isAdmin) {
    const rows = await db.select().from(R).where(eq(R.requestedBy, user.id)).orderBy(desc(R.createdAt)).limit(100);
    views = await requestViews(m, rows);
    return (
      <div className="mx-auto flex max-w-[720px] flex-col gap-5">
        {head}
        {fresh.length > 0 && (
          <section aria-labelledby="news-h">
            <h2 id="news-h" className="h2 mb-2">
              새 소식 <span className="mono text-muted">{fresh.length}</span>
            </h2>
            <ul className="box overflow-hidden">
              {fresh.map((n) => (
                <li key={n.id} className={`border-b border-line px-4 py-3 last:border-b-0 ${n.readAt ? "" : "bg-signal-soft"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.readAt && <span className="tag bg-red-100 text-red-700">새 소식</span>}
                    <b>{n.title}</b>
                    <span className="ml-auto text-xs text-muted">{when(n.createdAt)}</span>
                  </div>
                  <NewsBody n={n} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby="mine-h">
          <h2 id="mine-h" className="h2 mb-2">
            내가 낸 신청
          </h2>
          {rows.length === 0 ? (
            <p className="box p-4 text-muted">
              아직 신청한 적이 없습니다. <b className="text-ink">시간표</b>에서 바꿀 수업을 누르거나 위 <b className="text-ink">새 교체 신청</b>을 누르세요.
            </p>
          ) : (
            <ul className="box overflow-hidden">
              {rows.map((r) => (
                <Item key={r.id} r={r}>
                  {(r.status === "pending" || r.status === "approved") && (
                    <ActionForm action={withdraw} blocked={phone ? PC_ONLY_SHORT : undefined}>
                      <input type="hidden" name="id" value={r.id} />
                      <SubmitButton className="btn-danger" confirm="이 신청을 취소할까요? 시간표는 바뀌지 않습니다.">
                        신청 취소
                      </SubmitButton>
                    </ActionForm>
                  )}
                </Item>
              ))}
            </ul>
          )}
        </section>
        {old.length > 0 && (
          <details className="border border-line bg-white">
            <summary className="flex min-h-11 cursor-pointer items-center px-4 text-[15px] font-semibold">
              지난 소식 보기 ({old.length}
              {news.length >= NEWS ? " · 최근 것만" : ""})
            </summary>
            <ul className="border-t border-line">
              {old.map((n) => (
                <li key={n.id} className="border-b border-line px-4 py-3 last:border-b-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <b>{n.title}</b>
                    <span className="ml-auto text-xs text-muted">{when(n.createdAt)}</span>
                  </div>
                  <NewsBody n={n} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    );
  }

  // 수업 시간이 지난 채 남은 신청은 먼저 무효로 돌린다
  await expirePastRequests();
  // 처리한 신청: 처음 20건, '더 보기'로 20건씩. 내용(이름·반·과목)으로 찾을 수 있다
  const doneN = Math.min(500, Math.max(DONE_STEP, Number(sp.n) || DONE_STEP));
  const dq = (sp.dq ?? "").trim().slice(0, 30);
  const [open, doneRows] = await Promise.all([
    db.select().from(R).where(inArray(R.status, ["pending", "approved"])).orderBy(R.createdAt),
    db
      .select()
      .from(R)
      .where(and(notInArray(R.status, ["pending", "approved"]), dq ? like(R.summary, `%${dq.replace(/[%_\\]/g, "")}%`) : undefined))
      .orderBy(desc(R.decidedAt))
      .limit(doneN + 1),
  ]);
  const done = doneRows.slice(0, doneN);
  views = await requestViews(m, [...open, ...done]);
  const doneHref = (n: number) => `/requests?${new URLSearchParams({ ...(dq ? { dq } : {}), n: String(n) })}#done-h`;
  const pending = open.filter((r) => r.status === "pending");
  const approved = open.filter((r) => r.status === "approved");
  // 오늘·다음 수업일 수업이 든 신청: 처리하지 않으면 곧 수업 시간이 지나 무효가 된다
  const soon = nextSchoolDay(addDays(todayKST(), 1));
  const isSoon = (r: (typeof open)[number]) => r.ops.some((op) => op.date <= soon || (op.targetDate != null && op.targetDate <= soon));
  const urgentApproved = approved.filter(isSoon).length;
  const urgentPending = pending.filter(isSoon).length;

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-5">
      {head}

      {fresh.length > 0 && (
        <section aria-labelledby="news-h">
          <h2 id="news-h" className="h2 mb-2">
            내 수업 소식 <span className="mono text-muted">{fresh.length}</span>
          </h2>
          <ul className="box overflow-hidden">
            {fresh.map((n) => (
              <li key={n.id} className="border-b border-line bg-signal-soft px-4 py-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="tag bg-red-100 text-red-700">새 소식</span>
                  <b>{n.title}</b>
                  <span className="ml-auto text-xs text-muted">{when(n.createdAt)}</span>
                </div>
                <NewsBody n={n} />
              </li>
            ))}
          </ul>
        </section>
      )}


      {approved.length > 0 && (
        <section aria-labelledby="pub-h" className="box-warn flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
          <div className="min-w-0 flex-1 basis-72">
            <h2 id="pub-h" className="text-lg font-bold">
              승인한 교체 {approved.length}건이 아직 시간표에 반영되지 않았습니다
            </h2>
            <p className="text-sm">아래 버튼을 눌러야 시간표가 바뀌고 관련 선생님께 소식이 갑니다.</p>
            {urgentApproved > 0 && (
              <p className="mt-1 text-sm font-bold text-[#b42318]">그 가운데 {urgentApproved}건은 오늘·다음 수업일 수업입니다. 반영하지 않은 채 수업 시간이 지나면 신청이 무효가 되고 시간표는 바뀌지 않습니다.</p>
            )}
          </div>
          <ActionForm action={publish} blocked={phone ? PC_ONLY_SHORT : undefined}>
            <SubmitButton className="btn-primary min-h-12 px-6" confirm={`승인한 교체 ${approved.length}건을 시간표에 반영하고 관련 선생님께 알릴까요?`}>
              지금 반영하고 알리기
            </SubmitButton>
          </ActionForm>
        </section>
      )}

      <section aria-labelledby="pend-h">
        <h2 id="pend-h" className="h2 mb-2">
          기다리는 신청 <span className="mono text-muted">{pending.length}</span>
        </h2>
        {urgentPending > 0 && <p className="mb-2 text-sm font-bold text-[#b42318]">오늘·다음 수업일 수업이 든 신청 {urgentPending}건이 있습니다. 수업 시간이 지나면 무효가 되니 먼저 처리해 주세요.</p>}
        {pending.length === 0 ? (
          <p className="box flex items-center gap-2 p-4 text-muted"><IconInbox size={18} stroke={1.75} aria-hidden />기다리는 신청이 없습니다.</p>
        ) : (
          <ul className="box overflow-hidden">
            {pending.map((r) => (
              <Item key={r.id} r={r}>
                <ActionForm action={decide} blocked={phone ? PC_ONLY_SHORT : undefined} className="flex w-full flex-col gap-2 md:w-56">
                  {/* 맨 앞의 꺼 둔 버튼: '남길 말'에서 Enter를 눌러도 승인·돌려보내기가 눌리지 않게 한다 */}
                  <button type="submit" disabled hidden aria-hidden="true" />
                  <input type="hidden" name="id" value={r.id} />
                  <label className="sr-only" htmlFor={`cmt-${r.id}`}>
                    신청한 선생님께 남길 말
                  </label>
                  <input id={`cmt-${r.id}`} name="comment" className="input w-full" placeholder="남길 말(선택)" maxLength={200} />
                  <div className="flex gap-2">
                    <SubmitButton name="do" value="approve" className="btn-primary min-h-11 flex-1 px-4">
                      {m.settings.autoApply ? "승인 · 반영" : "승인"}
                    </SubmitButton>
                    <SubmitButton name="do" value="reject" className="btn-danger min-h-11" confirm="이 신청을 돌려보낼까요? 신청한 선생님께 소식이 갑니다.">
                      돌려보내기
                    </SubmitButton>
                  </div>
                </ActionForm>
              </Item>
            ))}
          </ul>
        )}
      </section>

      {approved.length > 0 && (
        <section aria-labelledby="appr-h">
          <h2 id="appr-h" className="h2 mb-2">
            승인함 · 반영 전 <span className="mono text-muted">{approved.length}</span>
          </h2>
          <ul className="box overflow-hidden">
            {approved.map((r) => (
              <Item key={r.id} r={r}>
                <ActionForm action={publishOne} blocked={phone ? PC_ONLY_SHORT : undefined}>
                  <input type="hidden" name="id" value={r.id} />
                  <SubmitButton className="btn w-full" confirm="이 교체만 지금 시간표에 반영하고 관련 선생님께 알릴까요?">
                    이 건만 반영
                  </SubmitButton>
                </ActionForm>
                <CancelForm id={r.id} label="승인 취소" confirm="승인을 취소할까요? 시간표는 바뀌지 않고, 신청한 선생님께 소식이 갑니다." blocked={phone ? PC_ONLY_SHORT : undefined} />
              </Item>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="done-h">
        <h2 id="done-h" className="h2 mb-2">
          처리한 신청 <span className="text-sm font-normal text-muted">최근 {done.length}건</span>
        </h2>
        <form method="get" action="/requests#done-h" className="mb-2 flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="dq">
            처리한 신청 찾기
          </label>
          <input id="dq" name="dq" defaultValue={dq} className="input min-h-11 w-64" placeholder="선생님 이름·반·과목으로 찾기" maxLength={30} />
          <button className="btn min-h-11">찾기</button>
          {dq && (
            <Link href="/requests#done-h" className="text-sm underline underline-offset-4">
              전체 보기
            </Link>
          )}
        </form>
        {done.length === 0 ? (
          <p className="box p-4 text-muted">{dq ? `${josa(`'${dq}'`, "으로/로")} 찾은 신청이 없습니다.` : "처리한 신청이 없습니다."}</p>
        ) : (
          <ul className="box overflow-hidden">
            {done.map((r) => (
              <Item key={r.id} r={r}>
                {r.status === "applied" && <CancelForm id={r.id} label="취소" confirm="이 교체를 취소하고 시간표를 원래대로 되돌릴까요? 관련 선생님께 소식이 갑니다." blocked={phone ? PC_ONLY_SHORT : undefined} />}
              </Item>
            ))}
          </ul>
        )}
        {doneRows.length > doneN && (
          <Link href={doneHref(doneN + DONE_STEP)} className="btn mt-2 w-full">
            이전 신청 더 보기
          </Link>
        )}
      </section>
    </div>
  );
}

function CancelForm({ id, label, confirm, blocked }: { id: number; label: string; confirm: string; blocked?: string }) {
  return (
    <ActionForm action={cancel} blocked={blocked}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton className="btn-danger" confirm={confirm}>
        {label}
      </SubmitButton>
    </ActionForm>
  );
}
