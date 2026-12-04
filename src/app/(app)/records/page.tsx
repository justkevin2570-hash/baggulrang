import { requireAdmin } from "@/lib/server/auth";
import History from "../requests/History";
import { readFlash } from "@/lib/server/flash";

export const metadata = { title: "기록" };

/** 관리자 › 기록: 바뀐 기록, 결재용 내려받기·인쇄, 선생님별 대강·자습 횟수 */
export default async function RecordsPage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string; q?: string; page?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const head = (
    <>
      <div className="border-b border-line pb-4">
        <h1 className="h1">기록</h1>
        <p className="mt-1 text-sm text-muted">시간표에 반영된 바뀐 기록, 학기말 결재용 내려받기, 선생님별 대강·자습 횟수입니다.</p>
      </div>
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
  return <History head={head} isAdmin q={(sp.q ?? "").trim().slice(0, 30)} page={Math.max(1, Number(sp.page) || 1)} base="/records" />;
}
