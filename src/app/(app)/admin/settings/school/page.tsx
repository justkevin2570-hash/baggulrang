import ActionForm from "@/components/ActionForm";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import SubmitButton from "@/components/SubmitButton";
import AdminHead, { Notice } from "@/components/AdminHead";
import { removePastTerm } from "../../actions";
import SettingsForm from "../../SettingsForm";
import OutsideViewCard from "./OutsideViewCard";
import { readFlash } from "@/lib/server/flash";

export const metadata = { title: "학교 설정" };

/** 관리 › 학교 설정: 학교 이름·학기·교시·결재란, 지난 학기, 학교 밖 보기 */
export default async function SchoolSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const m = await getMaster();
  const s = m.settings;
  const maxP = Math.max(7, ...s.periodsPerDay);

  return (
    <div className="space-y-5">
      <AdminHead title="학교 설정">학교 이름, 학기 시작·끝, 요일별 교시 수와 시간, 결재란, 학교 밖 보기를 정합니다.</AdminHead>
      <Notice error={fl.error} />
      <SettingsForm
        s={{
          schoolName: s.schoolName,
          termStart: s.termStart,
          termEnd: s.termEnd,
          periodsPerDay: s.periodsPerDay,
          maxDailyLessons: s.maxDailyLessons,
          maxConsecutiveLessons: s.maxConsecutiveLessons,
          allowExtraSlots: s.allowExtraSlots,
          showAbsenceType: s.showAbsenceType,
          autoApply: s.autoApply,
          approvalLine: s.approvalLine,
          schoolLevel: s.schoolLevel,
          lessonMinutes: s.lessonMinutes,
        }}
        maxP={maxP}
        periods={m.periods.map((p) => ({ number: p.number, startTime: p.startTime, endTime: p.endTime }))}
      />

      {s.pastTerms.length > 0 && (
        <section id="terms" className="card space-y-2 text-sm">
          <div className="h2">지난 학기</div>
          <p className="text-muted">학기 날짜를 새 학기로 바꿀 때 남겨 둔 기간입니다. 이 기간은 &apos;방학&apos;으로 보지 않아 지난 학기 시간표를 계속 볼 수 있습니다. 잘못 남은 기간은 지우세요.</p>
          <ul className="space-y-1">
            {s.pastTerms.map((t) => (
              <li key={t.start} className="flex flex-wrap items-center gap-3">
                <span className="mono">
                  {t.start} ~ {t.end}
                </span>
                <ActionForm action={removePastTerm}>
                  <input type="hidden" name="start" value={t.start} />
                  <SubmitButton className="btn text-xs" confirm={`${t.start} ~ ${t.end} 기간을 지울까요? 그 기간은 다시 '방학'으로 보입니다.`}>
                    지우기
                  </SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}

      <OutsideViewCard />
    </div>
  );
}
