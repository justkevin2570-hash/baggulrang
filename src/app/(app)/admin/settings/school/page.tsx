import ActionForm from "@/components/ActionForm";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import SubmitButton from "@/components/SubmitButton";
import AdminHead, { Notice } from "@/components/AdminHead";
import SettingsForm from "../../SettingsForm";
import OutsideViewCard from "./OutsideViewCard";
import { readFlash } from "@/lib/server/flash";

export const metadata = { title: "학교 설정" };

/** 관리 › 학교 설정: 학교 이름·학기·교시·결재란, 학교 밖 보기 */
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

      <OutsideViewCard />
    </div>
  );
}
