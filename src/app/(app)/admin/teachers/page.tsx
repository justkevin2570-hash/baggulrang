import ActionForm from "@/components/ActionForm";
import { db, schema } from "@/db";
import { lockedLoginIds, requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import Link from "next/link";
import SubmitButton from "@/components/SubmitButton";
import AdminHead, { Notice } from "@/components/AdminHead";
import { deleteAdminAccount, deleteTeacher, fillDepartments, deleteTeacherAccount, saveAdminAccount, handOverLessons, saveTeacher, setAdmin, setEventPermission, unlockLogin } from "../actions";
import { todayKST } from "@/lib/timetable/dates";
import BulkAccounts from "./BulkAccounts";
import { guessEmptyDepartments } from "@/lib/timetable/departments";
import { PUBLIC_NAME_MAX } from "@/lib/timetable/publicNames";
import { syncPublicNames } from "@/lib/server/publicNames";
import SaveAll from "./SaveAll";
import RowSave from "./RowSave";
import { readFlash } from "@/lib/server/flash";
import { josa } from "@/lib/josa";

export const metadata = { title: "교사 · 계정" };

export default async function TeachersAdmin({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; deleted?: string; left?: string; done?: string; q?: string }> }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  // 학교 밖 보기 공개 이름(교과명·번호)을 지금 교과에 맞춘 뒤 읽는다
  await syncPublicNames();
  const m = await getMaster();
  const users = await db.select().from(schema.users);
  const userByTeacher = new Map(users.filter((u) => u.teacherId).map((u) => [u.teacherId!, u]));
  const adminOnly = users.filter((u) => u.teacherId == null && u.role === "admin").sort((a, b) => a.id - b.id);
  const depts = [...new Set(m.teachers.map((t) => t.department).filter((d): d is string => !!d))].sort((a, b) => a.localeCompare(b, "ko"));
  const hours = new Map<number, number>();
  for (const l of m.currentLessons) hours.set(l.teacherId, (hours.get(l.teacherId) ?? 0) + 1);

  // 지울 수 없는 이유(맡은 수업·교체·신청·복무 기록): 지우기 버튼 대신 '삭제 불가'로 보여 준다
  const [ovRows, reqRows, absRows, bundleRows] = await Promise.all([
    db.select({ t: schema.lessonOverrides.teacherId }).from(schema.lessonOverrides),
    db.select({ t: schema.changeRequests.teacherId, by: schema.changeRequests.requestedBy }).from(schema.changeRequests),
    db.select({ t: schema.absences.teacherId }).from(schema.absences),
    db.select({ by: schema.changeBundles.createdBy }).from(schema.changeBundles),
  ]);
  const teacherOfUser = new Map(users.filter((u) => u.teacherId).map((u) => [u.id, u.teacherId!]));
  const count = (list: (number | null | undefined)[]) => {
    const c = new Map<number, number>();
    for (const t of list) if (t != null) c.set(t, (c.get(t) ?? 0) + 1);
    return c;
  };
  const overrides = count(ovRows.map((r) => r.t));
  const requests = count(reqRows.flatMap((r) => [r.t, teacherOfUser.get(r.by)].filter((x, i, a) => x != null && a.indexOf(x) === i)));
  const absences = count(absRows.map((r) => r.t));
  const bundles = count(bundleRows.map((r) => (r.by != null ? teacherOfUser.get(r.by) : undefined)));
  const noDept = m.teachers.filter((t) => t.active && hours.has(t.id) && !t.department);
  // 가르치는 과목으로 짐작한 교과(비어 있는 선생님만)
  const guesses = guessEmptyDepartments(m.teachers, m.currentLessons, m.names.subject);
  const sureGuesses = guesses.filter((g) => g.dept);
  // 재직을 해제했는데 수업이 남은 선생님
  const goneWithLessons = m.teachers.filter((t) => !t.active && hours.has(t.id));
  // 이름·교과·아이디로 찾기
  const q = (sp.q ?? "").trim().slice(0, 20).toLowerCase();
  const shown = q ? m.teachers.filter((t) => [t.name, t.department ?? "", userByTeacher.get(t.id)?.loginId ?? ""].some((x) => x.toLowerCase().includes(q))) : m.teachers;
  // 비밀번호를 여러 번 틀려 지금 잠겨 있는 계정
  const locked = lockedLoginIds();
  const isLocked = (loginId: string | undefined) => !!loginId && locked.has(loginId.toLowerCase());
  const Unlock = ({ userId, loginId }: { userId: number; loginId: string }) => (
    <form action={unlockLogin} className="mt-1 flex items-center gap-1">
      <input type="hidden" name="userId" value={userId} />
      <span className="tag bg-amber-100 text-amber-800">잠김</span>
      <SubmitButton className="btn min-h-8 px-2 text-xs whitespace-nowrap" confirm={`${loginId} 계정의 로그인 잠금을 풀까요? 비밀번호는 그대로입니다.`}>
        잠금 풀기
      </SubmitButton>
    </form>
  );
  const whyNot = (id: number) =>
    [
      hours.get(id) && `맡은 수업 ${hours.get(id)}개`,
      overrides.get(id) && `교체·대강 기록 ${overrides.get(id)}건`,
      requests.get(id) && `교체 신청 ${requests.get(id)}건`,
      absences.get(id) && `복무 ${absences.get(id)}건`,
      bundles.get(id) && `확정한 교체 ${bundles.get(id)}건`,
    ].filter(Boolean) as string[];

  return (
    <div className="space-y-4">
      <AdminHead title="교사 · 계정">여러 줄을 고친 뒤 표 아래 &apos;고친 줄 모두 저장&apos;을 누르거나, 줄마다 저장을 누릅니다. 비밀번호를 다시 정해 주면 그 선생님은 다음 로그인 때 본인 비밀번호로 바꿔야 합니다. 비밀번호를 여러 번 틀려 잠긴 계정은 아이디 아래에 &apos;잠금 풀기&apos;가 나옵니다.</AdminHead>
      <Notice error={fl.error} saved={!!sp.saved} />
      {sp.deleted && <Notice saved>{sp.deleted} 선생님을 지웠습니다.</Notice>}
      {fl.done && <Notice saved>{fl.done}</Notice>}
      {(fl.left || goneWithLessons.length > 0) && (
        <div role="alert" className="space-y-1 box-warn p-4 text-sm">
          {fl.left && (
            <p>
              <b>{fl.left}</b>
            </p>
          )}
          {goneWithLessons.length > 0 && <p>
            재직 해제한 선생님의 수업은 학급 시간표에만 보이고 선생님 목록에서는 빠집니다. 기본 시간표 편집에서 다른 선생님으로 바꾸거나 지워 주세요:{" "}
            {goneWithLessons.map((t) => (
              <Link key={t.id} href={`/admin/lessons?teacher=${t.id}`} className="mr-2 font-semibold underline underline-offset-4">
                {t.name}({hours.get(t.id)}시간)
              </Link>
            ))}
          </p>}
        </div>
      )}

      <ActionForm action={saveTeacher} reset className="card flex flex-wrap items-end gap-2">
        <div className="h2 w-full">교사 추가</div>
        <div><label className="label">이름</label><input name="name" className="input" required /></div>
        <div><label className="label">교과</label><input name="department" className="input" list="depts" /></div>
        <div><label className="label">아이디</label><input name="loginId" className="input" autoCapitalize="none" placeholder="비우면 이름" /></div>
        <div><label className="label">처음 비밀번호(8자 이상)</label><input name="password" className="input" type="password" minLength={8} /></div>
        <input type="hidden" name="active" value="on" />
        <SubmitButton>추가</SubmitButton>
      </ActionForm>

      <datalist id="depts">
        {depts.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>
      <BulkAccounts missing={m.teachers.filter((t) => t.active && !userByTeacher.has(t.id)).length} />
      <details className="card">
        <summary className="h2 cursor-pointer">수업 넘기기 (휴직·기간제 선생님으로 바뀔 때)</summary>
        <ActionForm action={handOverLessons} className="mt-3 flex flex-wrap items-end gap-3">
          <p className="w-full text-sm text-muted">한 선생님의 기본 수업을 고른 날부터 다른 선생님에게 모두 넘깁니다. 그 전 시간표와 교체 기록은 원래 선생님 이름 그대로 남습니다. 기간제 선생님은 먼저 위 &apos;교사 추가&apos;로 넣으세요. 하나라도 겹치면 아무것도 바꾸지 않고 이유를 알려 줍니다.</p>
          <label>
            <span className="label">넘기는 선생님</span>
            <select name="fromTeacher" className="input" defaultValue="" required>
              <option value="" disabled>
                선택
              </option>
              {[...m.teachers].sort((a, b) => a.name.localeCompare(b.name, "ko")).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.department ? ` (${t.department})` : ""}
                  {hours.get(t.id) ? ` · ${hours.get(t.id)}시간` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">받는 선생님</span>
            <select name="toTeacher" className="input" defaultValue="" required>
              <option value="" disabled>
                선택
              </option>
              {m.teachers.filter((t) => t.active).sort((a, b) => a.name.localeCompare(b.name, "ko")).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.department ? ` (${t.department})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">언제부터</span>
            <input type="date" name="from" className="input" defaultValue={todayKST()} min={todayKST()} required />
          </label>
          <label className="flex min-h-10 items-center gap-1.5 text-sm">
            <input type="checkbox" name="homeroom" value="1" />
            담임 반도
          </label>
          <SubmitButton confirm="고른 날부터 수업을 모두 넘길까요? 넘긴 뒤에는 넘기는 선생님의 재직 체크를 끄면 됩니다.">넘기기</SubmitButton>
        </ActionForm>
      </details>
      {noDept.length > 0 && (
        <div className="box-warn p-4 text-sm">
          교과가 비어 있는 선생님 {noDept.length}명({noDept.map((t) => t.name).join(", ")}): 교과가 없으면 대강을 맡을 수 없고 자습만 됩니다. 교과 칸을 누르면 이미 쓴 교과 목록이 나옵니다.
          {sureGuesses.length > 0 && (
            <span className="mt-2 flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 basis-72">
                가르치는 과목으로 짐작한 교과: {sureGuesses.map((g) => `${g.name} → ${g.dept}`).join(", ")}
                {sureGuesses.length < noDept.length && " (나머지는 직접 적어 주세요)"}
              </span>
              <ActionForm action={fillDepartments}>
                <SubmitButton className="btn text-xs" confirm={`선생님 ${sureGuesses.length}명의 교과를 이대로 채울까요? 틀린 것은 나중에 표에서 고치면 됩니다.`}>
                  빈 교과 {sureGuesses.length}명 채우기
                </SubmitButton>
              </ActionForm>
            </span>
          )}
        </div>
      )}

      <form method="get" className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="tq">
          선생님 찾기
        </label>
        <input id="tq" name="q" defaultValue={sp.q ?? ""} className="input w-56" placeholder="이름·교과·아이디로 찾기" maxLength={20} />
        <button className="btn">찾기</button>
        {q && (
          <Link href="/admin/teachers" className="text-sm underline underline-offset-4">
            전체 보기
          </Link>
        )}
        <span className="ml-auto text-sm text-muted">
          {q ? `${shown.length}명 찾음 / ` : ""}전체 {m.teachers.length}명
        </span>
      </form>

      <div className="card overflow-x-auto p-0">
        <table className="table [&_td]:px-1.5 [&_td]:py-2 [&_th]:px-1.5 [&_th]:pt-3">
          <thead>
            <tr className="whitespace-nowrap"><th className="pl-3">이름</th><th>교과</th><th title="학교 밖 보기에 실명 대신 보이는 이름">공개 이름</th><th>담임</th><th>시수</th><th>재직</th><th>아이디</th><th>비밀번호 재설정</th><th /><th>권한</th><th /></tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={11} className="p-4 text-muted">
                  찾는 선생님이 없습니다.
                </td>
              </tr>
            )}
            {shown.map((t) => {
              const u = userByTeacher.get(t.id);
              const formId = `t${t.id}`;
              return (
                <tr key={t.id}>
                  <td className="pl-3"><input form={formId} name="name" defaultValue={t.name} className="input w-[5.5rem] px-2" aria-label="이름" /></td>
                  <td><input form={formId} name="department" defaultValue={t.department ?? ""} className="input w-[4.5rem] px-2" list="depts" aria-label="교과" /></td>
                  <td><input form={formId} name="publicName" defaultValue={t.publicNameAuto ? "" : (t.publicName ?? "")} placeholder={t.publicNameAuto ? (t.publicName ?? "") : ""} maxLength={PUBLIC_NAME_MAX} className="input w-[4.5rem] px-2" aria-label="공개 이름(비우면 교과명)" title="학교 밖 보기에 보이는 이름. 비우면 교과명(같은 교과가 여럿이면 번호)" /></td>
                  <td>
                    <select form={formId} name="homeroom" defaultValue={t.homeroomClassId ?? ""} className="input w-[4.5rem] px-1" aria-label="담임 반">
                      <option value="">없음</option>
                      {m.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.grade}-{c.number}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="text-center">{hours.get(t.id) ?? 0}</td>
                  <td><input form={formId} type="checkbox" name="active" defaultChecked={t.active} aria-label="재직" /></td>
                  <td>
                    <input form={formId} name="loginId" defaultValue={u?.loginId ?? t.name} className="input w-20 px-2" placeholder="없음" autoCapitalize="none" aria-label="아이디" />
                    {u && isLocked(u.loginId) && <Unlock userId={u.id} loginId={u.loginId} />}
                    {u && u.id !== me.id && (
                      <ActionForm action={deleteTeacherAccount}>
                        <input type="hidden" name="userId" value={u.id} />
                        <SubmitButton className="text-xs text-muted underline underline-offset-2 hover:text-ink" confirm={`${t.name} 선생님의 로그인 계정(${u.loginId})만 지울까요? 선생님과 시간표는 그대로 남고, 다시 로그인하려면 계정을 새로 만들어야 합니다.`}>
                          계정 지우기
                        </SubmitButton>
                      </ActionForm>
                    )}
                  </td>
                  <td><input form={formId} name="password" type="password" className="input w-28 px-2" placeholder={u ? "바꿀 때만" : "새 비밀번호"} minLength={8} autoComplete="new-password" aria-label="새 비밀번호" /></td>
                  <td>
                    {/* 그 자리에서 이 줄만 저장(화면을 새로 불러오지 않음) */}
                    <RowSave id={t.id} />
                  </td>
                  <td>
                    <div className="flex flex-wrap items-center gap-1">
                    {u && (
                      // 관리자는 선생님과 연결하지 않는다(아래 '관리자 계정'에서 따로 만듦). 예전에 연결된 계정만 교사로 돌릴 수 있다
                      u.role === "admin" && (
                        <ActionForm action={setAdmin} className="flex items-center gap-1">
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="role" value="teacher" />
                          <span className="badge bg-blue-100 text-blue-700">관리자</span>
                          <SubmitButton className="btn text-xs whitespace-nowrap" confirm={`${t.name} 선생님 계정을 교사로 돌릴까요? 관리 메뉴가 사라지고 교사 화면으로 바뀝니다.`}>
                            교사로 돌리기
                          </SubmitButton>
                        </ActionForm>
                      )
                    )}
                    {u &&
                      (u.role === "admin" ? null : (
                        <form action={setEventPermission} className="flex items-center gap-1.5">
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="on" value={u.canManageEvents ? "0" : "1"} />
                          <SubmitButton
                            className={`btn text-xs whitespace-nowrap ${u.canManageEvents ? "border-teal-700 bg-teal-700 text-white hover:bg-teal-800" : ""}`}
                            confirm={u.canManageEvents ? `${t.name} 선생님의 행사 처리 권한을 끌까요?` : `${t.name} 선생님에게 행사 처리 권한을 줄까요? (행사 등록·수정·취소 가능)`}
                          >
                            {u.canManageEvents ? "행사 권한 켜짐" : "행사 권한 주기"}
                          </SubmitButton>
                        </form>
                      ))}
                    </div>
                  </td>
                  <td>
                    {whyNot(t.id).length ? (
                      <span
                        className="inline-flex min-h-9 cursor-help items-center px-1 text-xs whitespace-nowrap text-muted underline decoration-dotted underline-offset-4"
                        title={`지울 수 없습니다(${whyNot(t.id).join(", ")}). 재직 체크를 끄면 목록과 대강 후보에서 빠집니다.`}
                      >
                        삭제 불가
                      </span>
                    ) : (
                      <ActionForm action={deleteTeacher}>
                        <input type="hidden" name="id" value={t.id} />
                        <SubmitButton className="btn text-xs" confirm={`${t.name} 선생님을 지울까요? 로그인 계정도 함께 지워지고 되돌릴 수 없습니다.`}>
                          지우기
                        </SubmitButton>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <SaveAll />
      <section className="card space-y-3">
        <div className="h2">관리자 계정</div>
        <p className="text-sm text-muted">관리 업무 전용 계정입니다. 선생님과 연결하지 않으며, 관리 업무를 맡은 선생님도 본인 수업은 교사용 아이디로 신청합니다. 비밀번호를 다시 정하면 그 계정은 다음 로그인 때 새 비밀번호로 바꿔야 합니다.</p>
        {/* 휴대폰: 표가 넓으면 옆으로 밀어 본다 */}
        <div className="overflow-x-auto">
        <table className="table w-auto">
          <tbody>
            {adminOnly.map((u) => (
              <tr key={u.id}>
                <td>
                  <input form={`a${u.id}`} name="loginId" defaultValue={u.loginId} className="input w-32" aria-label="아이디" />
                  {isLocked(u.loginId) && <Unlock userId={u.id} loginId={u.loginId} />}
                </td>
                <td><input form={`a${u.id}`} name="password" type="password" className="input w-36" placeholder="비밀번호 변경 시 입력" minLength={8} /></td>
                <td>
                  <ActionForm id={`a${u.id}`} action={saveAdminAccount}>
                    <input type="hidden" name="id" value={u.id} />
                    <SubmitButton className="btn text-xs">저장</SubmitButton>
                  </ActionForm>
                </td>
                <td>
                  {u.id === me.id ? (
                    <span className="text-xs text-muted">지금 로그인한 계정</span>
                  ) : (
                    <ActionForm action={deleteAdminAccount}>
                      <input type="hidden" name="id" value={u.id} />
                      <SubmitButton className="btn text-xs" confirm={`관리자 계정 ${josa(u.loginId, "을/를")} 지울까요?`}>지우기</SubmitButton>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <ActionForm action={saveAdminAccount} reset className="flex flex-wrap items-end gap-2">
          <div><label className="label">새 관리자 아이디</label><input name="loginId" className="input w-32" required /></div>
          <div><label className="label">처음 비밀번호(8자 이상)</label><input name="password" type="password" className="input w-36" minLength={8} required /></div>
          <SubmitButton className="btn">관리자 계정 추가</SubmitButton>
        </ActionForm>
      </section>
      <p className="text-xs text-muted">아이디는 대소문자를 가리지 않습니다. 계정이 없는 선생님은 아이디 칸에 이름이 미리 들어 있어, 비밀번호만 넣고 저장하면 이름으로 계정이 만들어집니다. &apos;삭제 불가&apos;에 마우스를 올리면(휴대폰은 길게 누르면) 이유가 나옵니다. 재직을 해제한 선생님은 로그인할 수 없습니다. 비활성(재직 해제) 교사는 대강 후보에서 빠집니다. 지우기는 맡은 수업과 교체·신청·복무 기록이 없는 교사만 됩니다. 행사 처리 권한을 받은 교사는 행사(체육대회·시험 등)를 등록·수정·취소할 수 있고, 수업 교체 확정은 여전히 관리자만 합니다.</p>
    </div>
  );
}
