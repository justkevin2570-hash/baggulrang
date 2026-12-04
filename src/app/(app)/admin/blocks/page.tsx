import ActionForm from "@/components/ActionForm";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { formatBlocks } from "@/lib/timetable/blocks";
import SubmitButton from "@/components/SubmitButton";
import AdminHead, { Notice } from "@/components/AdminHead";
import { deleteDayBlock, saveTeacherBlocks } from "../actions";
import { db, schema } from "@/db";
import { asc, gte } from "drizzle-orm";
import { formatDateShort, todayKST } from "@/lib/timetable/dates";
import { readFlash } from "@/lib/server/flash";

export const metadata = { title: "교체 불가 시간" };

/** 선생님별 교체 불가 시간(매주, 겸임 등): 막지는 않고 그 시간으로 바꾸면 경고한다 */
export default async function BlocksAdmin({ searchParams }: { searchParams: Promise<{ error?: string; done?: string; note?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const m = await getMaster();
  const byTeacher = new Map<number, typeof m.teacherBlocks>();
  for (const b of m.teacherBlocks) byTeacher.set(b.teacherId, [...(byTeacher.get(b.teacherId) ?? []), b]);
  const withBlocks = m.teachers.filter((t) => byTeacher.has(t.id)).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  const others = m.teachers.filter((t) => t.active && !byTeacher.has(t.id)).sort((a, b) => (a.department ?? "힣").localeCompare(b.department ?? "힣", "ko") || a.name.localeCompare(b.name, "ko"));
  const depts = [...new Set(others.map((t) => t.department?.trim() || "교과 없음"))];
  const ppd = m.engineSettings.periodsPerDay;
  // 오늘부터의 '이 날만' 교체 불가(지난 것은 보이지 않을 뿐 남아 있다)
  const dayRows = await db.select().from(schema.teacherDayBlocks).where(gte(schema.teacherDayBlocks.date, todayKST())).orderBy(asc(schema.teacherDayBlocks.date), asc(schema.teacherDayBlocks.period));

  return (
    <div className="space-y-4">
      <AdminHead title="교체 불가 시간">
        다른 학교 겸임처럼 매주 그 시간에는 수업을 맡기 어려운 선생님의 시간입니다. 막지는 않고, 그 시간으로 수업을 옮기거나 대강·자습을 맡기면 경고가 나옵니다(선생님 신청이면 관리자에게도 보입니다). 시간표에는 연한 회색 빗금으로 보입니다. 하루만 막을 때는 교체 화면에서 그 칸을 오른쪽 클릭 → &lsquo;이 시간 교체 불가(이 날만)&rsquo;을 씁니다.
      </AdminHead>
      <Notice error={fl.error} saved={!!fl.done}>
        {fl.done}
      </Notice>
      {fl.note && <div className="box p-4 text-sm">{fl.note}</div>}

      <ActionForm action={saveTeacherBlocks} reset className="card flex flex-wrap items-end gap-3">
        <input type="hidden" name="add" value="1" />
        <div>
          <label className="label" htmlFor="bt">선생님</label>
          <select id="bt" name="teacherId" className="input" defaultValue="" required>
            <option value="" disabled>
              고르기
            </option>
            {depts.map((d) => (
              <optgroup key={d} label={d}>
                {others
                  .filter((t) => (t.department?.trim() || "교과 없음") === d)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="bs">교체 불가 시간</label>
          <input id="bs" name="slots" className="input w-48" placeholder="화5-7, 목5·6" required maxLength={100} />
        </div>
        <div>
          <label className="label" htmlFor="bl">사유 (선택)</label>
          <input id="bl" name="label" className="input w-32" placeholder="겸임" maxLength={30} />
        </div>
        <SubmitButton>추가</SubmitButton>
        <p className="w-full text-xs text-muted">
          요일 뒤에 교시를 적습니다. 이어진 교시는 5-7, 떨어진 교시는 5·7 또는 5,7. 요일별 교시 수: {["월", "화", "수", "목", "금"].map((d, i) => `${d}${ppd[i]}`).join(" ")}
        </p>
      </ActionForm>

      <div className="card space-y-2">
        <div className="h2">정해진 선생님 {withBlocks.length}</div>
        {withBlocks.length === 0 ? (
          <p className="text-sm text-muted">아직 없습니다. 위에서 추가하거나, 시간표 가져오기 앱 양식의 선생님 시트 &lsquo;교체 불가 시간&rsquo; 칸에 적어 올리세요.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-edge text-left">
                  <th className="py-1.5 pl-1">선생님</th>
                  <th>교체 불가 시간</th>
                  <th>사유</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {withBlocks.map((t) => {
                  const list = byTeacher.get(t.id)!;
                  const formId = `blk${t.id}`;
                  return (
                    <tr key={t.id} className="border-b border-line">
                      <td className="py-1.5 pl-1 font-semibold">
                        {t.name}
                        <span className="ml-1.5 text-xs font-normal text-muted">{t.department}</span>
                        {!t.active && <span className="ml-1.5 text-xs font-normal text-muted">(재직 해제)</span>}
                      </td>
                      <td>
                        <ActionForm id={formId} action={saveTeacherBlocks}>
                          <input type="hidden" name="teacherId" value={t.id} />
                        </ActionForm>
                        <input form={formId} name="slots" defaultValue={formatBlocks(list)} className="input w-48" aria-label={`${t.name} 교체 불가 시간`} maxLength={100} />
                      </td>
                      <td>
                        <input form={formId} name="label" defaultValue={list.find((b) => b.label)?.label ?? ""} className="input w-32" aria-label={`${t.name} 사유`} maxLength={30} />
                      </td>
                      <td className="space-x-2 text-right whitespace-nowrap">
                        <SubmitButton form={formId} className="btn">
                          저장
                        </SubmitButton>
                        <SubmitButton form={formId} name="clear" value="1" className="btn" confirm={`${t.name} 선생님 교체 불가 시간을 모두 지울까요?`}>
                          지우기
                        </SubmitButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card space-y-2">
        <div className="h2">이 날만 교체 불가 {dayRows.length}</div>
        {dayRows.length === 0 ? (
          <p className="text-sm text-muted">오늘부터는 없습니다. 교체 화면에서 선생님 시간표 칸을 오른쪽 클릭 → &lsquo;이 시간 교체 불가(이 날만)&rsquo;으로 정합니다.</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {dayRows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-1.5">
                <span className="mono w-28">{formatDateShort(r.date)} {r.period}교시</span>
                <span className="font-semibold">{m.names.teacher(r.teacherId)}</span>
                {r.label && <span className="text-muted">{r.label}</span>}
                <ActionForm action={deleteDayBlock} className="ml-auto">
                  <input type="hidden" name="id" value={r.id} />
                  <SubmitButton className="btn">풀기</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
