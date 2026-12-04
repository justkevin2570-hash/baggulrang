import ActionForm from "@/components/ActionForm";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { ABSENCE_TYPES } from "@/db/schema";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { addDays, formatDateShort, todayKST } from "@/lib/timetable/dates";
import SubmitButton from "@/components/SubmitButton";
import AdminHead, { Notice } from "@/components/AdminHead";
import { addAbsence, deleteAbsence, updateAbsence } from "../actions";
import Periods from "./Periods";
import Link from "next/link";
import { loadDays } from "@/lib/server/views";
import { isPhone } from "@/lib/server/device";
import { PC_ONLY_SHORT } from "@/lib/device";
import { readFlash } from "@/lib/server/flash";

export const metadata = { title: "복무" };

/** 복무(출장·연가 등) 목록: 관리자가 직접 적고, 잘못 적힌 것을 고치거나 지운다 */
export default async function AbsencesAdmin({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; all?: string; note?: string; batch?: string; edit?: string }> }) {
  const phone = await isPhone();
  await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const m = await getMaster();
  const today = todayKST();
  const maxP = Math.max(1, ...m.engineSettings.periodsPerDay);
  // 기본은 한 달 전부터, '지난 것도 보기'를 누르면 모두(최근 500건)
  const since = sp.all === "1" ? "0000-01-01" : addDays(today, -30);
  const rows = await db.select().from(schema.absences).where(gte(schema.absences.date, since)).orderBy(desc(schema.absences.date), schema.absences.periodFrom).limit(500);
  // 교체 신청으로 생긴 복무인지, 관리자가 교체를 확정하며 적은 것인지
  const batchIds = [...new Set(rows.map((r) => r.batchId))];
  const [fromRequest, fromBundle] = batchIds.length
    ? await Promise.all([
        db.select({ b: schema.changeRequests.absenceBatchId }).from(schema.changeRequests).where(and(inArray(schema.changeRequests.absenceBatchId, batchIds), eq(schema.changeRequests.status, "applied"))),
        db.select({ b: schema.changeBundles.absenceBatchId }).from(schema.changeBundles).where(inArray(schema.changeBundles.absenceBatchId, batchIds)),
      ])
    : [[], []];
  const reqSet = new Set(fromRequest.map((x) => x.b));
  const bundleSet = new Set(fromBundle.map((x) => x.b));
  const source = (batchId: string) => (reqSet.has(batchId) ? "교체 신청" : bundleSet.has(batchId) ? "교체 확정" : "직접 적음");
  const editId = Number(sp.edit) || 0;
  // 한 번에 적은 날 수(여러 날 출장 등): 고칠 때 '같이 적은 날 모두'를 보여 준다
  const batchCount = new Map<string, number>();
  for (const r of rows) batchCount.set(`${r.batchId}:${r.teacherId}`, (batchCount.get(`${r.batchId}:${r.teacherId}`) ?? 0) + 1);
  const listHref = (extra = "") => `/admin/absences?${sp.all === "1" ? "all=1&" : ""}${extra}`;
  const teachers = m.teachers.filter((t) => t.active).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  // 방금 적은 복무에 걸린 수업(대강·자습이 아직 없는 내 수업): 줄마다 수업 편집으로 바로 간다
  const added = sp.batch && /^[0-9a-f-]{36}$/.test(sp.batch) ? await db.select().from(schema.absences).where(eq(schema.absences.batchId, sp.batch)) : [];
  const hit = added.length
    ? await (async () => {
        const w = await loadDays([...new Set(added.map((a) => a.date))].sort());
        const tid = added[0].teacherId;
        return {
          w,
          list: w.vacancies.filter((o) => o.teacherId === tid && o.date >= today && added.some((a) => a.date === o.date && a.periodFrom <= o.period && a.periodTo >= o.period)).sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period),
        };
      })()
    : null;
  const saved = sp.saved != null ? (Number(sp.saved) > 0 ? `복무 ${sp.saved}일을 적었습니다.` : "지웠습니다.") : null;

  return (
    <div className="space-y-4">
      <AdminHead title="복무">
        출장·연가·병가 같은 복무를 직접 적고, 잘못 적힌 것은 고치거나 지웁니다. 복무 시간에 그 선생님 수업이 있으면 시간표에 <b className="text-ink">분홍 칸</b>으로 표시되니, 적은 뒤 바로 나오는 목록이나 교체 화면(수업 오른쪽 클릭 → 수업 편집)에서 대강·자습이나 교체를 넣어 주세요. 사유는 관리자와 본인만 봅니다.
      </AdminHead>
      <Notice error={fl.error} saved={!!saved}>
        {saved}
      </Notice>
      {fl.note && (
        <div role="alert" className="box-warn p-4 text-sm whitespace-pre-line">
          <b>확인해 주세요.</b> {fl.note}
        </div>
      )}

      {hit && hit.list.length > 0 && (
        <section aria-labelledby="hit-h" className="box-pink p-4">
          <h2 id="hit-h" className="text-base font-bold">
            방금 적은 복무에 걸린 수업 {hit.list.length}개
          </h2>
          <p className="mb-2 text-xs text-muted">누르면 교체 화면에서 그 수업의 수업 편집 창이 열립니다. 지난 수업은 빼고 보여 줍니다.</p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {hit.list.map((o) => (
              <li key={o.key}>
                <Link href={`/swap?pick=${encodeURIComponent(o.key)}&cover=1`} className="flex min-h-11 items-center gap-2 rounded-md border border-edge bg-white px-3 py-1.5 text-sm hover:bg-paper">
                  <span className="mono shrink-0 font-semibold">
                    {formatDateShort(o.date)} {o.period}교시
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {hit.w.m.names.classes(o.classIds)} {hit.w.m.names.subject(o.subjectId)} · {hit.w.m.names.teacher(o.teacherId)}
                  </span>
                  <span className="shrink-0 text-xs font-semibold underline underline-offset-4">수업 편집</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ActionForm action={addAbsence} blocked={phone ? `복무 적기·고치기·지우기는 ${PC_ONLY_SHORT}` : undefined} reset className="card flex flex-wrap items-end gap-3">
        <div className="h2 w-full">복무 적기</div>
        <label>
          <span className="label">선생님</span>
          <select name="teacherId" className="input" defaultValue="" required>
            <option value="" disabled>
              선택
            </option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.department ? ` (${t.department})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">종류</span>
          <select name="type" className="input" defaultValue="출장" required>
            {ABSENCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">시작 날짜</span>
          <input type="date" name="dateFrom" className="input" defaultValue={today} required />
        </label>
        <label>
          <span className="label">끝 날짜 (하루면 비움)</span>
          <input type="date" name="dateTo" className="input" />
        </label>
        <Periods maxP={maxP} />
        <label className="min-w-48 flex-1">
          <span className="label">사유 (선택)</span>
          <input name="reason" className="input w-full" maxLength={200} placeholder="예: 교육청 회의" />
        </label>
        <SubmitButton>적기</SubmitButton>
      </ActionForm>

      <div className="card overflow-x-auto">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="h2">
            복무 목록 <span className="text-sm font-normal text-muted">{sp.all === "1" ? "전체" : "한 달 전부터"}</span>
          </div>
          <a href={sp.all === "1" ? "/admin/absences" : "/admin/absences?all=1"} className="text-sm underline underline-offset-4">
            {sp.all === "1" ? "최근 것만 보기" : "지난 것도 보기"}
          </a>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">적힌 복무가 없습니다.</p>
        ) : (
          <table className="table min-w-[40rem]">
            <thead>
              <tr className="whitespace-nowrap">
                <th>날짜</th>
                <th>교시</th>
                <th>선생님</th>
                <th>종류</th>
                <th>사유</th>
                <th>어디서</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((a) =>
                a.id === editId ? (
                  <tr key={a.id} className="bg-paper">
                    <td colSpan={7}>
                      <ActionForm action={updateAbsence} blocked={phone ? PC_ONLY_SHORT : undefined} className="flex flex-wrap items-end gap-3 py-1">
                        <input type="hidden" name="id" value={a.id} />
                        <div className="w-full text-sm font-semibold">
                          {m.names.teacher(a.teacherId)} 선생님 복무 고치기
                          {source(a.batchId) !== "직접 적음" && <span className="ml-2 font-normal text-muted">{source(a.batchId)}로 생긴 기록이라 종류·사유만 고칩니다.</span>}
                        </div>
                        {source(a.batchId) === "직접 적음" && (
                          <label>
                            <span className="label">날짜</span>
                            <input type="date" name="date" className="input" defaultValue={a.date} required />
                          </label>
                        )}
                        <label>
                          <span className="label">종류</span>
                          <select name="type" className="input" defaultValue={a.type} required>
                            {ABSENCE_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </label>
                        {source(a.batchId) === "직접 적음" && <Periods maxP={maxP} from={a.periodFrom} to={a.periodTo} />}
                        <label className="min-w-48 flex-1">
                          <span className="label">사유 (선택)</span>
                          <input name="reason" className="input w-full" maxLength={200} defaultValue={a.reason ?? ""} />
                        </label>
                        {(batchCount.get(`${a.batchId}:${a.teacherId}`) ?? 1) > 1 && (
                          <label className="flex min-h-10 items-center gap-1.5 text-sm">
                            <input type="checkbox" name="all" value="1" />
                            같이 적은 {batchCount.get(`${a.batchId}:${a.teacherId}`)}일 모두(날짜는 그대로)
                          </label>
                        )}
                        <SubmitButton>저장</SubmitButton>
                        <Link href={listHref()} className="btn">
                          취소
                        </Link>
                      </ActionForm>
                    </td>
                  </tr>
                ) : (
                <tr key={a.id} className={a.date < today ? "text-muted" : ""}>
                  <td className="mono whitespace-nowrap">{formatDateShort(a.date)}</td>
                  <td className="whitespace-nowrap">{a.periodFrom === a.periodTo ? `${a.periodFrom}교시` : `${a.periodFrom}~${a.periodTo}교시`}</td>
                  <td className="font-semibold whitespace-nowrap">{m.names.teacher(a.teacherId)}</td>
                  <td className="whitespace-nowrap">{a.type}</td>
                  <td className="min-w-32">{a.reason}</td>
                  <td className="text-xs whitespace-nowrap text-muted">{source(a.batchId)}</td>
                  <td>
                    <span className="flex items-center gap-1.5">
                    <Link href={listHref(`edit=${a.id}`)} className="btn text-xs">
                      고치기
                    </Link>
                    <ActionForm action={deleteAbsence} blocked={phone ? PC_ONLY_SHORT : undefined}>
                      <input type="hidden" name="id" value={a.id} />
                      <SubmitButton
                        className="btn text-xs"
                        confirm={`${m.names.teacher(a.teacherId)} 선생님의 ${formatDateShort(a.date)} ${a.type} 기록을 지울까요?${source(a.batchId) === "직접 적음" ? "" : " 교체로 생긴 기록입니다. 교체는 그대로 두고 복무 표시만 지웁니다."}`}
                      >
                        지우기
                      </SubmitButton>
                    </ActionForm>
                    </span>
                  </td>
                </tr>
                ),
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
