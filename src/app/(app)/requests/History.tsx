import ActionForm from "@/components/ActionForm";
import Link from "next/link";
import { and, desc, eq, gte, like, inArray, isNotNull, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getMaster } from "@/lib/server/data";
import SubmitButton from "@/components/SubmitButton";
import { defaultHistoryRange } from "@/lib/server/history";
import { formatStamp, todayKST } from "@/lib/timetable/dates";
import { cancelChange } from "./actions";
import { isPhone } from "@/lib/server/device";
import { PC_ONLY_SHORT } from "@/lib/device";
import { josa } from "@/lib/josa";

const when = formatStamp;

/** 바뀐 기록: 시간표에 반영된 모든 변경(관리자가 바로 확정한 것 포함) */
export default async function History({ head, isAdmin, q, page, base = "/requests?tab=history" }: { head: React.ReactNode; isAdmin: boolean; q: string; page: number; /** 이 목록 주소(관리자는 /records) */ base?: string }) {
  const phone = await isPhone();
  const [basePath, baseQuery] = base.split("?");
  const baseParams = Object.fromEntries(new URLSearchParams(baseQuery ?? ""));
  const PER = 50;
  const found = await db
    // 처리한 사람: 선생님 이름만(관리자 전용 계정 이름은 적지 않음)
    .select({ b: schema.changeBundles, by: sql<string | null>`case when ${schema.users.teacherId} is null then null else ${schema.users.name} end` })
    .from(schema.changeBundles)
    .leftJoin(schema.users, eq(schema.users.id, schema.changeBundles.createdBy))
    .where(q ? like(schema.changeBundles.summary, `%${q.replace(/[%_\\]/g, "")}%`) : undefined)
    .orderBy(desc(schema.changeBundles.createdAt))
    .limit(PER + 1)
    .offset((page - 1) * PER);
  const rows = found.slice(0, PER);
  const more = found.length > PER;
  // 기록마다 가장 이른 수업 날짜(원래 날짜·옮긴 날짜): 지난 수업이 든 기록은 취소할 때 한 번 더 묻는다
  const firstDates = rows.length
    ? await db
        .select({ id: schema.lessonOverrides.bundleId, d: sql<string>`min(min(${schema.lessonOverrides.date}, coalesce(${schema.lessonOverrides.targetDate}, ${schema.lessonOverrides.date})))` })
        .from(schema.lessonOverrides)
        .where(inArray(schema.lessonOverrides.bundleId, rows.map((r) => r.b.id)))
        .groupBy(schema.lessonOverrides.bundleId)
    : [];
  const firstOf = new Map(firstDates.map((x) => [x.id, String(x.d).slice(0, 10)]));
  // 다시 바꾼 교체끼리의 연결: 이 기록의 수업을 나중에 다시 바꾼 교체(later), 이 기록이 다시 바꾼 이전 교체(earlier)
  const O = schema.lessonOverrides;
  const ids = rows.map((r) => r.b.id);
  const links = ids.length
    ? await db
        .selectDistinct({ from: O.bundleId, to: O.replacedBy })
        .from(O)
        .where(and(isNotNull(O.replacedBy), or(inArray(O.bundleId, ids), inArray(O.replacedBy, ids))))
    : [];
  const later = new Set(links.map((l) => l.from));
  const earlier = new Set(links.map((l) => l.to!));
  const today = todayKST();
  const pageHref = (p: number) => `${basePath}?${new URLSearchParams({ ...baseParams, ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;
  const range = isAdmin ? await defaultHistoryRange() : null;
  // 선생님별 대강·자습 횟수(기본 기간 = 학기). 지금 반영돼 있는 것만 센다
  const m = await getMaster();
  const lessonTeacher = new Map(m.lessons.map((l) => [l.id, l.teacherId]));
  const covers = range
    ? await db
        .select({ lessonId: schema.lessonOverrides.lessonId, teacherId: schema.lessonOverrides.teacherId, status: schema.lessonOverrides.status })
        .from(schema.lessonOverrides)
        .where(and(eq(schema.lessonOverrides.active, true), gte(schema.lessonOverrides.date, range.from), lte(schema.lessonOverrides.date, range.to), isNotNull(schema.lessonOverrides.teacherId)))
    : [];
  const stat = new Map<number, { sub: number; self: number }>();
  for (const c of covers) {
    if (c.teacherId == null || c.status === "cancel" || c.teacherId === lessonTeacher.get(c.lessonId)) continue;
    const s = stat.get(c.teacherId) ?? { sub: 0, self: 0 };
    if (c.status === "self_study") s.self++;
    else s.sub++;
    stat.set(c.teacherId, s);
  }
  const stats = [...stat].map(([id, s]) => ({ name: m.names.teacher(id), ...s })).sort((a, b) => b.sub + b.self - (a.sub + a.self) || a.name.localeCompare(b.name, "ko"));
  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-5">
      {head}
      {range && (
        // 학기말 결재용: 기간을 골라 엑셀로 내려받거나 바로 인쇄
        <form method="get" action="/requests/history/print" target="_blank" className="card flex flex-wrap items-end gap-3">
          <div className="w-full">
            <div className="h2 text-base">결재용 내려받기</div>
            <p className="text-sm text-muted">수업 날짜가 기간 안에 있는 바뀐 기록을 표로 만듭니다. 기본 기간은 관리 설정의 학기 시작~끝입니다.</p>
          </div>
          <label className="text-sm">
            <span className="label">시작</span>
            <input type="date" name="from" defaultValue={range.from} className="input" required />
          </label>
          <label className="text-sm">
            <span className="label">끝</span>
            <input type="date" name="to" defaultValue={range.to} className="input" required />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" name="cancelled" value="1" />
            취소된 교체도 넣기
          </label>
          <input type="hidden" name="auto" value="1" />
          <span className="ml-auto flex gap-2">
            <button type="submit" formAction="/requests/history/export" formTarget="_self" className="btn">
              엑셀로 내려받기
            </button>
            <button type="submit" className="btn-primary">
              인쇄하기
            </button>
          </span>
        </form>
      )}
      {range && stats.length > 0 && (
        <details className="border border-line bg-white">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-[15px] font-semibold">
            선생님별 대강·자습 횟수 ({range.from} ~ {range.to})
          </summary>
          <table className="w-full border-t border-line text-sm">
            <thead>
              <tr className="bg-paper text-left">
                <th className="px-4 py-1.5">선생님</th>
                <th className="px-2 py-1.5 text-right">대강</th>
                <th className="px-2 py-1.5 text-right">자습</th>
                <th className="px-4 py-1.5 text-right">합계</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.name} className="border-t border-line">
                  <td className="px-4 py-1.5">{s.name}</td>
                  <td className="mono px-2 py-1.5 text-right">{s.sub}</td>
                  <td className="mono px-2 py-1.5 text-right">{s.self}</td>
                  <td className="mono px-4 py-1.5 text-right font-semibold">{s.sub + s.self}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      <form method="get" action={basePath} className="flex flex-wrap items-center gap-2">
        {Object.entries(baseParams).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="sr-only" htmlFor="hq">
          기록 찾기
        </label>
        <input id="hq" name="q" defaultValue={q} className="input min-h-11 w-64" placeholder="선생님 이름·반·과목으로 찾기" maxLength={30} />
        <button type="submit" className="btn min-h-11">
          찾기
        </button>
        {q && (
          <Link href={base} className="text-sm underline underline-offset-4">
            전체 보기
          </Link>
        )}
        <span className="ml-auto text-sm text-muted">
          시간표에 반영된 교체입니다. {page}쪽
        </span>
      </form>
      {rows.length === 0 ? (
        <p className="box p-4 text-muted">{q ? `${josa(`'${q}'`, "으로/로")} 찾은 기록이 없습니다.` : "아직 바뀐 수업이 없습니다."}</p>
      ) : (
        <ul className="box overflow-hidden">
          {rows.map(({ b, by }) => {
            // 관리자 '원래 수업으로 되돌리기' 기록(바뀐 수업 없이 남긴 묶음)
            const revert = b.kind === "edit" && b.summary.endsWith("원래 수업으로 되돌림");
            const off = b.status === "cancelled" && !revert;
            const replaced = b.status === "replaced";
            const partly = b.status === "confirmed" && later.has(b.id);
            const canCancel = isAdmin && b.status === "confirmed" && !later.has(b.id) && b.kind !== "dayplan";
            return (
              <li key={b.id} className="flex flex-col gap-3 border-b border-line p-4 last:border-b-0 md:flex-row md:items-start">
                <div className={`min-w-0 flex-1 space-y-1.5 text-[15px] ${off || replaced ? "text-muted" : ""}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`tag ${off ? "bg-slate-100 text-muted line-through" : replaced ? "bg-sky-100 text-sky-800" : "bg-green-100 text-green-800"}`}>
                      {off ? "취소됨 · 원래대로 되돌림" : replaced ? "다시 바뀜" : revert ? "되돌림" : b.kind === "dayplan" ? "요일 바꾸기" : b.kind === "edit" ? "관리자 수업 편집" : b.kind === "cancel" && b.summary.includes("→ 삭제") ? "관리자 삭제" : "반영됨"}
                    </span>
                    {partly && (
                      <span className="tag bg-sky-100 text-sky-800" title="이 교체의 수업 가운데 일부를 나중 교체가 다시 바꿨습니다">
                        일부 다시 바뀜
                      </span>
                    )}
                    {earlier.has(b.id) && (
                      <span className="tag border border-sky-300 bg-white text-sky-800" title="이미 바뀐 수업을 다시 바꾼 교체입니다. 취소하면 그 전 교체로 돌아갑니다">
                        다시 바꿈
                      </span>
                    )}
                    {!b.notified && (
                      <span className="tag border border-[#8a8a84] text-muted" title="관리자가 '관련 선생님께 알리기'를 끄고 저장했습니다">
                        알리지 않음
                      </span>
                    )}
                    {b.forced && (
                      <span className="tag border-[1.5px] border-[#b42318] text-[#b42318]" title={`무시한 경고: ${b.warnings.join(" / ")}`}>
                        경고 무시
                      </span>
                    )}
                    {!b.forced && b.warnings.some((w) => w.includes("교체 불가")) && (
                      <span className="tag border-[1.5px] border-[#b45309] text-[#92400e]" title={b.warnings.join(" / ")}>
                        교체 불가 시간
                      </span>
                    )}
                    <span className="text-sm text-muted">
                      {when(b.createdAt)}
                      {by && ` · ${by}`}
                    </span>
                  </div>
                  <ul className={off ? "line-through" : ""}>
                    {b.summary.split(" / ").map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                  {/* 메모에는 복무·사유가 들어 있어 관리자에게만 보인다 */}
                  {isAdmin && b.note && <p className="text-sm text-muted">메모: {b.note}</p>}
                </div>
                {isAdmin && (replaced || partly) && <p className="shrink-0 text-xs text-muted md:max-w-40 md:text-right">나중에 다시 바꾼 교체를 먼저 취소해야 취소할 수 있습니다</p>}
                {canCancel && (
                  <ActionForm action={cancelChange} blocked={phone ? PC_ONLY_SHORT : undefined} className="flex shrink-0 flex-col items-end gap-1.5">
                    <input type="hidden" name="id" value={b.id} />
                    <input type="hidden" name="notifyField" value="1" />
                    <SubmitButton
                      className="btn-danger"
                      confirm={
                        (firstOf.get(b.id) ?? today) < today
                          ? "이미 지난 수업이 든 기록입니다. 취소하면 지난 시간표와 결재용 기록도 바뀝니다(결재가 끝났다면 맞지 않게 됩니다). 그래도 취소할까요?"
                          : earlier.has(b.id)
                            ? "이 교체를 취소하면 그 전 교체 상태로 돌아갑니다. 취소할까요?"
                            : "이 교체를 취소하고 시간표를 원래대로 되돌릴까요?"
                      }
                    >
                      취소
                    </SubmitButton>
                    {/* 관련 선생님께 '원래대로 돌아갔습니다' 소식(기본 켬) */}
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted">
                      <input type="checkbox" name="notify" value="1" defaultChecked className="size-4 accent-teal-700" />
                      취소하면 관련 선생님께 알리기
                    </label>
                  </ActionForm>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(page > 1 || more) && (
        <nav aria-label="쪽 넘기기" className="flex justify-between">
          {page > 1 ? (
            <Link className="btn" href={pageHref(page - 1)}>
              ‹ 최근 기록
            </Link>
          ) : (
            <span />
          )}
          {more && (
            <Link className="btn" href={pageHref(page + 1)}>
              이전 기록 ›
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
