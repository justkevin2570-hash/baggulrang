import { requireAdmin } from "@/lib/server/auth";
import { HISTORY_HEAD, defaultHistoryRange, isDate, loadHistoryReport } from "@/lib/server/history";
import { formatDateShort, todayKST } from "@/lib/timetable/dates";
import { termLabel } from "@/lib/import/exportSheet";
import { writeXlsx, type Cell } from "@/lib/import/xlsxWrite";

/** 바뀐 기록을 학기말 결재용 엑셀로 내려준다(A4 가로, 결재란, 머리줄 쪽마다 반복). */
export async function GET(req: Request) {
  await requireAdmin();
  const q = new URL(req.url).searchParams;
  const def = await defaultHistoryRange();
  const from = isDate(q.get("from")) ? q.get("from")! : def.from;
  const to = isDate(q.get("to")) ? q.get("to")! : def.to;
  const r = await loadHistoryReport({ from, to, includeCancelled: q.get("cancelled") === "1" });

  const N = HISTORY_HEAD.length; // 12칸
  const blank = (): Cell[] => Array.from({ length: N }, () => null);
  const rows: Cell[][] = [];
  // 1~2줄: 제목 + 결재란(오른쪽 네 칸)
  const r1 = blank();
  r1[0] = { v: `${termLabel(from)} 수업 교체 기록`, style: "title" };
  r.approvalLine.forEach((name, i) => (r1[N - r.approvalLine.length + i] = { v: name, style: "head" }));
  rows.push(r1);
  const r2 = blank();
  r.approvalLine.forEach((_, i) => (r2[N - r.approvalLine.length + i] = { v: "", style: "box" }));
  rows.push(r2);
  // 3줄: 학교·기간
  const r3 = blank();
  r3[0] = { v: `${r.schoolName} · 기간 ${from} ~ ${to} · 출력 ${todayKST()}${r.includeCancelled ? " · 취소된 교체 포함" : ""}` };
  rows.push(r3);
  rows.push(blank());
  // 5줄: 머리줄
  rows.push(HISTORY_HEAD.map((h) => ({ v: h, style: "head" as const })));
  for (const x of r.rows) {
    rows.push(
      [x.no, formatDateShort(x.decided), formatDateShort(x.date), x.period, x.className, x.subject, x.teacher, x.change, x.absence, x.requester, x.decider, x.status].map((v) => ({
        v,
        style: "box" as const,
      })),
    );
  }
  if (!r.rows.length) {
    const e = blank();
    e[0] = { v: "이 기간에 바뀐 수업이 없습니다.", style: "box" };
    rows.push(e);
  }
  // 요약
  rows.push(blank());
  const sum = blank();
  sum[0] = { v: `합계: 교체 ${r.bundles}건 · 바뀐 수업 ${r.rows.length}개${r.rows.some((x) => x.status === "다시 바뀜") ? ` · 나중에 다시 바뀐 수업 ${r.rows.filter((x) => x.status === "다시 바뀜").length}개` : ""}${r.includeCancelled ? `(취소 ${r.rows.filter((x) => x.status === "취소").length}개 포함)` : ""}` };
  rows.push(sum);
  if (r.byTeacher.length) {
    const per = blank();
    per[0] = { v: `선생님별(원래 선생님, 반영된 것): ${r.byTeacher.map((t) => `${t.teacher} ${t.count}`).join(", ")}` };
    rows.push(per);
  }

  const last = rows.length;
  const body = writeXlsx({
    name: "수업 교체 기록",
    rows,
    merges: [`A1:H2`, `A3:L3`, ...(r.rows.length ? [] : ["A6:L6"]), `A${last - (r.byTeacher.length ? 1 : 0)}:L${last - (r.byTeacher.length ? 1 : 0)}`, ...(r.byTeacher.length ? [`A${last}:L${last}`] : [])],
    colWidths: { 0: 6, 1: 11, 2: 12, 3: 6, 4: 8, 5: 16, 6: 11, 7: 24, 8: 20, 9: 9, 10: 9, 11: 7 },
    rowHeights: { 1: 42 },
    freezeRows: 5,
    printTitleRows: [5, 5],
  });
  const filename = `수업교체기록_${from}_${to}.xlsx`;
  return new Response(Buffer.from(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="history.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
    },
  });
}
