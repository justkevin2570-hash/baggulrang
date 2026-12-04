import ActionForm from "@/components/ActionForm";
import Link from "next/link";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import { formatDateLong, formatDateShort, isDateStr, todayKST, weekdayName } from "@/lib/timetable/dates";
import { lessonOn } from "@/lib/timetable/effective";
import SubmitButton from "@/components/SubmitButton";
import AdminHead, { Notice } from "@/components/AdminHead";
import LessonsPicker from "./ClassSelect";
import { deleteLesson, moveLessonSet, saveLesson } from "../actions";
import { readFlash } from "@/lib/server/flash";

export const metadata = { title: "기본 시간표 편집" };

/** 교과별로 묶어 이름순 */
const byDept = <T extends { name: string; department: string | null }>(list: T[]) =>
  [...list].sort((a, b) => (a.department ?? "힣").localeCompare(b.department ?? "힣", "ko") || a.name.localeCompare(b.name, "ko"));

export default async function LessonsAdmin({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const m = await getMaster();
  const today = todayKST();
  // 언제부터 바꿀지(그 날의 시간표를 보여 주고, 고치면 그 날부터 바뀐다). 지난 날짜는 오늘로
  const from = isDateStr(sp.from) ? sp.from : today;
  const future = from > today;
  // 지난 날짜: 그때의 기본 시간표를 보기만 한다(지난 시간표는 고치지 않는다)
  const past = from < today;

  // 학급 기준 / 선생님 기준. 없는 번호가 오면 첫 학급으로
  const teacherView = sp.teacher != null && m.teacherById.has(Number(sp.teacher));
  const teacherId = teacherView ? Number(sp.teacher) : 0;
  const classId = teacherView ? 0 : m.classById.has(Number(sp.class)) ? Number(sp.class) : (m.classes[0]?.id ?? 0);
  const cls = m.classById.get(classId);
  const teacher = m.teacherById.get(teacherId);

  const onDate = m.lessons.filter((l) => lessonOn(l, from));
  const lessons = onDate.filter((l) => (teacherView ? l.teacherId === teacherId : l.classIds.includes(classId)));
  const wd = sp.wd ? Number(sp.wd) : null;
  const p = sp.p ? Number(sp.p) : null;
  const editing = sp.edit && !past ? onDate.find((l) => l.id === Number(sp.edit)) : undefined;
  const maxP = Math.max(0, ...m.engineSettings.periodsPerDay);
  const base = `/admin/lessons?${teacherView ? `teacher=${teacherId}` : `class=${classId}`}${from !== today ? `&from=${from}` : ""}`;
  const back = `${base}${wd ? `&wd=${wd}&p=${p}` : ""}${editing ? `&edit=${editing.id}` : ""}`;
  const formOpen = !past && ((wd && p) || editing);
  // 고를 학급: 고치는 수업의 학년(선생님 보기에서 새로 넣을 때는 모든 학급)
  const grade = editing ? m.classById.get(editing.classIds[0])?.grade : cls?.grade;
  const pickClasses = grade != null ? m.classes.filter((c) => c.grade === grade) : m.classes;
  // 재직 해제한 선생님은 목록에서 빼되, 지금 고치는 수업의 선생님이면 남긴다
  const pickTeachers = byDept(m.teachers.filter((t) => t.active || t.id === editing?.teacherId || t.id === teacherId));
  // 앞으로 시간표가 바뀌는 날(엑셀을 '○월 ○일부터'로 가져왔거나, 날짜를 정해 고친 경우)
  const changeDays = [...new Set(m.lessons.map((l) => l.validFrom).filter((d): d is string => !!d && d > today))].sort();
  // 고치는 수업이 세트수업이면: 같은 시간·같은 묶음 이름의 수업들(한꺼번에 옮길 수 있다)
  const setMates = editing?.groupName ? onDate.filter((l) => l.groupName === editing.groupName && l.weekday === editing.weekday && l.period === editing.period) : [];
  type L = (typeof lessons)[number];
  /** 한 칸의 수업: 학급 보기에서 세트수업(같은 묶음 이름, 여러 반)은 한 덩어리로 묶는다 */
  const groupCell = (here: L[]) => {
    const out: { set: string | null; items: L[] }[] = [];
    for (const l of here) {
      const set = !teacherView && l.groupName && l.classIds.length > 1 ? l.groupName : null;
      const g = set ? out.find((x) => x.set === set) : undefined;
      if (g) g.items.push(l);
      else out.push({ set, items: [l] });
    }
    return out;
  };
  const chipBody = (l: L) => (
    <>
      <b>{m.names.subject(l.subjectId)}</b> {others(l)}
      {l.groupName && (
        <div className="text-xs opacity-80">
          {l.groupName}
          {!teacherView && ` · ${m.names.classes(l.classIds)}`}
        </div>
      )}
    </>
  );
  const chip = (l: L) =>
    past ? (
      <div key={l.id} className="mb-1 bg-paper px-1.5 py-1 text-xs">
        {chipBody(l)}
      </div>
    ) : (
      // #form: 휴대폰에서는 고치는 칸이 표 아래에 있으므로 누르면 그리로 내려간다
      <Link key={l.id} href={`${base}&edit=${l.id}#form`} className={`mb-1 block px-1.5 py-1 text-xs hover:bg-quiet ${editing?.id === l.id ? "bg-ink text-white hover:bg-ink" : "bg-paper"}`}>
        {chipBody(l)}
      </Link>
    );
  const others = (l: (typeof lessons)[number]) => (teacherView ? m.names.classes(l.classIds) : m.names.teacher(l.teacherId));

  return (
    <div className="space-y-4">
      <AdminHead title="기본 시간표 편집">
        빈칸의 <b className="text-ink">+</b>를 눌러 넣고, 수업을 눌러 고칩니다. 고치면 <b className="text-ink">{future ? formatDateLong(from) : "오늘"}부터</b> 바뀌고, 그 전 시간표와 교체 기록은 그대로 남습니다. 날짜를 지난 날로 바꾸면 그때의 시간표를 볼 수 있습니다.
      </AdminHead>
      <LessonsPicker
        mode={teacherView ? "teacher" : "class"}
        value={teacherView ? teacherId : classId}
        classes={m.classes.map((c) => ({ id: c.id, label: `${c.grade}-${c.number}`, group: `${c.grade}학년` }))}
        teachers={byDept(m.teachers.filter((t) => t.active || onDate.some((l) => l.teacherId === t.id))).map((t) => ({ id: t.id, label: `${t.name}${t.active ? "" : " (재직 해제)"}`, group: t.department ?? "교과 없음" }))}
        from={from}
        today={today}
      />
      {(future || past || changeDays.length > 0) && (
        <div className="box-warn p-3 text-sm">
          {past ? (
            <>
              <b>{formatDateLong(from)}의 기본 시간표</b>입니다(보기만 됩니다. 지난 시간표는 고치지 않습니다).{" "}
              <Link href={base.replace(/&from=[^&]*/, "")} className="underline underline-offset-4">
                오늘 시간표로 돌아가기
              </Link>
            </>
          ) : future ? (
            <>
              <b>{formatDateLong(from)}부터의 시간표</b>를 보고 있습니다. 여기서 고치면 그 날부터 바뀝니다.{" "}
              <Link href={base.replace(/&from=[^&]*/, "")} className="underline underline-offset-4">
                오늘 시간표로 돌아가기
              </Link>
            </>
          ) : (
            <>지금 돌아가는(오늘) 시간표입니다. </>
          )}
          {changeDays.filter((d) => d !== from).length > 0 && (
            <span className="ml-1">
              시간표가 바뀌는 날:{" "}
              {changeDays
                .filter((d) => d !== from)
                .map((d) => (
                  <Link key={d} href={`${base.replace(/&from=[^&]*/, "")}&from=${d}`} className="mr-2 underline underline-offset-4">
                    {formatDateShort(d)}부터 보기
                  </Link>
                ))}
            </span>
          )}
        </div>
      )}
      <Notice error={fl.error} />
      {teacherView && teacher && !teacher.active && (
        <p className="box-warn p-3 text-sm">
          {teacher.name} 선생님은 재직 해제 상태입니다. 남은 수업 {lessons.length}개를 눌러 다른 선생님으로 바꾸거나 지워 주세요.
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] table-fixed grid-table bg-white">
            <caption className="sr-only">{teacherView ? `${teacher?.name} 선생님` : `${cls?.grade}-${cls?.number} 학급`} 기본 시간표</caption>
            <thead>
              <tr>
                <th className="w-12 border border-line border-b-edge print:border-b-ink bg-paper" />
                {[1, 2, 3, 4, 5].map((d) => (
                  <th key={d} className="border border-line border-b-edge print:border-b-ink bg-paper py-1.5 text-sm font-bold">
                    {weekdayName(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: maxP }, (_, i) => i + 1).map((pp) => (
                <tr key={pp}>
                  <th scope="row" className="mono border border-line bg-paper text-center text-base font-semibold">
                    {pp}
                  </th>
                  {[1, 2, 3, 4, 5].map((d) => {
                    if (pp > (m.engineSettings.periodsPerDay[d - 1] ?? 0)) return <td key={d} className="border border-line bg-faint" />;
                    const here = lessons.filter((l) => l.weekday === d && l.period === pp);
                    const sel = (wd === d && p === pp) || (editing && editing.weekday === d && editing.period === pp);
                    return (
                      <td key={d} className={`h-14 border border-line p-1 align-top ${sel ? "bg-signal-soft shadow-[inset_0_0_0_2px_var(--color-ink)]" : ""}`}>
                        {groupCell(here).map((g) =>
                          g.set ? (
                            // 세트수업(여러 반이 나뉘어 듣는 수업)은 접어 둔다: 누르면 과목이 펼쳐진다
                            <details key={g.set} open={g.items.some((l) => l.id === editing?.id)} className="mb-1 bg-paper text-xs">
                              <summary className="cursor-pointer px-1.5 py-1 font-semibold select-none hover:bg-quiet">
                                {g.set} <span className="font-normal text-muted">{g.items.length}과목</span>
                              </summary>
                              <div className="space-y-0.5 border-t border-line p-0.5">{g.items.map(chip)}</div>
                            </details>
                          ) : (
                            g.items.map(chip)
                          ),
                        )}
                        {!past && (
                          <Link href={`${base}&wd=${d}&p=${pp}#form`} aria-label={`${weekdayName(d)}요일 ${pp}교시에 수업 넣기`} className="block text-center text-sm text-muted hover:bg-paper hover:text-ink">
                            +
                          </Link>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {formOpen && (
          <ActionForm id="form" action={saveLesson} className="card h-fit scroll-mt-32 space-y-3">
            <div className="h2">{editing ? "수업 고치기" : "수업 넣기"}</div>
            <p className="text-xs text-muted">{future ? `${formatDateLong(from)}부터 바뀝니다.` : "오늘부터 바뀝니다. 다른 날부터 바꾸려면 위 '언제부터 바꿀지'에서 날짜를 고르세요."}</p>
            <input type="hidden" name="id" value={editing?.id ?? ""} />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="from" value={from} />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="l-wd">요일</label>
                <select id="l-wd" name="weekday" className="input w-full" defaultValue={editing?.weekday ?? wd ?? 1}>
                  {[1, 2, 3, 4, 5].map((d) => (
                    <option key={d} value={d}>
                      {weekdayName(d)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="l-p">교시</label>
                <select id="l-p" name="period" className="input w-full" defaultValue={editing?.period ?? p ?? 1}>
                  {Array.from({ length: maxP }, (_, i) => i + 1).map((x) => (
                    <option key={x} value={x}>
                      {x}교시
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="l-subj">과목</label>
              <select id="l-subj" name="subjectId" className="input w-full" defaultValue={editing?.subjectId ?? ""} required>
                <option value="" disabled>
                  선택
                </option>
                {m.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="l-t">선생님</label>
              <select id="l-t" name="teacherId" className="input w-full" defaultValue={editing?.teacherId ?? (teacherView ? teacherId : "")} required>
                <option value="" disabled>
                  선택
                </option>
                {pickTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.department ? ` (${t.department})` : ""}
                    {t.active ? "" : " · 재직 해제"}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="l-room">특별실</label>
              <select id="l-room" name="roomId" className="input w-full" defaultValue={editing?.roomId ?? ""}>
                <option value="">(교실)</option>
                {m.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <fieldset>
              <legend className="label">학급 (이동수업이면 여러 학급 선택)</legend>
              <div className="flex max-h-40 flex-wrap gap-x-3 gap-y-1 overflow-y-auto">
                {pickClasses.map((c) => (
                  <label key={c.id} className="flex min-h-8 items-center gap-1 text-sm">
                    <input type="checkbox" name="classIds" value={c.id} defaultChecked={editing ? editing.classIds.includes(c.id) : c.id === classId} />
                    {c.grade}-{c.number}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label className="label" htmlFor="l-group">세트수업(이동수업 묶음) 이름</label>
              <input id="l-group" name="groupName" className="input w-full" maxLength={50} defaultValue={editing?.groupName ?? ""} placeholder="예: 2학년 선택A (일반 수업은 비움)" />
              <p className="mt-1 text-xs text-muted">같은 시간에 같은 학급들이 여러 과목으로 나뉘면, 그 과목 모두에 같은 이름을 넣으세요. 세트수업은 교체할 때 시간을 옮기지 않습니다.</p>
            </div>
            <div className="flex gap-2">
              <SubmitButton>저장</SubmitButton>
              <Link href={base} className="btn">
                닫기
              </Link>
            </div>
          </ActionForm>
        )}
        {editing && setMates.length > 1 && (
          <ActionForm action={moveLessonSet} className="card h-fit space-y-3 xl:col-start-2">
            <div className="h2">세트 전체 옮기기</div>
            <p className="text-xs text-muted">
              <b className="text-ink">{editing.groupName}</b>의 {setMates.length}과목({setMates.map((l) => `${m.names.subject(l.subjectId)} ${m.names.teacher(l.teacherId)}`).join(", ")})을 한꺼번에 다른 시간으로 옮기거나 묶음 이름을 바꿉니다. 하나라도 겹치면 아무것도 바뀌지 않습니다.
            </p>
            <input type="hidden" name="id" value={editing.id} />
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="from" value={from} />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label" htmlFor="s-wd">요일</label>
                <select id="s-wd" name="weekday" className="input w-full" defaultValue={editing.weekday}>
                  {[1, 2, 3, 4, 5].map((d) => (
                    <option key={d} value={d}>
                      {weekdayName(d)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="s-p">교시</label>
                <select id="s-p" name="period" className="input w-full" defaultValue={editing.period}>
                  {Array.from({ length: maxP }, (_, i) => i + 1).map((x) => (
                    <option key={x} value={x}>
                      {x}교시
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label" htmlFor="s-group">묶음 이름</label>
              <input id="s-group" name="groupName" className="input w-full" maxLength={50} defaultValue={editing.groupName ?? ""} required />
            </div>
            <SubmitButton className="btn w-full" confirm={`${editing.groupName} ${setMates.length}과목을 모두 옮길까요? ${future ? formatDateLong(from) : "오늘"}부터 바뀝니다.`}>
              세트 {setMates.length}과목 모두 저장
            </SubmitButton>
          </ActionForm>
        )}
        {editing && (
          <ActionForm action={deleteLesson} className="xl:col-start-2">
            <input type="hidden" name="id" value={editing.id} />
            <input type="hidden" name="back" value={base} />
            <input type="hidden" name="from" value={from} />
            <SubmitButton className="btn-danger w-full" confirm={`이 수업을 기본 시간표에서 뺄까요? ${future ? formatDateLong(from) : "오늘"}부터 시간표에 나오지 않습니다(그 전 시간표와 교체 기록은 남습니다).`}>
              이 수업 빼기
            </SubmitButton>
          </ActionForm>
        )}
      </div>
    </div>
  );
}
