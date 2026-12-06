import Link from "next/link";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { todayKST } from "@/lib/timetable/dates";
import AdminHead, { Notice } from "@/components/AdminHead";
import ImportForm from "./ImportForm";
import { readFlash } from "@/lib/server/flash";
import { db, schema } from "@/db";

export const metadata = { title: "시간표 양식 가져오기" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const m = await getMaster();
  const today = todayKST();
  // 이미 쓴 기록(교체·복무)이 있으면 '날짜부터 바꾸기'가 기본이다. 학기 날짜를 먼저 새 학기로 바꿔 두었어도
  // 지난 학기 시간표와 기록을 덮지 않게(처음 준비할 때 고쳐 올리는 경우만 '처음부터 통째로')
  const [ovs, abs] = await Promise.all([
    db.select({ id: schema.lessonOverrides.id }).from(schema.lessonOverrides).limit(1),
    db.select({ id: schema.absences.id }).from(schema.absences).limit(1),
  ]);
  const hasRecords = ovs.length > 0 || abs.length > 0;
  const defaultAll = m.currentLessons.length === 0 || (!hasRecords && (!m.settings.termStart || m.settings.termStart >= today));
  // 새 학기 날짜를 미리 적어 두었으면 그 첫날을 채워 둔다
  const defaultFrom = m.settings.termStart && m.settings.termStart > today ? m.settings.termStart : today;
  return (
    <div className="space-y-4">
      <AdminHead title="시간표 양식 가져오기" />
      {fl.done && (
        <div role="status" className="card text-sm">
          <b>가져왔습니다.</b> {fl.done}. <Link href="/timetable?view=teacher&id=all" className="underline">시간표</Link>에서 확인하고, 새로 생긴 교사는{" "}
          <Link href="/admin/teachers" className="underline">교사 · 계정</Link>에서 로그인 계정을 만들어 주세요(전체 교사 시간표 양식으로 올렸으면 교과도).
        </div>
      )}
      <Notice error={fl.error} />

      <div className="card space-y-3 text-sm">
        <div className="h2">양식 내려받기</div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <b>앱 양식</b> <span className="text-muted">(권장)</span>
            <p className="text-slate-600">
              선생님 · 수업 · 설정 시트로 나뉜 엑셀입니다. 수업 하나를 한 줄에 적고(요일 · 교시 · 반 · 과목 · 선생님 · 세트 · 특별실), 선생님 교과와 특별실까지 함께 들어갑니다.
              요일 · 선생님 칸은 엑셀에서 목록으로 고르고, 잘못 적은 곳은 올려서 확인할 때 줄 번호로 알려 줍니다.
              다른 프로그램에서 짠 시간표를 AI로 옮길 때는 양식 안 <b>AI에게 맡기기</b> 시트의 프롬프트를 그대로 붙여 넣으세요.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="/admin/import/template" className="btn">지금 시간표로 내려받기</a>
            <a href="/admin/import/template?blank=1" className="btn">빈 양식 내려받기</a>
          </div>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3 border-t border-line pt-3">
          <div className="max-w-2xl">
            <b>전체 교사 시간표 양식</b>
            <p className="text-slate-600">선생님 한 분이 세 줄(과목 · 반 · 빈 줄)을 쓰는 표 모양입니다. 한눈에 보거나 인쇄할 때 편합니다. 이 양식으로 고쳐 올려도 됩니다. <b>시간표 프로그램에서 뽑은 &lsquo;전체 교사 시간표&rsquo; 엑셀은 AI 없이 그대로 올리면</b> 앱이 직접 읽고 시수 · 점검표로 확인합니다.</p>
          </div>
          <a href="/admin/import/export" className="btn">표 모양으로 내려받기</a>
        </div>
      </div>

      <details className="card space-y-2 text-sm text-slate-600">
        <summary className="cursor-pointer font-semibold text-ink">전체 교사 시간표 양식을 올릴 때</summary>
        <ul className="list-disc space-y-0.5 pl-5">
          <li><b>A세계사</b>처럼 과목 앞 영문 대문자는 세트입니다. 같은 시간·학년·세트 수업은 그 반들을 함께 맡는 세트수업(<b>3학년 A세트</b>)이 됩니다.</li>
          <li>같은 시간 같은 반의 <b>코티칭</b>은 함께 움직이는 수업으로 묶습니다. <b>공강</b>은 그 반을 맡는 수업으로 넣습니다.</li>
          <li>반 없는 <b>자율 · 진로</b>는 담임 반 수업입니다. <b>동아</b>는 반이 적혀 있으면 그 반 수업으로 넣고, 없으면 넣지 않고 알려 줍니다. 담임이 아닌 선생님의 반 없는 칸은 수업이 아니라서 넣지 않고 알려 줍니다.</li>
          <li><b>코티칭</b> 칸은 짝 수업의 과목명 그대로(예: 공통영어) 넣습니다. 코티칭인 것은 시간표에 네모 &lsquo;코&rsquo;로 보입니다. 반이 적힌 <b>공강</b>은 &lsquo;공강&rsquo; 과목 그대로 넣습니다.</li>
          <li><b>(겸)일본</b>처럼 괄호로 시작하는 칸은 그 선생님의 <b>교체 불가 시간</b>(사유: 겸임)으로 넣습니다.</li>
          <li>잘려 적힌 과목 이름(예: 사회문, 영어독)은 확정할 때 정식 이름 후보를 미리 채워 보여 주고, 후보가 여럿이면 노란 칸으로 고르게 합니다.</li>
          <li>시수 칸과 점검표(맨 아래 0·1·2 표, 엑셀에서 저장한 파일)로 읽은 칸을 맞춰 보고 결과를 &lsquo;확인한 것&rsquo;으로 보여 줍니다.</li>
          <li>선생님 교과와 특별실은 이 양식에 없어서 지금 앱에 적힌 대로 둡니다.</li>
        </ul>
      </details>
      <p className="text-sm text-slate-600">
        어느 양식이든 파일에 있는 반의 기본 시간표만 바꿉니다. 시간·과목·교사가 같은 수업은 그대로 두어 걸린 교체가 유지됩니다. 없어지는 수업은 지우지 않고 끝낸 것으로 두어, 지난 시간표와 교체 기록이 남습니다.
      </p>
      <ImportForm today={today} defaultAll={defaultAll} defaultFrom={defaultFrom} />
    </div>
  );
}
