"use client";

import { useActionState, useState } from "react";
import SubmitButton from "@/components/SubmitButton";
import { saveSettings, type SettingsState } from "./actions";
import PeriodTimes from "./PeriodTimes";

type Settings = {
  schoolName: string;
  termStart: string | null;
  termEnd: string | null;
  periodsPerDay: number[];
  maxDailyLessons: number;
  maxConsecutiveLessons: number;
  allowExtraSlots: boolean;
  showAbsenceType: boolean;
  autoApply: boolean;
  approvalLine: string[];
  schoolLevel: string;
  lessonMinutes: number;
};

/** 학교 설정: 저장하지 못하면 까닭을 보여 주고, 적던 값은 그대로 둔다 */
export default function SettingsForm({ s, maxP, periods, saved }: { s: Settings; maxP: number; periods: { number: number; startTime: string; endTime: string }[]; saved: boolean }) {
  const [state, action] = useActionState<SettingsState, FormData>(saveSettings, {});
  const v = state.values;
  const text = (k: string, initial: string | number | null) => (v ? (v[k] ?? "") : (initial ?? ""));
  const on = (k: string, initial: boolean) => (v ? v[k] === "1" : initial);
  // 교시 수를 늘리면 그 교시의 시간 칸도 바로 나오게 한다
  const [rows, setRows] = useState(maxP);
  return (
    <form action={action} className="card space-y-4">
      <div className="h2">학교 설정</div>
      {state.error && (
        <div role="alert" className="box-warn p-4 text-sm whitespace-pre-line">
          <b>저장하지 못했습니다.</b> {state.error}
        </div>
      )}
      {saved && !state.error && (
        <p role="status" className="text-sm font-semibold text-ink">
          저장되었습니다.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="schoolName">학교 이름</label>
          <input id="schoolName" name="schoolName" className="input w-full" maxLength={100} defaultValue={text("schoolName", s.schoolName)} />
        </div>
        <div>
          <label className="label" htmlFor="termStart">학기 시작</label>
          <input id="termStart" type="date" name="termStart" className="input w-full" defaultValue={text("termStart", s.termStart)} />
        </div>
        <div>
          <label className="label" htmlFor="termEnd">학기 끝</label>
          <input id="termEnd" type="date" name="termEnd" className="input w-full" defaultValue={text("termEnd", s.termEnd)} />
        </div>
      </div>
      <div>
        <label className="label">요일별 교시 수</label>
        <div
          className="grid max-w-sm grid-cols-5 gap-2"
          onChange={(e) => {
            const inputs = [...e.currentTarget.querySelectorAll<HTMLInputElement>("input")];
            setRows(Math.max(7, ...inputs.map((i) => Math.min(10, Math.max(0, Math.floor(Number(i.value)) || 0)))));
          }}
        >
          {["월", "화", "수", "목", "금"].map((d, i) => (
            <div key={d} className="text-center">
              <label htmlFor={`ppd${i + 1}`} className="text-xs">
                {d}
              </label>
              <input id={`ppd${i + 1}`} name={`ppd${i + 1}`} type="number" min={0} max={10} className="input w-full min-w-0" defaultValue={text(`ppd${i + 1}`, s.periodsPerDay[i])} />
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="maxDailyLessons">교사 하루 최대 수업(넘으면 신청 목록에 &apos;주의&apos;로 표시)</label>
          <input id="maxDailyLessons" name="maxDailyLessons" type="number" min={1} max={12} className="input w-24" defaultValue={text("maxDailyLessons", s.maxDailyLessons)} />
        </div>
        <div>
          <label className="label" htmlFor="maxConsecutiveLessons">최대 연속 수업(넘으면 &apos;주의&apos;로 표시)</label>
          <input id="maxConsecutiveLessons" name="maxConsecutiveLessons" type="number" min={1} max={12} className="input w-24" defaultValue={text("maxConsecutiveLessons", s.maxConsecutiveLessons)} />
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="autoApply" value="1" defaultChecked={on("autoApply", s.autoApply)} className="mt-1" />
        <span>
          <b>교체 신청을 승인하면 바로 시간표에 반영</b>
          <span className="block text-muted">끄면 승인한 뒤 신청 메뉴의 &apos;지금 반영하고 알리기&apos;를 따로 눌러야 시간표가 바뀝니다(여러 건을 모아 한 번에 알릴 때). 켜면 승인 한 번으로 반영하고 관련 선생님께 알립니다.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="allowExtraSlots" value="1" defaultChecked={on("allowExtraSlots", s.allowExtraSlots)} className="mt-1" />
        <span>
          <b>선생님도 없는 교시로 교체 허용</b>
          <span className="block text-muted">기본은 꺼 둡니다. 켜면 선생님도 금요일 7교시처럼 그 요일에 없는 교시로 수업을 옮길 수 있습니다. 관리자는 꺼져 있어도 언제나 옮길 수 있습니다.</span>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="showAbsenceType" value="1" defaultChecked={on("showAbsenceType", s.showAbsenceType)} className="mt-1" />
        <span>
          <b>복무 종류(출장·병가 등)를 다른 선생님에게도 보이기</b>
          <span className="block text-muted">끄면 본인과 관리자 말고는 시간표에 &apos;복무&apos;로만 보입니다. 사유는 언제나 관리자와 본인만 봅니다.</span>
        </span>
      </label>
      <div>
        <label className="label" htmlFor="approvalLine">결재란 칸 이름 (쉼표로 구분, 결재용 기록에 쓰임)</label>
        <input id="approvalLine" name="approvalLine" className="input w-full max-w-md" defaultValue={text("approvalLine", s.approvalLine.join(", "))} />
      </div>
      <PeriodTimes maxP={rows} level={s.schoolLevel} minutes={s.lessonMinutes} periods={periods} />
      <SubmitButton>저장</SubmitButton>
    </form>
  );
}
