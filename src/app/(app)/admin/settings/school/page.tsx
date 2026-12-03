import ActionForm from "@/components/ActionForm";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import SubmitButton from "@/components/SubmitButton";
import AdminHead, { Notice } from "@/components/AdminHead";
import CopyLink from "@/components/CopyLink";
import { removePastTerm, setBoardTeachers, setPublicBoard } from "../../actions";
import SettingsForm from "../../SettingsForm";
import OutsideViewCard from "./OutsideViewCard";

export const metadata = { title: "학교 설정" };

/** 관리 › 학교 설정: 학교 이름·학기·교시·결재란, 지난 학기, 학생용 보기, 학교 밖 보기 */
export default async function SchoolSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const m = await getMaster();
  const s = m.settings;
  const maxP = Math.max(7, ...s.periodsPerDay);

  return (
    <div className="space-y-5">
      <AdminHead title="학교 설정">학교 이름, 학기 시작·끝, 요일별 교시 수와 시간, 결재란, 학생용 보기, 학교 밖 보기를 정합니다.</AdminHead>
      <Notice error={sp.error} />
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

      <section id="board" className="card space-y-3">
        <div className="h2">학생용 보기 (로그인 없이)</div>
        <p className="text-sm text-muted">
          켜면 로그인 없이 <b className="text-ink">학급 시간표와 그날 바뀐 수업</b>만 보는 주소가 생깁니다. 교실 컴퓨터에 띄우거나 학급에 알려 줄 때 씁니다. 복무·사유·선생님 시간표는 보이지 않습니다. 주소를 아는 사람은 누구나 볼 수 있으니, 그만 쓰려면 끄고, 주소를 바꾸려면 껐다가 다시 켜세요.
        </p>
        {s.publicKey ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <CopyLink path={`/board/${s.publicKey}`} qr />
              <ActionForm action={setPublicBoard}>
                <input type="hidden" name="on" value="0" />
                <SubmitButton className="btn-danger" confirm="학생용 보기를 끌까요? 지금 주소로는 더 볼 수 없게 됩니다.">
                  끄기
                </SubmitButton>
              </ActionForm>
            </div>
            <ActionForm action={setBoardTeachers} className="flex flex-wrap items-center gap-3 text-sm">
              <input type="hidden" name="on" value={s.boardShowTeachers ? "0" : "1"} />
              <span>
                선생님 이름: <b>{s.boardShowTeachers ? "보임" : "가림(과목만 보임)"}</b>
              </span>
              <SubmitButton className="btn">{s.boardShowTeachers ? "이름 가리기" : "이름 보이기"}</SubmitButton>
            </ActionForm>
          </div>
        ) : (
          <ActionForm action={setPublicBoard}>
            <input type="hidden" name="on" value="1" />
            <SubmitButton className="btn">학생용 보기 켜기</SubmitButton>
          </ActionForm>
        )}
      </section>

      <OutsideViewCard />
    </div>
  );
}
