"use client";

import { useActionState, useMemo, useState } from "react";
import { safeStateAction } from "@/lib/actionError";
import SubmitButton from "@/components/SubmitButton";
import { confirmImport, previewImport, type PreviewState } from "./actions";
import { subjectHint } from "@/lib/import/subjectNames";

const DAYS = ["월", "화", "수", "목", "금"];

export default function ImportForm({ today, defaultAll, defaultFrom }: { today: string; defaultAll: boolean; defaultFrom: string }) {
  const [state, action] = useActionState<PreviewState, FormData>(safeStateAction(previewImport), {});

  return (
    <div className="space-y-4">
      <form action={action} className="card flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="file">시간표 엑셀(.xlsx) — 앱 양식 또는 전체 교사 시간표 양식</label>
          <input id="file" name="file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="input py-1.5" required />
        </div>
        <SubmitButton>올려서 확인하기</SubmitButton>
      </form>

      {state.error && <div className="card border-red-300 bg-red-50 text-sm whitespace-pre-line text-red-800">{state.error}</div>}
      {state.lessons && <Preview state={state} today={today} defaultAll={defaultAll} defaultFrom={defaultFrom} />}
    </div>
  );
}

function Preview({ state, today, defaultAll, defaultFrom }: { state: PreviewState; today: string; defaultAll: boolean; defaultFrom: string }) {
  const c = state.counts!;
  const blocked = state.errors!.length > 0;
  const list = state.format === "list";
  const lossText =
    state.losses && (state.losses.overrides || state.losses.requests)
      ? ` 없어지는 수업에 걸린 앞으로의 교체 ${state.losses.overrides}건은 짝 수업까지 함께 없어지고, 진행 중 신청 ${state.losses.requests}건은 무효가 됩니다.`
      : "";

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="h2">반영 전 확인</div>
        <p className="text-sm">
          {list ? "앱 양식" : "전체 교사 시간표 양식"} · {[state.term].filter(Boolean).join(" · ") || state.file} — 교사 <b>{state.teachers!.length}</b>명, 학급 <b>{state.classes!.length}</b>개, 요일별 교시 {state.periodsPerDay!.join("·")}
        </p>
        <div className="grid gap-2 text-sm sm:grid-cols-4">
          <Stat label="새로 넣을 수업" value={c.insert} />
          <Stat label={list ? "반·묶음·특별실이 바뀌는 수업" : "학급·묶음이 바뀌는 수업"} value={c.update} />
          <Stat label="지울 수업" value={c.delete} />
          <Stat label="그대로 두는 수업" value={c.keep} />
        </div>

        <div className="space-y-1 text-sm">
          {state.sets!.length > 0 && (
            <details>
              <summary className="cursor-pointer"><b>세트수업 {state.sets!.length}개</b>: {state.sets!.map((s) => s.name).join(", ")}</summary>
              <ul className="list-disc pl-5">{state.sets!.map((s) => <li key={s.name}><b>{s.name}</b>: {s.subjects.join(", ")}</li>)}</ul>
            </details>
          )}
          {state.newClasses!.length > 0 && <p><b>새 학급 {state.newClasses!.length}</b>: {state.newClasses!.join(", ")}</p>}
          {!!state.newRooms?.length && <p><b>새 특별실 {state.newRooms.length}</b>: {state.newRooms.join(", ")}</p>}
          {list && state.newSubjects!.length > 0 && <p><b>새 과목 {state.newSubjects!.length}</b>: {state.newSubjects!.map((x) => x || "세트수업").join(", ")}</p>}
          {!!state.blockChanges?.length && (
            <details>
              <summary className="cursor-pointer"><b>교체 불가 시간이 바뀌는 선생님 {state.blockChanges.length}</b></summary>
              <ul className="list-disc pl-5">{state.blockChanges.map((x) => <li key={x}>{x}</li>)}</ul>
            </details>
          )}
          {!!state.deptChanges?.length && (
            <details>
              <summary className="cursor-pointer"><b>교과가 바뀌는 선생님 {state.deptChanges.length}</b> (대강 기준이 바뀝니다)</summary>
              <ul className="list-disc pl-5">{state.deptChanges.map((x) => <li key={x}>{x}</li>)}</ul>
            </details>
          )}
          {!!state.deptGuesses?.length && (
            <details>
              <summary className="cursor-pointer"><b>가르치는 과목으로 교과를 채울 선생님 {state.deptGuesses.length}</b> (교과가 비어 있던 선생님만)</summary>
              <ul className="list-disc pl-5">{state.deptGuesses.map((x) => <li key={x}>{x}</li>)}</ul>
              <p className="text-xs text-muted">틀린 교과는 가져온 뒤 교사 · 계정에서 고치면 됩니다.</p>
            </details>
          )}
          {!!state.deptUnknown?.length && (
            <p className="text-amber-800">
              <b>교과를 짐작하지 못한 선생님 {state.deptUnknown.length}</b>: {state.deptUnknown.join(", ")}
              <span className="block text-xs text-muted">통합사회·통합과학처럼 여러 교과가 함께 가르치는 과목만 맡았거나, 과목 이름을 알 수 없습니다. 가져온 뒤 교사 · 계정에서 적어 주세요.</span>
            </p>
          )}
          {state.newTeachers!.length > 0 && (
            <p>
              <b>새 교사 {state.newTeachers!.length}</b>: {state.newTeachers!.join(", ")}
              <span className="block text-xs text-muted">
                {list
                  ? "로그인 계정은 가져온 뒤 교사 · 계정에서 만들어 주세요."
                  : "로그인 계정은 가져온 뒤 교사 · 계정에서 만들어 주세요. 교과는 위처럼 가르치는 과목으로 채웁니다."}
              </span>
            </p>
          )}
        </div>
        {state.errors!.length > 0 && <Notes title="반영할 수 없는 문제" items={state.errors!} tone="error" />}
        {!!state.checks?.length && (
          <div className="text-sm text-[#166534]">
            <div className="font-semibold">확인한 것</div>
            <ul className="list-disc pl-5">{state.checks.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
        )}
        {state.warnings!.length > 0 && <Notes title="확인할 점" items={state.warnings!} />}

        <form action={confirmImport} className="space-y-3 border-t border-line pt-3">
          <input type="hidden" name="payload" value={state.payload} />
          <input type="hidden" name="subjectLabels" value={JSON.stringify(state.newSubjects)} />
          {!list && state.newSubjects!.length > 0 && (() => {
            const hints = state.newSubjects!.map((label) => subjectHint(label));
            const choose = hints.filter((h) => h.needsChoice).length;
            return (
              <details className="text-sm" open>
                <summary className="cursor-pointer">
                  <b>새 과목 {state.newSubjects!.length}개</b> — 엑셀에 잘려 적힌 이름은 정식 이름으로 바꿉니다. 확실한 것은 미리 채웠고, 칸을 누르면 후보가 나옵니다(비우면 엑셀 표기 그대로). 엑셀 표기는 짧은 이름으로 남아 다음 가져오기부터는 묻지 않습니다.
                  {choose > 0 && <span className="ml-1 font-semibold text-[#92400e]">노란 칸 {choose}개는 후보가 여럿이라 골라 주세요.</span>}
                </summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {state.newSubjects!.map((label, i) => {
                    const h = hints[i];
                    return (
                      <label key={label} className={`flex items-center gap-2 ${h.needsChoice ? "rounded bg-[#fdf3d8] p-1" : ""}`}>
                        <span className="w-24 shrink-0 truncate font-semibold" title={label}>{label || "(세트)"}</span>
                        <input
                          name={`subjectName${i}`}
                          list={h.candidates.length ? `sn-${i}` : undefined}
                          defaultValue={h.preset ?? ""}
                          className="input min-h-8 w-full py-1"
                          placeholder={h.needsChoice ? "후보에서 고르기" : label || "세트수업"}
                          title={h.candidates.length ? `후보: ${h.candidates.join(" / ")}` : undefined}
                          maxLength={50}
                        />
                        {h.candidates.length > 0 && (
                          <datalist id={`sn-${i}`}>
                            {h.candidates.map((c) => (
                              <option key={c} value={c} />
                            ))}
                          </datalist>
                        )}
                      </label>
                    );
                  })}
                </div>
              </details>
            );
          })()}
          <fieldset className="space-y-1.5 text-sm">
            <legend className="font-semibold">언제부터 바꿀까요?</legend>
            <label className="flex flex-wrap items-center gap-2">
              <input type="radio" name="mode" value="from" defaultChecked={!defaultAll} />
              <input type="date" name="from" defaultValue={defaultFrom} min={today} className="input min-h-8 py-1" />
              <span>부터 바꾸기 — 그 전 시간표와 교체 기록은 그대로 남습니다(학기 중에 시간표가 바뀔 때).</span>
            </label>
            <p className="pl-6 text-xs text-muted">새 학기 시간표면 <b>새 학기 첫날</b>을 고르세요(새 학기가 시작되기 전에 해야 합니다). 지금 학기 끝 뒤 날짜면 학기 시작도 그 날로 바뀌니, 반영한 뒤 관리 › 학교 설정에서 학기 끝을 적고, 방학은 행사에 &lsquo;수업 하지 않음&rsquo;으로 넣으세요. 지난 학기 시간표와 기록은 그대로 남습니다.</p>
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" value="all" defaultChecked={defaultAll} />
              <span>처음부터 통째로 바꾸기 — 지난 주 시간표도 새 내용으로 보입니다(학기 시작 전 준비, 잘못 올린 것 고치기). 교체 기록이 있는 수업은 남깁니다.</span>
            </label>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton className="btn-signal" disabled={blocked} confirm={`기본 시간표를 엑셀 내용으로 바꿉니다.${lossText} 계속할까요?`}>
              기본 시간표에 반영
            </SubmitButton>
            {blocked ? <span className="text-sm text-red-800">위 문제를 엑셀에서 고친 뒤 다시 올려 주세요.</span> : lossText && <span className="text-sm text-muted">{lossText.trim()}</span>}
          </div>
          {!blocked && !!state.losses?.swaps.length && (
            <details className="text-sm">
              <summary className="cursor-pointer">없어질 교체 {state.losses.swaps.length}건 보기</summary>
              <ul className="list-disc pl-5">{state.losses.swaps.map((x, i) => <li key={i}>{x}</li>)}</ul>
            </details>
          )}
          <p className="text-xs text-muted">새 시간표와 겹치게 되는 교체도 반영할 때 함께 없어지고, 관련 선생님께 알림이 갑니다. 필요하면 새 시간표에서 다시 교체하세요.</p>
        </form>
      </div>
      <Grid state={state} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border border-line px-3 py-2">
      <div className="text-xs text-muted">{label}</div>
      <div className="mono text-xl font-bold">{value}</div>
    </div>
  );
}

function Notes({ title, items, tone }: { title: string; items: string[]; tone?: "error" }) {
  const shown = items.slice(0, 8);
  const rest = items.slice(8);
  return (
    <div className={`text-sm ${tone === "error" ? "text-red-800" : ""}`}>
      <div className="font-semibold">{title} {items.length}</div>
      <ul className="list-disc pl-5">{shown.map((x, i) => <li key={i}>{x}</li>)}</ul>
      {rest.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted">나머지 {rest.length}개 보기</summary>
          <ul className="list-disc pl-5">{rest.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

const setLetter = (g: string | null) => g?.match(/^\d학년 ([A-Z])세트$/)?.[1] ?? "";

/** 엑셀에서 읽은 내용을 반별·교사별로 보여 준다(반영 전 확인용). */
function Grid({ state }: { state: PreviewState }) {
  const options = useMemo(() => [...state.classes!.map((c) => `반:${c}`), ...state.teachers!.map((t) => `교사:${t.name}`)], [state.classes, state.teachers]);
  const [sel, setSel] = useState(options[0]);
  const i = sel.indexOf(":");
  const kind = sel.slice(0, i);
  const key = sel.slice(i + 1);
  const maxP = Math.max(...state.periodsPerDay!);
  const cellItems = (d: number, p: number) => {
    const items: { title: string; sub: string; muted?: boolean }[] = [];
    for (const l of state.lessons!) {
      if (l.weekday !== d || l.period !== p) continue;
      if (kind === "반" ? !l.classes.includes(key) : l.teacher !== key) continue;
      const title = `${setLetter(l.groupName)}${l.subject}` || "세트";
      items.push({ title, sub: kind === "반" ? l.teacher : (l.classes.length > 1 ? `${l.displayClass ?? ""} (${l.groupName})` : l.classes[0]) });
    }
    return items;
  };
  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="h2">읽은 내용 확인</div>
        <select className="input" value={sel} onChange={(e) => setSel(e.target.value)} aria-label="반 또는 교사">
          <optgroup label="반">{state.classes!.map((c) => <option key={c} value={`반:${c}`}>{c}</option>)}</optgroup>
          <optgroup label="교사">{state.teachers!.map((t) => <option key={t.name} value={`교사:${t.name}`}>{t.name}{t.homeroom ? ` (${t.homeroom} 담임)` : ""}</option>)}</optgroup>
        </select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] table-fixed border-collapse text-xs">
          <thead>
            <tr>
              <th className="w-10" />
              {DAYS.map((d) => <th key={d} className="border-b border-edge py-1">{d}</th>)}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: maxP }, (_, i) => i + 1).map((p) => (
              <tr key={p}>
                <td className="mono border-b border-line text-center font-bold">{p}</td>
                {[1, 2, 3, 4, 5].map((d) => (
                  <td key={d} className={`h-10 border-b border-l border-line px-1 py-0.5 align-top ${p > state.periodsPerDay![d - 1] ? "hatch" : ""}`}>
                    {cellItems(d, p).map((it, i) => (
                      <div key={i} className={it.muted ? "text-muted" : ""}><b>{it.title}</b> <span className="text-muted">{it.sub}</span></div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
