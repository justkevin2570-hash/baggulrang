import ActionForm from "@/components/ActionForm";
import Link from "next/link";
import { IconAlertTriangle, IconArrowsExchange, IconCalendarEvent, IconCircleCheck, IconCloudCheck, IconCloudOff, IconListDetails } from "@tabler/icons-react";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster, loadAbsences, untimedPeriods } from "@/lib/server/data";
import { eq, and, inArray, isNotNull } from "drizzle-orm";
import { db, schema, DB_FILE } from "@/db";
import { readUsbStatus } from "@/lib/usbBackup";
import SubmitButton from "@/components/SubmitButton";
import { Notice } from "@/components/AdminHead";
import VacancyList from "@/components/VacancyList";
import RequestDetail from "@/components/RequestDetail";
import { requestViews } from "@/lib/server/requestView";
import { addDays, formatDateLong, formatDateShort, formatStamp, isSchoolDay, todayKST } from "@/lib/timetable/dates";
import { backupOverdue } from "@/lib/backupWarn";
import { loadEvents } from "@/lib/server/eventRows";
import { setAdmin } from "./actions";
import { outsideStatus } from "@/lib/server/outsideView";
import { decide, publish } from "../requests/actions";
import { isPhone } from "@/lib/server/device";
import { PC_ONLY_SHORT } from "@/lib/device";
import { httpsOrigin } from "@/lib/httpsOnly";
import { readFlash } from "@/lib/server/flash";

export const metadata = { title: "오늘" };

/** 관리자 › 오늘: 매일 할 일(신청·대강·복무)과 확인할 것 */
export default async function AdminToday({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; done?: string }> }) {
  const phone = await isPhone();
  const me = await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const m = await getMaster();
  const s = m.settings;
  const today = todayKST();
  // 처음 준비에서 빠뜨리기 쉬운 것
  const untimed = untimedPeriods(m.periods, Math.max(0, ...s.periodsPerDay));
  const teaching = new Set(m.currentLessons.map((l) => l.teacherId));
  const noDept = m.teachers.filter((t) => t.active && teaching.has(t.id) && !t.department);
  // 재직을 해제했는데 맡은 수업이 남은 선생님(그 수업은 학급 시간표에만 보인다)
  const gone = m.teachers.filter((t) => !t.active && teaching.has(t.id));
  // 확인할 것: 짧은 한 줄 + 고치러 가는 단추
  const todo: { text: string; href: string; label: string }[] = [
    untimed.length ? { text: `${untimed.join("·")}교시 시간이 비어 있습니다(시간표 왼쪽에 시작 시각이 안 나옴)`, href: "/admin/settings/school", label: "교시 시간 적기" } : null,
    noDept.length ? { text: `교과가 빈 선생님 ${noDept.length}명(${noDept.slice(0, 3).map((t) => t.name).join(", ")}${noDept.length > 3 ? " …" : ""}): 대강을 맡을 수 없고 자습만 됩니다`, href: "/admin/teachers", label: "교과 적기" } : null,
    gone.length ? { text: `재직을 해제한 선생님에게 수업이 남아 있습니다(${gone.slice(0, 3).map((t) => t.name).join(", ")}${gone.length > 3 ? " …" : ""})`, href: "/admin/lessons", label: "수업 옮기기" } : null,
    !s.termStart || !s.termEnd ? { text: "학기 시작·끝 날짜가 비어 있습니다", href: "/admin/settings/school", label: "학기 적기" } : null,
    s.termEnd && today > s.termEnd ? { text: `학기가 끝났습니다(학기 끝 ${formatDateShort(s.termEnd)}). 새 학기 날짜를 적어 주세요`, href: "/admin/settings/school", label: "학기 적기" } : null,
  ].filter((x): x is { text: string; href: string; label: string } => !!x);

  // 마지막 백업: scripts/backup.ps1 이 성공할 때 적는다. 수업하는 날 하루가 백업 없이 지나가면 알린다(src/lib/backupWarn.ts)
  const backupAt = s.lastBackupAt ? new Date(s.lastBackupAt) : null;
  const backupStamp = backupAt
    ? (() => {
        const k = new Date(backupAt.getTime() + 9 * 3_600_000); // 한국 시각
        const hm = `${String(k.getUTCHours()).padStart(2, "0")}:${String(k.getUTCMinutes()).padStart(2, "0")}`;
        const day = k.toISOString().slice(0, 10);
        return day === today ? `오늘 ${hm}` : `${formatDateShort(day)} ${hm}`;
      })()
    : null;
  const backupText = backupStamp ? `마지막 백업 ${backupStamp}` : "자동 백업 기록이 아직 없습니다(교무실 PC에서 9시~19시 매시 정각에 합니다)";
  // 수업하는 날: 평일 · 학기 안 · 학교 전체가 종일 '수업 하지 않음'인 행사가 아닌 날(주말 · 방학 · 휴업일 뒤에 괜히 알리지 않게)
  const offEvents = (await loadEvents(addDays(today, -60), today)).filter((ev) => ev.cancelsLessons && ev.scope === "all" && ev.periods.length === 0);
  const isClassDay = (d: string) => isSchoolDay(d) && (!s.termStart || d >= s.termStart) && (!s.termEnd || d <= s.termEnd) && !offEvents.some((ev) => d >= ev.dateFrom && d <= ev.dateTo);
  // 한 번도 백업하지 않은 것은 시간표가 들어 있을 때만 알린다(막 설치한 빈 학교는 알리지 않음)
  const backupLate = (backupAt != null || m.currentLessons.length > 0) && backupOverdue(backupAt ? backupAt.getTime() : null, Date.now(), isClassDay);
  if (backupLate)
    todo.push({
      text: backupStamp
        ? `마지막 백업이 ${backupStamp}입니다. 그 뒤로 수업하는 날에 백업이 되지 않았습니다. 교무실 PC가 꺼져 있었거나 백업이 실패하고 있습니다`
        : "자동 백업이 한 번도 되지 않았습니다. 교무실 PC에서 백업이 실패하고 있을 수 있습니다",
      href: "/help#backup",
      label: "백업 방법 보기",
    });
  // USB 백업: PC 디스크가 고장 나도 살릴 수 있게. 한 번도 없거나 7일 넘으면 알린다
  const usb = readUsbStatus(DB_FILE);
  const usbDays = usb ? (Date.now() - Date.parse(usb.at)) / 86_400_000 : null;
  if (usbDays == null) todo.push({ text: "USB 백업을 아직 하지 않았습니다. 교무실 PC가 고장 나면 시간표 자료를 모두 잃을 수 있습니다", href: "/admin/settings#backup", label: "USB 백업" });
  else if (usbDays > 7) todo.push({ text: `마지막 USB 백업이 ${Math.floor(usbDays)}일 전입니다. 교무실 서버 PC에 USB를 꽂아 주세요`, href: "/admin/settings#backup", label: "USB 백업" });

  // http 로 쓰는 학교: 학교 Wi-Fi 에서 휴대폰으로 로그인하면 비밀번호가 평문으로 오간다(AE10)
  if (!httpsOrigin()) todo.push({ text: "지금 http 로 쓰고 있습니다. 학교 Wi-Fi 에서 휴대폰으로 로그인하면 비밀번호가 보일 수 있어 https 켜기를 권합니다", href: "/help#https", label: "https 켜는 법" });

  // 학교 밖 보기: 올리기가 계속 실패하거나 열쇠가 곧 만료되면 알린다
  const outside = outsideStatus();
  if (outside?.lastError && (outside.failures ?? 0) >= 3)
    todo.push({ text: `학교 밖 보기에 시간표를 올리지 못하고 있습니다: ${outside.lastError}`, href: "/admin/settings/school#outside", label: "학교 밖 보기" });
  if (outside?.expiresInDays != null && outside.expiresInDays <= 14)
    todo.push({ text: outside.expiresInDays < 0 ? "학교 밖 보기 열쇠가 만료되어 시간표를 올리지 못합니다" : `학교 밖 보기 열쇠가 ${outside.expiresInDays}일 뒤 만료됩니다(${outside.tokenExpiresAt})`, href: "/admin/settings/school#outside", label: "열쇠 바꾸기" });

  // 들어온 신청: 주의할 점이 없으면 여기서 바로 승인·돌려보내기
  const R = schema.changeRequests;
  const open = await db.select().from(R).where(inArray(R.status, ["pending", "approved"])).orderBy(R.createdAt);
  const waiting = open.filter((r) => r.status === "pending");
  const unpublished = open.filter((r) => r.status === "approved");
  // 신청 카드: 수업마다 한 줄 표와 옮겨 가는 그림
  const views = await requestViews(m, waiting.slice(0, 5));
  const absToday = await loadAbsences(today, today);
  const absNames = [...new Map(absToday.map((a) => [a.teacherId, `${m.names.teacher(a.teacherId)} ${a.type}`])).values()];

  // 선생님과 연결된 관리자 계정: 관리자 계정은 관리 전용으로 따로 쓰고, 선생님은 교사용 아이디로 쓴다
  const linked = await db
    .select({ id: schema.users.id, loginId: schema.users.loginId, teacherId: schema.users.teacherId })
    .from(schema.users)
    .where(and(eq(schema.users.role, "admin"), isNotNull(schema.users.teacherId)));

  const quick = [
    // 수업 교체는 PC에서만
    ...(phone ? [] : [{ href: "/swap", label: "교체하기", Icon: IconArrowsExchange, primary: true }]),
    { href: "/events", label: "행사 넣기", Icon: IconCalendarEvent },
    { href: `/changes?date=${today}`, label: "오늘 바뀐 수업", Icon: IconListDetails },
  ];
  const nothing = !waiting.length && !unpublished.length && !todo.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <h1 className="h1">{formatDateLong(today)}</h1>
        <div className="flex flex-wrap gap-2">
          {quick.map((q) => (
            <Link key={q.href} href={q.href} className={`${q.primary ? "btn-primary" : "btn"} min-h-11`}>
              <q.Icon size={18} stroke={1.75} aria-hidden />
              {q.label}
            </Link>
          ))}
        </div>
      </div>
      <Notice error={fl.error} saved={!!fl.done}>
        {fl.done}
      </Notice>

      <section aria-label="할 일" className="box">
        {waiting.slice(0, 5).map((r) => {
          const view = views.get(r.id);
          return (
            <div key={r.id} className="space-y-3 border-b border-line px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-8 rounded-sm bg-red-100 px-2 text-center text-sm font-semibold text-red-700">신청</span>
                <b className="text-[15px]">{m.names.teacher(r.teacherId)}</b>
                <span className="text-sm text-muted">
                  수업 {r.ops.length}개 · {formatStamp(r.createdAt)} 신청
                </span>
                {view && view.others > 0 && <span className="tag bg-amber-100 text-amber-900">다른 선생님 수업 {view.others}</span>}
                {r.warnings.length > 0 && <span className="tag">주의 {r.warnings.length}</span>}
              </div>
              {view ? <RequestDetail view={view} /> : <div className="text-[15px]">{r.summary}</div>}
              {r.reason && <p className="text-sm text-muted">사유: {r.reason}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                {r.warnings.length > 0 ? (
                  <Link href="/requests" className="btn min-h-10">
                    주의 보고 정하기
                  </Link>
                ) : (
                  <ActionForm action={decide} blocked={phone ? PC_ONLY_SHORT : undefined} className="flex gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="back" value="/admin" />
                    <SubmitButton name="do" value="reject" className="btn-danger min-h-10" confirm="이 신청을 돌려보낼까요? 신청한 선생님께 소식이 갑니다.">
                      돌려보내기
                    </SubmitButton>
                    <SubmitButton name="do" value="approve" className="btn-primary min-h-10 px-5">
                      {s.autoApply ? "승인 · 반영" : "승인"}
                    </SubmitButton>
                  </ActionForm>
                )}
              </div>
            </div>
          );
        })}
        {waiting.length > 5 && (
          <Link href="/requests" className="block border-b border-line px-4 py-2.5 text-sm underline underline-offset-4">
            기다리는 신청 {waiting.length}건 모두 보기
          </Link>
        )}
        {unpublished.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-line bg-signal-soft px-4 py-3">
            <span className="min-w-8 rounded-sm bg-red-100 px-2 text-center text-sm font-semibold text-red-700">{unpublished.length}</span>
            <div className="min-w-0 flex-1 basis-60 text-[15px]">승인했지만 아직 시간표에 반영하지 않은 교체</div>
            <ActionForm action={publish} blocked={phone ? PC_ONLY_SHORT : undefined}>
              <input type="hidden" name="back" value="/admin" />
              <SubmitButton className="btn-primary min-h-10" confirm={`승인한 교체 ${unpublished.length}건을 시간표에 반영하고 관련 선생님께 알릴까요?`}>
                지금 반영하고 알리기
              </SubmitButton>
            </ActionForm>
          </div>
        )}
        {todo.map((t) => (
          <div key={t.text} className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
            <span className="grid h-7 w-8 place-items-center rounded-sm bg-amber-100 text-amber-800">
              <IconAlertTriangle size={17} stroke={1.75} aria-label="확인할 것" />
            </span>
            <div className="min-w-0 flex-1 basis-60 text-[15px]">{t.text}</div>
            <Link href={t.href} className="btn min-h-10">
              {t.label}
            </Link>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm text-muted">
          <span className="inline-flex items-center gap-1.5">
            {nothing && <IconCircleCheck size={17} stroke={1.75} className="text-green-700" aria-hidden />}
            {nothing ? "지금 처리할 신청이나 확인할 것은 없습니다." : `기다리는 신청 ${waiting.length}건`}
          </span>
          <span>오늘 복무: {absNames.length ? absNames.join(", ") : "없음"}</span>
          <span className="ml-auto inline-flex items-center gap-1.5">
            {backupAt && !backupLate ? <IconCloudCheck size={17} stroke={1.75} aria-hidden /> : <IconCloudOff size={17} stroke={1.75} className="text-amber-700" aria-hidden />}
            {backupText}
          </span>
        </div>
      </section>

      <VacancyList pending={new Set(waiting.flatMap((r) => r.ops.map((op) => `${op.lessonId}@${op.date}`)))} />

      {linked.length > 0 && (
        <section aria-label="관리자 계정 정리" className="box-warn p-4 text-sm">
          <b>선생님과 연결된 관리자 계정이 있습니다.</b> 관리자 계정은 관리 전용으로 따로 쓰고, 선생님은 교사용 아이디로 신청합니다. 관리 › 교사 · 계정 아래 &lsquo;관리자 계정&rsquo;에서 관리 전용 계정을 만든 뒤 교사로 돌려 주세요.
          <ul className="mt-2 space-y-1.5">
            {linked.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3">
                <span>
                  {m.names.teacher(u.teacherId)} 선생님 (아이디 {u.loginId})
                </span>
                {u.id !== me.id ? (
                  <ActionForm action={setAdmin}>
                    <input type="hidden" name="userId" value={u.id} />
                    <input type="hidden" name="role" value="teacher" />
                    <input type="hidden" name="back" value="/admin" />
                    <SubmitButton className="btn text-xs" confirm={`${m.names.teacher(u.teacherId)} 선생님 계정을 교사로 돌릴까요? 관리 메뉴가 사라지고 교사 화면으로 바뀝니다.`}>
                      교사로 돌리기
                    </SubmitButton>
                  </ActionForm>
                ) : (
                  <span className="text-xs text-muted">지금 로그인한 계정이라 다른 관리자 계정으로 들어와 돌리세요</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
