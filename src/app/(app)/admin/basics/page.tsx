import ActionForm from "@/components/ActionForm";
import { requireAdmin } from "@/lib/server/auth";
import { getMaster } from "@/lib/server/data";
import SubmitButton from "@/components/SubmitButton";
import AdminHead, { Notice } from "@/components/AdminHead";
import { addBasic, deleteBasic, renameBasic } from "../actions";
import { readFlash } from "@/lib/server/flash";
import { josa } from "@/lib/josa";

export const metadata = { title: "학급 · 과목 · 특별실" };

/** 이름표 하나: 누르면 펼쳐져서 이름을 고치거나 지울 수 있다(마우스를 올리지 않아도, 터치 화면에서도) */
function Item({ label, mark, kind, id, what, children }: { label: string; mark?: string; kind: string; id: number; what: string; children: React.ReactNode }) {
  return (
    <details className="group border border-line bg-white rounded-lg open:w-full open:border-edge">
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 px-2.5 text-sm font-semibold select-none hover:bg-paper">
        {label}
        {mark && <span className="tag bg-signal-soft text-ink">{mark}</span>}
        <span className="text-xs font-normal text-muted group-open:hidden">고치기</span>
      </summary>
      <div className="flex flex-wrap items-end gap-2 border-t border-line p-2.5">
        <ActionForm action={renameBasic} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          {children}
          <SubmitButton className="btn">저장</SubmitButton>
        </ActionForm>
        <ActionForm action={deleteBasic} className="ml-auto">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="id" value={id} />
          <SubmitButton className="btn-danger" confirm={`${what} ${josa(`'${label}'`, "을/를")} 지울까요? 시간표에서 쓰고 있으면 지워지지 않습니다.`}>
            지우기
          </SubmitButton>
        </ActionForm>
      </div>
    </details>
  );
}

export default async function BasicsAdmin({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  // 주소의 안내 글은 서버가 서명한 것만(10차 점검 AE14)
  const fl = readFlash(sp);
  const m = await getMaster();
  return (
    <div className="space-y-4">
      <AdminHead title="학급 · 과목 · 특별실">이름을 누르면 고치거나 지울 수 있습니다. 이름을 고쳐도 시간표와 기록은 그대로 이어집니다.</AdminHead>
      <Notice error={fl.error} saved={!!sp.saved} />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card space-y-3">
          <div className="h2">
            학급 <span className="mono text-sm font-normal text-muted">{m.classes.length}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {m.classes.map((c) => (
              <Item key={c.id} label={`${c.grade}-${c.number}`} kind="class" id={c.id} what="학급">
                <label>
                  <span className="label">학년</span>
                  <input name="grade" type="number" min={1} max={9} defaultValue={c.grade} className="input w-20" required />
                </label>
                <label>
                  <span className="label">반</span>
                  <input name="number" type="number" min={1} max={99} defaultValue={c.number} className="input w-20" required />
                </label>
              </Item>
            ))}
          </div>
          <ActionForm action={addBasic} reset className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <input type="hidden" name="kind" value="class" />
            <label>
              <span className="label">학년</span>
              <input name="grade" type="number" min={1} max={9} className="input w-20" required />
            </label>
            <label>
              <span className="label">반</span>
              <input name="number" type="number" min={1} max={99} className="input w-20" required />
            </label>
            <SubmitButton className="btn">학급 추가</SubmitButton>
          </ActionForm>
        </section>

        <section className="card space-y-3">
          <div className="h2">
            과목 <span className="mono text-sm font-normal text-muted">{m.subjects.length}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {m.subjects.map((s) => (
              <Item key={s.id} label={s.name} mark={s.isCreative ? "창체" : undefined} kind="subject" id={s.id} what="과목">
                <label>
                  <span className="label">과목 이름</span>
                  <input name="name" defaultValue={s.name} className="input w-40 max-w-full" maxLength={50} required />
                </label>
                <label>
                  <span className="label">짧은 이름(엑셀 표기)</span>
                  <input name="shortName" defaultValue={s.shortName ?? ""} className="input w-28" maxLength={10} />
                </label>
                <label className="flex min-h-10 items-center gap-1.5 text-sm">
                  <input type="checkbox" name="isCreative" value="1" defaultChecked={s.isCreative} />
                  창체
                </label>
              </Item>
            ))}
          </div>
          <p className="text-xs text-muted">창체로 표시한 과목(자율·진로·동아리 등)은 교체할 때 추천 목록에 나오지 않고 초록·노랑 칸으로 표시되지 않습니다. 눌러서 바꿀 수는 있습니다.</p>
          <ActionForm action={addBasic} reset className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <input type="hidden" name="kind" value="subject" />
            <label className="min-w-0 flex-1">
              <span className="label">과목 이름</span>
              <input name="name" className="input w-full" maxLength={50} required />
            </label>
            <label>
              <span className="label">짧은 이름</span>
              <input name="shortName" className="input w-24" maxLength={10} />
            </label>
            <SubmitButton className="btn">과목 추가</SubmitButton>
          </ActionForm>
        </section>

        <section className="card space-y-3">
          <div className="h2">
            특별실 <span className="mono text-sm font-normal text-muted">{m.rooms.length}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {m.rooms.length === 0 && <p className="text-sm text-muted">아직 없습니다. 과학실·음악실처럼 한 번에 한 반만 쓸 수 있는 교실을 넣으면 겹치지 않게 검사합니다.</p>}
            {m.rooms.map((r) => (
              <Item key={r.id} label={r.name} kind="room" id={r.id} what="특별실">
                <label>
                  <span className="label">특별실 이름</span>
                  <input name="name" defaultValue={r.name} className="input w-40 max-w-full" maxLength={50} required />
                </label>
              </Item>
            ))}
          </div>
          <ActionForm action={addBasic} reset className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <input type="hidden" name="kind" value="room" />
            <label className="min-w-0 flex-1">
              <span className="label">특별실 이름</span>
              <input name="name" placeholder="예: 과학실1" className="input w-full" maxLength={50} required />
            </label>
            <SubmitButton className="btn">특별실 추가</SubmitButton>
          </ActionForm>
        </section>
      </div>
    </div>
  );
}
