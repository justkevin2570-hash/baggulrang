import Link from "next/link";
import { IconBriefcase, IconCalendar, IconCalendarTime, IconCheck, IconFileSpreadsheet, IconLock, IconSchool, IconSettings, IconTable, IconUsers, type Icon } from "@tabler/icons-react";
import { and, eq, isNotNull } from "drizzle-orm";
import path from "node:path";
import { db, schema, DB_FILE } from "@/db";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";

export const metadata = { title: "관리" };

type Card = { href: string; title: string; desc: string; Icon: Icon; tone: string };

/** 관리 칸 아이콘 바탕색(연한 바탕 + 같은 계열 진한 아이콘) */
const TONE = {
  sky: "bg-sky-50 text-sky-700",
  teal: "bg-teal-50 text-teal-700",
  amber: "bg-amber-50 text-amber-700",
  emerald: "bg-emerald-50 text-emerald-700",
  indigo: "bg-indigo-50 text-indigo-700",
  orange: "bg-orange-50 text-orange-700",
  violet: "bg-violet-50 text-violet-700",
  rose: "bg-rose-50 text-rose-700",
  stone: "bg-stone-100 text-stone-600",
};

/**
 * 관리자 › 관리: 자주 쓰는 순서로 세 묶음(수시로 · 학기마다 · 처음 한 번).
 * 처음 준비가 끝나지 않았으면 맨 위에 준비 체크리스트를 보여 주고, 다 끝나면 숨긴다.
 */
export default async function SettingsHub() {
  await requireAdmin();
  const m = await getMaster();
  const s = m.settings;

  // 처음 준비 체크리스트
  const teaching = new Set(m.currentLessons.map((l) => l.teacherId));
  const active = m.teachers.filter((t) => t.active);
  const noDept = active.filter((t) => teaching.has(t.id) && !t.department).length;
  const withAccount = new Set(
    (await db.select({ teacherId: schema.users.teacherId }).from(schema.users).where(and(isNotNull(schema.users.teacherId), eq(schema.users.role, "teacher")))).map((u) => u.teacherId),
  );
  const noAccount = active.filter((t) => !withAccount.has(t.id)).length;
  const steps = [
    { done: s.schoolName !== "우리고등학교" && !!s.termStart && !!s.termEnd, label: "학교 이름·학기", todo: "학교 설정", href: "/admin/settings/school" },
    { done: m.currentLessons.length > 0, label: "시간표 넣기", todo: "엑셀 올리기", href: "/admin/import" },
    { done: active.length > 0 && noDept === 0, label: "선생님 교과", todo: noDept ? `교과 ${noDept}명 남음` : "선생님 넣기", href: "/admin/teachers" },
    { done: active.length > 0 && noAccount === 0, label: "계정 나눠 주기", todo: noAccount ? `계정 ${noAccount}명 남음` : "선생님 넣기", href: "/admin/teachers" },
  ];
  const doneN = steps.filter((x) => x.done).length;

  // 백업 폴더: scripts/backup.ps1 은 DB 가 든 자료 폴더 안 backups 에 쌓는다(학교 PC 면 C:\BaggulrangData\backups)
  const backupDir = path.join(path.dirname(DB_FILE), "backups");

  const blocked = new Set(m.teacherBlocks.map((b) => b.teacherId)).size;
  const groups: { title: string; hint: string; cards: Card[] }[] = [
    {
      title: "수시로",
      hint: "휴업일·시험, 겸임, 병가·출장 연락",
      cards: [
        { href: "/events", title: "학사 일정", desc: "휴업일·시험·행사, 요일 바꾸기", Icon: IconCalendar, tone: TONE.teal },
        { href: "/admin/blocks", title: "교체 불가 시간", desc: blocked ? `겸임 등 ${blocked}명` : "겸임 등 매주 옮기면 경고할 시간", Icon: IconLock, tone: TONE.amber },
        { href: "/admin/absences", title: "복무", desc: "출장·병가·연가 적기 · 고치기 · 지우기", Icon: IconBriefcase, tone: TONE.sky },
      ],
    },
    {
      title: "학기마다",
      hint: "새 학기 시간표, 학기 중 변경",
      cards: [
        { href: "/admin/import", title: "시간표 양식 가져오기", desc: "양식 내려받기 · 올리기 · AI로 옮기기", Icon: IconFileSpreadsheet, tone: TONE.emerald },
        { href: "/admin/lessons", title: "기본 시간표 편집", desc: "한두 칸 바꿀 때 · 세트수업 옮기기", Icon: IconTable, tone: TONE.indigo },
        { href: "/admin/settings/school", title: "학기 날짜", desc: s.termStart && s.termEnd ? `${s.termStart} ~ ${s.termEnd}` : "학기 시작·끝 적기", Icon: IconCalendarTime, tone: TONE.orange },
      ],
    },
    {
      title: "처음 한 번 · 가끔",
      hint: "사람과 기초 자료, 학교 정보",
      cards: [
        { href: "/admin/teachers", title: "교사 · 계정", desc: `선생님 ${active.length}명 · 교과·담임·잠금 풀기 · 수업 넘기기`, Icon: IconUsers, tone: TONE.violet },
        { href: "/admin/basics", title: "학급 · 과목 · 특별실", desc: `학급 ${m.classes.length} · 과목 ${m.subjects.length} · 특별실 ${m.rooms.length}`, Icon: IconSchool, tone: TONE.rose },
        { href: "/admin/settings/school", title: "학교 설정", desc: "학교 이름·교시 시간·결재란·학생용 보기", Icon: IconSettings, tone: TONE.stone },
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <div className="border-b border-line pb-4">
        <h1 className="h1">관리</h1>
        <p className="mt-1 text-sm text-muted">자주 쓰는 것부터 위에 있습니다. 매일 하는 신청 승인·대강은 &lsquo;오늘&rsquo;, 지난 교체와 결재용 표는 &lsquo;기록&rsquo;에 있습니다.</p>
      </div>

      {doneN < steps.length && (
        <section aria-label="처음 준비" className="box-warn p-4">
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
            <h2 className="h2">처음 준비</h2>
            <span className="text-sm text-muted">
              {steps.length}단계 중 {doneN}단계 끝남 · 다 끝나면 이 칸은 사라집니다
            </span>
          </div>
          <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((x, i) => (
              <li key={x.label}>
                <Link href={x.href} className={`flex min-h-14 items-center gap-3 rounded-md border px-3 py-2 ${x.done ? "border-line bg-white text-muted" : "border-edge bg-white font-semibold hover:bg-paper"}`}>
                  <span className={`mono grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm ${x.done ? "bg-ink text-white" : "border border-edge bg-white"}`}>{x.done ? <IconCheck size={16} stroke={2.25} aria-label="끝남" /> : i + 1}</span>
                  <span className="min-w-0">
                    {x.label}
                    {!x.done && <span className="block text-xs font-normal text-[#b83a12]">{x.todo}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="h2">{g.title}</h2>
            <span className="text-sm text-muted">{g.hint}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.cards.map((c) => (
              <Link key={c.title} href={c.href} className="card flex items-start gap-3 hover:border-edge hover:bg-faint">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-md ${c.tone}`}>
                  <c.Icon size={22} stroke={1.75} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[17px] font-semibold">{c.title}</span>
                  <span className="block text-sm text-muted">{c.desc}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}

      <p className="border-t border-line pt-4 text-sm text-muted">
        <b className="font-semibold text-ink">백업</b>은 교무실 서버 PC가 9시~17시 매시 정각과 업데이트 직전에 저절로 합니다(30일 보관). 백업 파일은 그 PC의{" "}
        <span className="mono rounded bg-faint px-1.5 py-0.5 text-ink">{backupDir}</span> 폴더에 있습니다. 되살리기와 USB 복사는{" "}
        <Link href="/help#backup" className="underline underline-offset-2">
          도움말
        </Link>
        을 보세요.
      </p>
    </div>
  );
}
