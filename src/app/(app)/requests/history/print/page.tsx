import Link from "next/link";
import { requireAdmin } from "@/lib/server/auth";
import { HISTORY_HEAD, defaultHistoryRange, isDate, loadHistoryReport } from "@/lib/server/history";
import { formatDateShort, todayKST } from "@/lib/timetable/dates";
import { termLabel } from "@/lib/import/exportSheet";
import PrintButton from "./PrintButton";

/** 바뀐 기록 인쇄용 화면(A4 가로, 결재란). 메뉴·버튼은 인쇄되지 않는다 */
export const metadata = { title: "결재용 기록" };

export default async function HistoryPrint({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; cancelled?: string; auto?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const def = await defaultHistoryRange();
  const from = isDate(sp.from) ? sp.from : def.from;
  const to = isDate(sp.to) ? sp.to : def.to;
  const r = await loadHistoryReport({ from, to, includeCancelled: sp.cancelled === "1" });
  const q = new URLSearchParams({ from, to, ...(r.includeCancelled ? { cancelled: "1" } : {}) });

  return (
    <div className="space-y-4 text-ink print:space-y-2">
      <style>{"@page { size: A4 landscape; margin: 10mm; } @media print { body { background: #fff; } main { padding: 0 !important; max-width: none !important; } thead { display: table-header-group; } tr { break-inside: avoid; } }"}</style>
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <PrintButton auto={sp.auto === "1"} />
        <a className="btn" href={`/requests/history/export?${q}`}>
          엑셀로 내려받기
        </a>
        <Link className="btn" href="/records">
          돌아가기
        </Link>
        <span className="text-sm text-muted">인쇄 창에서 &quot;PDF로 저장&quot;을 고르면 PDF 파일로도 남길 수 있습니다.</span>
      </div>

      <div className="flex items-start justify-between gap-6 bg-white p-4 print:p-0">
        <div>
          <h1 className="text-2xl font-bold">{termLabel(from)} 수업 교체 기록</h1>
          <p className="mt-1 text-sm">
            {r.schoolName} · 기간 {from} ~ {to} · 출력 {todayKST()}
            {r.includeCancelled ? " · 취소된 교체 포함" : ""}
          </p>
        </div>
        <table className="border-collapse text-center text-xs">
          <tbody>
            <tr>
              {r.approvalLine.map((n) => (
                <th key={n} className="w-20 border border-ink bg-paper px-2 py-1 font-semibold">
                  {n}
                </th>
              ))}
            </tr>
            <tr>
              {r.approvalLine.map((n) => (
                <td key={n} className="h-14 border border-ink" />
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <table className="w-full border-collapse bg-white text-[12px] leading-snug">
        <thead>
          <tr>
            {HISTORY_HEAD.map((h) => (
              <th key={h} className="border border-ink bg-paper px-1.5 py-1 font-semibold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {r.rows.map((x, i) => (
            <tr key={i} className={x.status !== "반영" ? "text-muted" : ""}>
              <td className="border border-line px-1.5 py-1 text-center">{x.no}</td>
              <td className="border border-line px-1.5 py-1 text-center whitespace-nowrap">{formatDateShort(x.decided)}</td>
              <td className="border border-line px-1.5 py-1 text-center whitespace-nowrap">{formatDateShort(x.date)}</td>
              <td className="border border-line px-1.5 py-1 text-center">{x.period}</td>
              <td className="border border-line px-1.5 py-1 text-center whitespace-nowrap">{x.className}</td>
              <td className="border border-line px-1.5 py-1">{x.subject}</td>
              <td className="border border-line px-1.5 py-1 text-center whitespace-nowrap">{x.teacher}</td>
              <td className="border border-line px-1.5 py-1">{x.change}</td>
              <td className="border border-line px-1.5 py-1">{x.absence}</td>
              <td className="border border-line px-1.5 py-1 text-center whitespace-nowrap">{x.requester}</td>
              <td className="border border-line px-1.5 py-1 text-center whitespace-nowrap">{x.decider}</td>
              <td className="border border-line px-1.5 py-1 text-center">{x.status}</td>
            </tr>
          ))}
          {!r.rows.length && (
            <tr>
              <td colSpan={HISTORY_HEAD.length} className="border border-line px-2 py-3 text-center text-muted">
                이 기간에 바뀐 수업이 없습니다.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="space-y-1 text-sm">
        <p>
          합계: 교체 {r.bundles}건 · 바뀐 수업 {r.rows.length}개
          {r.rows.some((x) => x.status === "다시 바뀜") ? ` · 나중에 다시 바뀐 수업 ${r.rows.filter((x) => x.status === "다시 바뀜").length}개` : ""}{r.includeCancelled ? `(취소 ${r.rows.filter((x) => x.status === "취소").length}개 포함)` : ""}
        </p>
        {r.byTeacher.length > 0 && <p className="text-muted">선생님별(원래 선생님, 반영된 것): {r.byTeacher.map((t) => `${t.teacher} ${t.count}`).join(", ")}</p>}
      </div>
    </div>
  );
}
