"use client";

import DayPlanMark from "@/components/DayPlanMark";
import { useActionState, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SubmitButton from "@/components/SubmitButton";
import { BlockTag, SET_COLORS } from "@/components/LessonChip";
import { setLetter } from "@/components/SetFrame";
import { addDays, formatDateShort, lessonWeekday, setDayPlans, weekStart } from "@/lib/timetable/dates";
import { absenceAt, maxPeriods, periodsOn } from "@/lib/timetable/effective";
import {
  BOARD_WEEK_CHOICES,
  WEEKS_PER_ROW,
  applyDraft,
  boardBase,
  adminEditLockReason,
  coverChange,
  hasConfirmedChange,
  freeTeachers,
  draftErrors,
  requestRevertErrors,
  draftKind,
  evaluateSlot,
  isPast,
  lockReason,
  moveLockReason,
  mergeDraft,
  needsMove,
  linkedMoves,
  simplifyDraft,
  swapPartners,
  type BoardContext,
  type Draft,
  type SlotVerdict,
} from "@/lib/timetable/board";
import { isFixedSet, setMembersOf, teacherClassLabel } from "@/lib/timetable/sets";
import type { Absence, BaseLesson, EngineSettings, Names, Occurrence, Op, Override } from "@/lib/timetable/types";
import { canEditEvent, eventsForCell, markEventOff, quoteEul, type EventInput, type SchoolEvent } from "@/lib/timetable/events";
import EventBand from "@/components/EventBand";
import DoneCard, { rememberDone } from "@/components/DoneCard";
import EventDialog, { newEventInput } from "@/components/EventDialog";
import { cancelEventAction } from "@/app/(app)/events/actions";
import { deleteSlotAction, setBlockAction, submitBoard, type SubmitState } from "./actions";
import { actionErrorMessage, safeStateAction } from "@/lib/actionError";

/** 저장이 오류로 끝나도 오류 화면으로 바뀌지 않게: 초안(draft)은 화면에 그대로 남고 다시 저장된다(10차 점검 AE5) */
const safeSubmit = safeStateAction(submitBoard);
import { loadWarnings } from "@/lib/timetable/requests";
import { blockAt, blockWarnings, type TeacherBlock } from "@/lib/timetable/blocks";
import TeacherPicker from "@/components/TeacherPicker";
import { groupTeachersByDept } from "@/lib/timetable/teacherGroups";
import { nextStage, routeArrows, routeStages, slotKey, type RouteArrow, type RouteStage, type RouteStep } from "@/lib/timetable/swapRoute";
import ConfirmSwap from "./ConfirmSwap";
import SwapArrows from "./SwapArrows";
import SubjectTeacherDialog from "./SubjectTeacherDialog";
import NotifyCheck from "@/components/NotifyCheck";
import ViewSwitch from "@/components/ViewSwitch";
import PcOnly from "@/components/PcOnly";
import { PHONE_MEDIA } from "@/lib/device";
import { PLACEHOLDER_SUBJECTS, editKind, gradeSubjects, subjectDepartments } from "@/lib/timetable/subjects";

export type BoardData = {
  role: "admin" | "teacher";
  /** 요일 바꾸기: { "2026-12-01": 1 } = 12/1은 월요일 시간표 */
  dayPlans: Record<string, number>;
  /** 행사 처리 권한(관리자 또는 권한 받은 교사) */
  canEvents: boolean;
  /** 로그인한 계정(users.id): 본인이 등록한 행사인지 가리는 데 씀 */
  myUserId: number;
  myTeacherId: number | null;
  weeks: { monday: string; no: number }[];
  chosen: string[];
  dates: string[];
  thisWeek: string;
  /** 재직 해제한 선생님도 수업이 남아 있으면 들어 있다(active=false): 이름 표시용 */
  teachers: { id: number; name: string; dept: string | null; homeroomClassId: number | null; active: boolean }[];
  classes: { id: number; grade: number; number: number }[];
  subjects: { id: number; name: string; short: string | null; creative?: boolean }[];
  rooms: { id: number; name: string }[];
  lessons: (BaseLesson & { displayClassId: number | null })[];
  overrides: Override[];
  pending: { id: number; ops: Op[]; teacherId: number; summary: string }[];
  absences: Absence[];
  /** 펼친 날짜에 걸린 행사(취소 제외) */
  events: SchoolEvent[];
  /** 선생님별 교체 불가 시간(매주) */
  teacherBlocks: TeacherBlock[];
  settings: EngineSettings;
  now: { date: string; period: number };
  absenceTypes: string[];
  initialTeacher: number;
  initialClass: number;
  done: string | null;
  /** 시간표에서 누르고 온 수업(lessonId@date): 처음부터 골라 둔다 */
  pick: string | null;
  /** pick 수업의 대강·자습 창을 바로 연다(대강이 필요한 수업 목록에서 온 경우) */
  pickCover?: boolean;
  /** 이번 달 교사별 대강 횟수(추천 점수용) */
  subCounts: [number, number][];
};

const STORE = "swap-draft-v1";
/** 펼친 주 밖으로 나간 작성 중 교체를 보관하는 곳 */
const PARKED = "swap-draft-parked-v1";
const DAYS = ["월", "화", "수", "목", "금"];
/** 이어 옮기기에서 번호가 붙은 칸 하나: ① 처음 고른 수업, ② 노랑 칸, ③ 다음 칸 … */
type RouteCell = { n: number; tone: string; cls: string; what: string; who: string; classIds: number[]; /** 누르면 남길 단계 수(-1: 고른 수업까지 풀기) */ back: number };

/** 교체 종류를 쉬운 말로 */
const KIND_WORD: Record<string, string> = { swap: "두 수업 맞바꾸기", cycle: "여러 선생님이 돌려 바꾸기", move: "빈 시간으로 옮기기", substitute: "대강", self_study: "자습" };
/** 선생님이 다른 선생님 수업에 대강·자습을 넣으려 할 때 */
const OTHERS_COVER = "다른 선생님 수업은 바꿀 수 없습니다. 그 선생님이나 관리자에게 문의하세요.";

const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;

function formatClasses(list: { grade: number; number: number }[]) {
  const byGrade = new Map<number, number[]>();
  for (const c of list) byGrade.set(c.grade, [...(byGrade.get(c.grade) ?? []), c.number]);
  return [...byGrade]
    .map(([g, ns]) => {
      ns.sort((a, b) => a - b);
      if (ns.length === 1) return `${g}-${ns[0]}`;
      return ns.every((n, i) => i === 0 || n === ns[i - 1] + 1) ? `${g}-${ns[0]}~${ns.at(-1)}` : ns.map((n) => `${g}-${n}`).join(",");
    })
    .join(", ");
}

/** "2학년 A세트" → "A세트", "1-1 코티칭" → "코티칭" */
const setLabel = (g: string) => g.match(/([A-Z])세트$/)?.[0] ?? g.replace(/^\d-\d+\s*/, "");

/** 화면을 떠났다 돌아와도 고르던 교체는 남아 있다는 안내 */
const RESTORED = "지난번에 고르던 교체를 이어서 보여 줍니다. 필요 없으면 '교체 취소'를 누르세요.";

export default function SwapBoard({ data }: { data: BoardData }) {
  // 요일 바꾸기: 시간표 계산(lessonWeekday)이 쓰는 목록을 먼저 채운다
  setDayPlans(data.dayPlans);
  const router = useRouter();
  const lessonById = useMemo(() => new Map(data.lessons.map((l) => [l.id, l])), [data.lessons]);
  const teacherById = useMemo(() => new Map(data.teachers.map((t) => [t.id, t])), [data.teachers]);
  /** 고르는 목록·대강 후보: 재직 중인 선생님만 */
  const activeTeachers = useMemo(() => data.teachers.filter((t) => t.active), [data.teachers]);
  const classById = useMemo(() => new Map(data.classes.map((c) => [c.id, c])), [data.classes]);
  const subjectById = useMemo(() => new Map(data.subjects.map((s) => [s.id, s])), [data.subjects]);
  const gradeOf = useMemo(() => (c: number) => classById.get(c)?.grade, [classById]);
  const names: Names = useMemo(
    () => ({
      teacher: (id) => (id == null ? "(없음)" : (teacherById.get(id)?.name ?? `#${id}`)),
      subject: (id) => subjectById.get(id)?.name ?? `#${id}`,
      classes: (ids) => formatClasses(ids.map((i) => classById.get(i)).filter((c): c is NonNullable<typeof c> => !!c)),
    }),
    [teacherById, subjectById, classById],
  );
  const ctx0: BoardContext = useMemo(
    () => ({ lessons: data.lessons, overrides: data.overrides, absences: data.absences, settings: data.settings, names, now: data.now, dates: data.dates, pending: data.pending, events: data.events, gradeOf, request: data.role !== "admin" }),
    [data, names, gradeOf],
  );
  // '수업 하지 않음' 행사 시간 수업은 eventOff 표시(고를 수 없고 칸에도 그리지 않음)
  const { occs: base, ctx } = useMemo(() => {
    const b = boardBase(ctx0);
    return { occs: markEventOff(b.occs, data.events, gradeOf), ctx: b.ctx };
  }, [ctx0, data.events, gradeOf]);
  const baseByKey = useMemo(() => new Map(base.map((o) => [o.key, o])), [base]);

  /* ── 상태 ── */
  const [draft, setDraft] = useState<Draft>({});
  const [history, setHistory] = useState<Draft[]>([]);
  const [teacherId, setTeacherId] = useState(data.initialTeacher);
  const [classId, setClassId] = useState(() => data.initialClass || teacherById.get(data.initialTeacher)?.homeroomClassId || data.classes[0]?.id || 0);
  const [sourceKey, setSourceKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(data.done);
  /** "주 고르기"의 시작 주 */
  const [startWeek, setStartWeek] = useState(data.chosen[0]);
  /** 휴대폰인지(PC 화면 요청으로 열어도 화면이 작고 손가락으로 누르면). 휴대폰에서는 교체를 하지 않는다 */
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(PHONE_MEDIA);
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  /**
   * 학급 시간표 펼침: 기본은 접힘. 선생님(로그인 계정)마다 마지막으로 둔 상태를 이 기기에 기억해
   * 다음에 들어와도 접힌 채·펼친 채 그대로 보인다.
   */
  const classKey = `tt.swap.showClass.${data.myUserId}`;
  const [showClass, setShowClass] = useState(false);
  useEffect(() => {
    try {
      setShowClass(localStorage.getItem(classKey) === "1");
    } catch {
      // 저장소를 못 쓰는 브라우저: 접힌 채로
    }
  }, [classKey]);
  const toggleClass = () =>
    setShowClass((v) => {
      try {
        localStorage.setItem(classKey, v ? "0" : "1");
      } catch {
        // 기억하지 못해도 지금 화면에서는 바뀐다
      }
      return !v;
    });
  const [state, formAction] = useActionState<SubmitState, FormData>(safeSubmit, {});
  const weekPickerRef = useRef<HTMLDetailsElement>(null);
  /** 신청·확정하는 곳(바꾸는 내용 아래 양식): 화면에 보이면 아래 붙는 줄을 감춘다 */
  const formRef = useRef<HTMLFormElement>(null);
  const [formInView, setFormInView] = useState(false);
  const [flashAbsence, setFlashAbsence] = useState(false);
  /** 바꾸는 내용에 막 넣은 뒤 다음 할 일을 묻는 창(ConfirmSwap 의 next). slots 는 창을 띄울 칸 */
  const [added, setAdded] = useState<{ slots: string[]; title: string } | null>(null);
  /** 복무를 고르지 않고(-) 신청·확정을 눌렀을 때 */
  const absenceRef = useRef<HTMLSelectElement>(null);
  const [absenceMissing, setAbsenceMissing] = useState(false);
  useEffect(() => {
    const el = formRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setFormInView(e.isIntersecting), { threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  /** 문제 보기: 바꾸는 내용으로 내려간다 */
  const goToProblems = () => document.getElementById("draft")?.scrollIntoView({ behavior: "smooth", block: "start" });
  /** 복무 설정하기: 맨 아래 복무 칸으로 내려가 잠깐 강조하고 바로 고를 수 있게 한다 */
  const goToAbsence = () => {
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    absenceRef.current?.focus({ preventScroll: true });
    setFlashAbsence(true);
    setTimeout(() => setFlashAbsence(false), 2400);
  };
  // 위에 붙는 안내 줄이 메뉴 줄 바로 아래에 오도록 메뉴 줄 높이를 잰다(창이 좁으면 두 줄)
  useEffect(() => {
    const head = document.querySelector<HTMLElement>("body header");
    if (!head) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--head-h", `${head.offsetHeight}px`));
    ro.observe(head);
    return () => ro.disconnect();
  }, []);
  // "주 고르기"를 연 뒤 바깥을 누르면 닫는다
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const box = weekPickerRef.current;
      if (box?.open && !box.contains(e.target as Node)) box.open = false;
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, []);
  /** 오른쪽 클릭 메뉴 */
  /** slot·evs 는 오른쪽 클릭으로 열었을 때만(행사 메뉴용) */
  /** borrowed: 선생님 시간표 빈칸에서 연 메뉴(그 시간 고른 학급의 수업을 과목/교사 수정) */
  const [menu, setMenu] = useState<{ x: number; y: number; occs: Occurrence[]; slot?: { d: string; p: number }; evs?: SchoolEvent[]; borrowed?: boolean; view?: "teacher" | "class" } | null>(null);
  /** 관리자: 교체 불가 지정 창(사유 적기) */
  const [blockDlg, setBlockDlg] = useState<{ teacherId: number; weekday: number; period: number; date: string | null; label: string; busy: boolean; error: string | null } | null>(null);
  /** 관리자 '이 칸 삭제' 확인 창: 지울 수업·행사(체크 해제하면 남긴다) */
  const [delDlg, setDelDlg] = useState<{ d: string; p: number; occs: Occurrence[]; evs: SchoolEvent[]; offOccs: string[]; offEvs: number[]; note: string; notify: boolean; busy: boolean; error: string | null } | null>(null);
  /** 행사 처리 창 */
  const [eventDlg, setEventDlg] = useState<{ input: EventInput; editId: number | null } | null>(null);
  /** 대강·자습 고르는 창 */
  const [coverKey, setCoverKey] = useState<string | null>(null);
  /** 관리자 확정: 관련 선생님께 알리기 */
  const [notifyConfirm, setNotifyConfirm] = useState(true);
  /**
   * 이어 옮기기: 처음 고른 수업(key)을 노랑 칸으로 보낸 뒤 겹친 수업을 옮겨 가는 단계들.
   * 다 풀려 확인 창에서 '예'를 누르기 전에는 바꾸는 내용(draft)을 건드리지 않는다. 고른 수업이나 바꾸는 내용이 달라지면 저절로 무효.
   */
  const [routeState, setRoute] = useState<{ key: string; draft: Draft; steps: RouteStep[] } | null>(null);
  const route = routeState && routeState.key === sourceKey && routeState.draft === draft && routeState.steps.length ? routeState : null;
  const isMine = (o: Occurrence) => data.myTeacherId != null && o.origTeacherId === data.myTeacherId;
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);
  // Esc: 열린 창·메뉴가 있으면 닫고, 없으면 고른 수업 선택을 취소한다
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (eventDlg) return; // 행사 처리 창은 스스로 닫는다
      if (menu) setMenu(null);
      else if (coverKey) setCoverKey(null);
      else if (added) setAdded(null);
      else if (route) stepBack();
      else if (sourceKey) setSourceKey(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, coverKey, added, sourceKey, eventDlg, routeState, draft]);

  // 작성 중 교체는 새로고침·주 바꾸기에도 남긴다.
  // 펼친 주 밖에 있으면 지우지 않고 따로 보관했다가, 그 주를 다시 펼치면 되살린다.
  useEffect(() => {
    if (data.done || data.pick) {
      sessionStorage.removeItem(STORE);
      return;
    }
    const inRange = (d: Draft) => Object.entries(d).every(([k, op]) => baseByKey.has(k) && data.dates.includes(op.targetDate ?? op.date));
    const read = (key: string) => {
      try {
        const v = JSON.parse(sessionStorage.getItem(key) ?? "null") as Draft | null;
        return v && Object.keys(v).length ? v : null;
      } catch {
        sessionStorage.removeItem(key);
        return null;
      }
    };
    const saved = read(STORE);
    if (saved) {
      if (inRange(saved)) {
        setNotice(RESTORED);
        return setDraft(saved);
      }
      sessionStorage.setItem(PARKED, JSON.stringify(saved));
      sessionStorage.removeItem(STORE);
    }
    const parked = read(PARKED);
    if (parked && inRange(parked)) {
      sessionStorage.removeItem(PARKED);
      setNotice(RESTORED);
      setDraft(parked);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (Object.keys(draft).length) sessionStorage.setItem(STORE, JSON.stringify(draft));
    else sessionStorage.removeItem(STORE);
  }, [draft, state]);
  useEffect(() => {
    const u = new URL(window.location.href);
    u.searchParams.set("t", String(teacherId));
    u.searchParams.set("c", String(classId));
    u.searchParams.delete("done");
    u.searchParams.delete("pick");
    u.searchParams.delete("cover");
    window.history.replaceState(null, "", u.toString());
  }, [teacherId, classId]);

  /* ── 계산 ── */
  const cur = useMemo(() => applyDraft(base, draft, data.lessons), [base, draft, data.lessons]);
  const curByKey = useMemo(() => new Map(cur.map((o) => [o.key, o])), [cur]);
  const bySlot = useMemo(() => {
    const m = new Map<string, Occurrence[]>();
    for (const o of cur) {
      // 결강과 '수업 하지 않음' 행사로 빠진 수업은 칸에 그리지 않는다(행사 띠만 남음)
      if (o.status === "cancel" || o.eventOff) continue;
      const k = `${o.date}#${o.period}`;
      m.set(k, [...(m.get(k) ?? []), o]);
    }
    return m;
  }, [cur]);
  // 관리자는 지난 수업도 고칠 수 있다(수업 편집으로 기록 정정)
  const errors = useMemo(
    () => (data.role === "admin" ? draftErrors({ ...ctx, now: undefined }, draft) : [...requestRevertErrors(base, draft), ...draftErrors(ctx, draft)]),
    [ctx, draft, data.role, base],
  );
  const toMove = useMemo(() => needsMove(cur, draft), [cur, draft]);
  const toMoveKeys = useMemo(() => new Set(toMove.map((o) => o.key)), [toMove]);
  /** 처음 고른 수업(코티칭이면 여럿) */
  const first = useMemo(() => {
    const o = sourceKey ? curByKey.get(sourceKey) : undefined;
    return o ? setMembersOf(cur, o) : null;
  }, [sourceKey, curByKey, cur]);
  const firstKeys = useMemo(() => new Set(first?.map((o) => o.key) ?? []), [first]);
  /** 이어 옮기기의 단계별 모습. 마지막 단계에 옮길 수업이 없으면 다 풀린 것 */
  const stages = useMemo<RouteStage[]>(() => routeStages(base, data.lessons, { draft, cur, source: first }, route?.steps ?? []), [base, data.lessons, draft, cur, first, route]);
  const done = !!route && !stages.at(-1)!.source;
  /** 지금 칸을 고르고 있는 단계(다 풀렸으면 마지막 칸을 다른 칸으로 바꿔 고를 수 있게 그 앞 단계) */
  const stage = stages[stages.length - (done ? 2 : 1)];
  const source = stage.source;
  const sourceKeys = useMemo(() => new Set(source?.map((o) => o.key) ?? []), [source]);
  /** 창체 과목(관리 화면의 '창체' 표시) */
  const creativeSubjects = useMemo(() => new Set(data.subjects.filter((x) => x.creative).map((x) => x.id)), [data.subjects]);
  const isCreative = (o: Occurrence) => creativeSubjects.has(o.subjectId);
  /** 창체 칸: 맞바뀔 수업이 창체이면 초록·노랑으로 칠하지 않는다(눌러서 바꿀 수는 있음) */
  const quietSlot = (d: string, p: number) => !!source && swapPartners(stage.cur, source, d, p).some(isCreative);
  const verdicts = useMemo(() => {
    const m = new Map<string, SlotVerdict>();
    if (!source) return m;
    // 그날 교시가 없는 시간(예: 금요일 7교시)도 예외 수업으로 옮길 수 있게 한 주 최대 교시까지
    for (const d of data.dates) for (let p = 1; p <= maxPeriods(data.settings); p++) m.set(`${d}#${p}`, evaluateSlot(base, stage.cur, ctx, stage.draft, source, d, p));
    return m;
  }, [source, stage, base, ctx, data.dates, data.settings]);

  const pendingKeySet = useMemo(() => new Set(data.pending.flatMap((r) => r.ops.map((op) => `${op.lessonId}@${op.date}`))), [data.pending]);
  const draftTeachers = useMemo(() => new Set(Object.keys(draft).flatMap((k) => [baseByKey.get(k)?.teacherId, curByKey.get(k)?.teacherId]).filter((x): x is number => x != null)), [draft, baseByKey, curByKey]);
  const departments = useMemo(() => new Map(data.teachers.map((t) => [t.id, t.dept?.trim() || null])), [data.teachers]);
  const coverOcc = coverKey ? curByKey.get(coverKey) : undefined;
  /** 과목/교사 수정 창: 그 시간에 들어갈 수 있는 선생님, 그 학년 과목 */
  const coverFree = useMemo(
    () => (coverOcc ? new Set(freeTeachers(cur, ctx, activeTeachers.map((t) => t.id), coverOcc.date, coverOcc.period)) : new Set<number>()),
    [coverOcc, cur, ctx, activeTeachers],
  );
  const subjectDept = useMemo(() => subjectDepartments(data.lessons, departments), [data.lessons, departments]);
  const coverSubjects = useMemo(() => {
    if (!coverOcc) return [];
    const ids = gradeSubjects(data.lessons, gradeOf, [...new Set(coverOcc.classIds.map((c) => gradeOf(c)).filter((g): g is number => g != null))]);
    const origSubject = lessonById.get(coverOcc.lessonId)?.subjectId;
    if (origSubject != null) ids.add(origSubject);
    return [...ids].map((id) => ({ id, name: subjectById.get(id)?.name ?? "" })).filter((x) => x.name && !PLACEHOLDER_SUBJECTS.has(x.name)).sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [coverOcc, data.lessons, gradeOf, lessonById, subjectById]);
  const ownIncluded = data.role === "admin" || Object.keys(draft).some((k) => baseByKey.get(k)?.teacherId === data.myTeacherId);

  /* ── 표시 ── */
  const subj = (o: Occurrence) => {
    // 자습은 하나의 과목처럼 '자습'으로
    if (o.status === "self_study") return "자습";
    const s = subjectById.get(o.subjectId);
    const name = s?.short || s?.name || "";
    // 과목 이름이 "코티칭"이면 같은 시간에 함께 하는 실제 과목 이름으로
    if (name === "코티칭") {
      const l = lessonById.get(o.lessonId);
      const partner = l?.groupName ? data.lessons.find((x) => x.id !== l.id && x.groupName === l.groupName && x.weekday === l.weekday && x.period === l.period && subjectById.get(x.subjectId)?.name !== "코티칭") : undefined;
      const ps = partner && subjectById.get(partner.subjectId);
      if (ps) return ps.short || ps.name;
    }
    return name;
  };
  const classOf = (o: Occurrence) => teacherClassLabel(o, lessonById.get(o.lessonId)?.displayClassId, names.classes);
  const mainClassOf = (o: Occurrence) => lessonById.get(o.lessonId)?.displayClassId ?? o.classIds[0];
  const occLabel = (o: Occurrence) => {
    const set = o.groupName ? setLabel(o.groupName) : "";
    return `${formatDateShort(o.date)} ${o.period}교시 ${classOf(o)} ${set && set !== subj(o) ? `${set} ` : ""}${subj(o)}(${names.teacher(o.teacherId)})`;
  };

  /* ── 동작 ── */
  function select(o: Occurrence, from: "teacher" | "class") {
    if (firstKeys.has(o.key)) {
      setSourceKey(null);
      return;
    }
    if (data.role !== "admin" && !isMine(o) && !draft[o.key] && !toMoveKeys.has(o.key)) {
      setNotice("본인 수업만 고를 수 있습니다. 내 수업을 누른 뒤 옮길 칸을 고르면, 함께 바뀌는 다른 선생님 수업은 자동으로 들어갑니다.");
      return;
    }
    const locked = lockReason(o, ctx, draft);
    if (locked) {
      setNotice(locked);
      return;
    }
    if (isFixedSet(o)) {
      // 세트수업은 시간을 옮기지 않는다: 바로 대강·자습 고르기
      setNotice("세트수업은 시간을 옮길 수 없어서 대강·자습만 할 수 있습니다.");
      setSourceKey(null);
      setCoverKey(o.key);
      return;
    }
    const why = moveLockReason(o, ctx, draft);
    if (why) {
      setNotice(why);
      return;
    }
    setNotice(null);
    setSourceKey(o.key);
    if (from === "teacher") setClassId(mainClassOf(o));
    else if (o.teacherId && !o.groupName) setTeacherId(o.teacherId);
  }

  // 시간표에서 수업을 누르고 왔으면 그 수업을 골라 둔다
  useEffect(() => {
    const o = data.pick ? base.find((x) => x.key === data.pick) : undefined;
    if (!o) return;
    if (o.teacherId) setTeacherId(o.teacherId);
    setClassId(mainClassOf(o));
    if (data.pickCover) openCover(o);
    else select(o, "teacher");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nextAt = (d: string, p: number) => nextStage(base, data.lessons, stage, { d, p }, draft);

  /** 옮길 칸을 눌렀을 때. 번호와 화살표로 단계를 쌓고, 더 옮길 수업이 없으면 "이대로 교체하시겠어요?" 창(ConfirmSwap)이 뜬다 */
  function place(d: string, p: number) {
    if (!source || !sourceKey) return;
    const next = nextAt(d, p);
    const steps = (route?.steps ?? []).slice(0, stages.length - (done ? 2 : 1));
    setNotice(null);
    setRoute({ key: sourceKey, draft, steps: [...steps, { d, p }] });
    if (next.source) setClassId(mainClassOf(next.source[0]));
  }

  /** 노랑 칸: 이어서 옮길 수업으로 넘어간다. 이어서 옮길 수업을 찾지 못하는 드문 칸은 이유를 알려 준다 */
  function placeChain(d: string, p: number, why: string) {
    if (nextAt(d, p).source) place(d, p);
    else setNotice(`그 칸으로는 옮길 수 없습니다: ${why}`);
  }

  /** 이어 옮기기를 n단계까지만 남긴다 */
  function backTo(n: number) {
    if (!route) return;
    if (n < 0) return setSourceKey(null);
    setRoute({ ...route, steps: route.steps.slice(0, n) });
    const s = stages[n].source;
    if (s) setClassId(mainClassOf(s[0]));
    setNotice(null);
  }
  const stepBack = () => backTo((route?.steps.length ?? 0) - 1);

  /** 확인 창의 '예': 다 풀린 이어 옮기기를 바꾸는 내용에 넣는다 */
  function commitRoute() {
    if (!route || !done) return;
    if (routeCells) setAdded({ slots: [...routeCells.keys()], title: "교체할 수업을 골랐습니다" });
    setHistory((h) => [...h, draft]);
    setDraft(stages.at(-1)!.draft);
    // 남겨 두면 되돌린 뒤 같은 수업을 누를 때 다 고른 상태로 되살아난다
    setRoute(null);
    setSourceKey(null);
    // 바뀐 칸과 화면 아래 "바꾸는 내용 N건" 줄로 알 수 있으니 따로 알리지 않는다(글상자가 생기면 시간표가 밀린다)
  }

  function clickCell(view: "teacher" | "class", d: string, p: number, occs: Occurrence[], e: React.MouseEvent) {
    const v = verdicts.get(slotKey(d, p));
    // 번호가 붙은 칸을 다시 누르면 그 앞 단계로 돌아간다
    const numbered = routeCells?.get(slotKey(d, p));
    if (numbered) return backTo(numbered.back);
    const onSource = !route && occs.some((o) => sourceKeys.has(o.key));
    if (source && v?.kind === "chain" && !onSource) return placeChain(d, p, v.reasons[0]);
    if (source && v && v.kind !== "blocked" && !onSource) return place(d, p);
    if (source && v?.kind === "blocked" && !onSource) return setNotice(`그 칸으로는 옮길 수 없습니다: ${v.reasons[0]}`);
    // 세트수업 여러 과목이 한 칸에 있으면 어느 과목인지 고르게 한다
    if (occs.length > 1 && occs.every(isFixedSet)) {
      e.stopPropagation();
      return setMenu({ x: e.clientX, y: e.clientY, occs });
    }
    if (occs.length) return select(occs[0], view);
  }

  const sourceOcc = source?.[0];
  function undo() {
    if (route) return stepBack();
    setDraft(history.at(-1) ?? {});
    setHistory((h) => h.slice(0, -1));
    setSourceKey(null);
  }
  /** 정리하기: 결과는 그대로 두고 바꾸는 내용을 가장 적게 줄인 것(줄일 것이 없으면 null) */
  const tidied = useMemo(() => {
    if (Object.keys(draft).length < 2) return null;
    const next = simplifyDraft(base, draft, data.lessons);
    return Object.keys(next).length < Object.keys(draft).length ? next : null;
  }, [base, draft, data.lessons]);
  function tidy() {
    if (!tidied) return;
    const next = tidied;
    const before = Object.keys(draft).length;
    const afterN = Object.keys(next).length;
    setHistory((h) => [...h, draft]);
    setDraft(next);
    setSourceKey(null);
    setNotice(
      afterN === 0
        ? "정리해 보니 바뀌는 것이 없어서 모두 지웠습니다(같은 수업끼리 바꾼 것이었습니다)."
        : `정리했습니다: 수업 ${before}개 → ${afterN}개. 결과 시간표는 그대로입니다. 마음에 안 들면 "하나 되돌리기"를 누르세요.`,
    );
  }

  function clearAll() {
    setDraft({});
    setHistory([]);
    setSourceKey(null);
    setNotice(null);
  }

  function openMenu(e: React.MouseEvent, all: Occurrence[], d: string, p: number, evs: SchoolEvent[], view: "teacher" | "class") {
    // 선생님 시간표의 빈칸: 그 시간 고른 학급의 수업을 과목/교사 수정할 수 있게(신청에는 내 수업이 하나 이상 있어야 한다)
    if (view === "teacher" && !all.length) {
      const classOccs = (bySlot.get(`${d}#${p}`) ?? []).filter((o) => o.classIds.includes(classId));
      if (classOccs.length) {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, occs: classOccs, slot: { d, p }, evs, borrowed: true, view });
        return;
      }
    }
    // 선생님: 메뉴에는 내 수업(과 바꾸는 내용에 든 수업)만. 다른 선생님 수업은 대강·자습을 넣을 수 없다
    const occs = isAdmin ? all : all.filter((o) => isMine(o) || !!draft[o.key]);
    if (all.length && !occs.length && !data.canEvents) {
      e.preventDefault();
      setNotice(OTHERS_COVER);
      return;
    }
    // 빈칸은 행사 권한이 있을 때만(행사 처리 메뉴). 관리자는 선생님 칸에서 교체 불가 지정도
    if (!occs.length && !data.canEvents && !(isAdmin && view === "teacher")) return;
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, occs, slot: { d, p }, evs, view });
  }

  const me = { id: data.myUserId, role: data.role, canManageEvents: data.canEvents };
  function openEvent(input: EventInput, editId: number | null = null) {
    setMenu(null);
    setEventDlg({ input, editId });
  }
  /** 관리자: 교체 불가 지정·풀기(매주 그 요일·교시, date 가 있으면 그 날만) */
  async function toggleBlock(tid: number, weekday: number, period: number, label: string | null, on: boolean, date: string | null = null) {
    setMenu(null);
    const res = await setBlockAction({ teacherId: tid, weekday, period, label, on, date }).catch((e: unknown) => ({ ok: false as const, error: actionErrorMessage(e) }));
    if (!res.ok) {
      if (blockDlg) setBlockDlg({ ...blockDlg, busy: false, error: res.error });
      else setNotice(res.error);
      return;
    }
    setBlockDlg(null);
    setNotice(res.message);
    router.refresh();
  }

  async function cancelEv(ev: SchoolEvent) {
    setMenu(null);
    if (!window.confirm(`행사 ${quoteEul(ev.name)} 취소할까요? 그 시간 수업은 원래대로 보입니다.`)) return;
    const res = await cancelEventAction(ev.id).catch((e: unknown) => ({ ok: false as const, error: actionErrorMessage(e) }));
    setNotice(res.ok ? res.message : res.error);
    if (res.ok) router.refresh();
  }

  /** 관리자 '이 칸 삭제': 그 날 그 교시의 수업과 행사를 지우는 확인 창 */
  function openDelete(occs: Occurrence[], d: string, p: number, evs: SchoolEvent[]) {
    evs = evs.filter((ev) => ev.id > 0); // 저장되지 않은 행사(id 음수)는 지울 수 없다
    setMenu(null);
    if (occs.some((o) => draft[o.key])) return setNotice("바꾸는 내용에 들어 있는 수업입니다. 먼저 오른쪽 클릭 → 교체 취소를 하거나 확정한 뒤 지우세요.");
    setDelDlg({ d, p, occs, evs, offOccs: [], offEvs: [], note: "", notify: true, busy: false, error: null });
  }
  async function runDelete() {
    if (!delDlg) return;
    const lessons = delDlg.occs.filter((o) => !delDlg.offOccs.includes(o.key)).map((o) => ({ lessonId: o.lessonId, date: o.origDate }));
    const eventIds = delDlg.evs.filter((ev) => !delDlg.offEvs.includes(ev.id)).map((ev) => ev.id);
    setDelDlg({ ...delDlg, busy: true, error: null });
    const res = await deleteSlotAction({ date: delDlg.d, period: delDlg.p, lessons, eventIds, note: delDlg.note.trim() || null, notify: delDlg.notify }).catch((e: unknown) => ({ ok: false as const, errors: [actionErrorMessage(e)] }));
    if (!res.ok) return setDelDlg({ ...delDlg, busy: false, error: res.errors.join(" ") });
    setDelDlg(null);
    setNotice(res.message);
    router.refresh();
  }

  /** 우클릭 "교체 취소": 이 수업(과 맞물려 옮긴 수업들)을 원래 자리로 */
  function cancelMove(o: Occurrence) {
    setMenu(null);
    const keys = linkedMoves(base, cur, draft, o.key);
    if (!keys.length) return;
    setHistory((h) => [...h, draft]);
    setDraft(mergeDraft(draft, keys.map((k) => ({ key: k, op: null }))));
    setSourceKey(null);
    setNotice(keys.length > 1 ? `함께 맞바꾼 수업 ${keys.length}개를 모두 원래 자리로 돌렸습니다.` : "원래대로 돌렸습니다.");
  }

  /** @param borrowed 선생님 시간표 빈칸에서 연 것(다른 선생님 수업도 과목/교사 수정 가능) */
  function openCover(o: Occurrence, borrowed = false) {
    setMenu(null);
    if (!isAdmin && !isMine(o) && !borrowed) return setNotice(OTHERS_COVER);
    const why = isAdmin ? adminEditLockReason(o, ctx, draft) : lockReason(o, ctx, draft);
    if (why) return setNotice(why);
    setNotice(null);
    setCoverKey(o.key);
  }

  /** 과목/교사 수정·수업 편집 반영. subjectId 는 대강일 때 가르칠 과목, roomId 는 관리자 수업 편집의 특별실(undefined 면 그대로) */
  function applyCover(o: Occurrence, mode: "substitute" | "self_study" | "restore", tid: number | null, subjectId?: number | null, roomId?: number | null) {
    const l = lessonById.get(o.lessonId);
    const origId = l?.subjectId ?? o.subjectId;
    setHistory((h) => [...h, draft]);
    const next = mergeDraft(draft, [coverChange(o, draft, mode, tid, subjectId != null ? { id: subjectId, origId } : undefined, roomId !== undefined ? { id: roomId, origId: l?.roomId ?? null } : undefined)]);
    setDraft(next);
    setCoverKey(null);
    setSourceKey(null);
    setNotice(null);
    if (mode !== "restore" && next[o.key]) setAdded({ slots: [slotKey(o.date, o.period)], title: "바꾸는 내용에 넣었습니다" });
  }

  /** 관리자: 확정된 변경(교체·대강·자습·특별실)을 모두 없애고 기본 시간표대로(바꾸는 내용에 넣어 확정) */
  function revertOcc(o: Occurrence) {
    setHistory((h) => [...h, draft]);
    setDraft(mergeDraft(draft, [{ key: o.key, op: { lessonId: o.lessonId, date: o.origDate } }]));
    setCoverKey(null);
    setSourceKey(null);
    setNotice(null);
    setAdded({ slots: [slotKey(o.date, o.period)], title: "되돌리는 것을 바꾸는 내용에 넣었습니다" });
  }

  /** 시작 주부터 이어지는 n주(학기 끝이면 있는 만큼) */
  const weeksFrom = (n: number) => {
    const i = Math.max(0, data.weeks.findIndex((w) => w.monday === startWeek));
    return data.weeks.slice(i, i + n).map((w) => w.monday);
  };
  function showWeeks(n: number) {
    if (weekPickerRef.current) weekPickerRef.current.open = false;
    // 바꾸는 내용에 든 수업의 주가 화면에서 빠지면 그 수업을 보여 주거나 확정할 수 없다
    const next = weeksFrom(n);
    const hidden = Object.values(draft).flatMap((op) => [op.date, op.targetDate ?? op.date]).find((d) => !next.includes(weekStart(d)));
    if (hidden) return setNotice(`바꾸는 내용에 ${formatDateShort(hidden)} 수업이 있어 그 주를 뺄 수 없습니다. 먼저 ${isAdmin ? "확정" : "신청"}하거나 "전체 취소"를 누르세요.`);
    const u = new URL(window.location.href);
    u.searchParams.set("w", next.join(","));
    u.searchParams.delete("done");
    router.push(u.pathname + u.search);
  }

  const draftOps = Object.entries(draft);
  const maxP = Math.max(...data.settings.periodsPerDay);
  const canSubmit = draftOps.length > 0 && errors.length === 0 && ownIncluded;
  const isAdmin = data.role === "admin";
  /** 막지는 않지만 알려 줄 것(하루 수업 수·연속 수업이 기준을 넘음). 신청하면 관리자도 본다 */
  const soft =
    draftOps.length && !errors.length
      ? [
          // 교체 불가 시간(겸임·시험 등)은 막지 않고 먼저 알린다
          ...blockWarnings(base, draftOps.map(([, op]) => op), lessonById, { blocks: data.teacherBlocks, events: data.events, gradeOf: (c) => classById.get(c)?.grade, teacherName: (id) => names.teacher(id) }),
          ...loadWarnings(base, draftOps.map(([, op]) => op), lessonById, data.settings, (id) => names.teacher(id)),
        ]
      : [];
  /** 선생님 목록: 교과별로 묶어 이름순(시간표 화면과 같은 순서) */
  // 교과 묶음은 정해진 순서(국어·수학·영어 … 교양)로
  const teacherGroups = groupTeachersByDept(activeTeachers);
  /** 관리자가 복무를 적을 수 있는 선생님: 바꾸는 수업의 원래 선생님들 */
  const absenceTeachers = [...new Set(draftOps.map(([k]) => baseByKey.get(k)?.teacherId).filter((x): x is number => x != null))];
  const gridBoxRef = useRef<HTMLDivElement>(null);
  const kind = draftOps.length ? draftKind(base, draft) : null;
  const kindWord = kind === "cycle" ? `선생님 ${new Set(draftOps.map(([k]) => baseByKey.get(k)?.teacherId)).size}분이 돌려 바꾸기` : kind ? KIND_WORD[kind] : "";
  /** 알림을 받을 선생님 수(바뀌기 전·후 담당) */
  const affected = draftTeachers.size;
  const slotText = (date: string, period: number) => `${formatDateShort(date)} ${period}교시`;
  const afterText = (o: Occurrence | undefined, op: Op) =>
    [
      op.targetDate || op.targetPeriod ? slotText(op.targetDate ?? op.date, op.targetPeriod ?? o?.period ?? 0) : "",
      op.status === "self_study" ? `자습${op.teacherId ? ` · ${names.teacher(op.teacherId)}` : ""}` : op.teacherId && op.teacherId !== o?.origTeacherId ? `${op.subjectId ? `${subjectById.get(op.subjectId)?.name ?? ""} · ` : ""}${names.teacher(op.teacherId)} 선생님이 대강` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  /** 선생님 시간표의 흔적: 원래 이 칸에 있던 이 선생님 수업이 옮겨 갔거나 대강·자습으로 넘어갔으면 */
  const traceOf = (d: string, p: number) => {
    const g = base.find((o) => o.origTeacherId === teacherId && o.origDate === d && o.origPeriod === p && o.status !== "cancel");
    if (!g) return undefined;
    const now = curByKey.get(g.key);
    if (!now) return undefined;
    const moved = now.date !== d || now.period !== p;
    const covered = now.teacherId !== teacherId || now.status === "self_study";
    if (!moved && !covered) return undefined;
    const di = data.dates.indexOf(now.date);
    const where = moved ? `→ ${di >= 0 ? DAYS[di % 5] : formatDateShort(now.date)} ${now.period}교시` : now.status === "self_study" ? "→ 자습" : `→ ${names.teacher(now.teacherId)} 대강`;
    return { title: `${classOf(g)} ${subj(g)}`, sub: where };
  };

  /** 고른 수업을 (d, p)로 보내면 맞바뀌는 상대: "↔ 정형준 통합과학" / 빈 시간 */
  const partnerOf = (d: string, p: number) => {
    if (!source) return undefined;
    const ps = swapPartners(stage.cur, source, d, p);
    if (!ps.length) return { cls: classOf(source[0]), what: "빈 시간", who: "", short: "↔ 빈 시간", long: `${slotText(d, p)}는 ${classOf(source[0])} 반이 빈 시간이라 그대로 옮깁니다.` };
    const one = ps[0];
    const who = ps.length > 1 && ps.every((x) => x.groupName && x.groupName === one.groupName) ? setLabel(one.groupName!) : names.teacher(one.teacherId);
    return {
      cls: classOf(one),
      what: subj(one),
      who,
      short: `↔ ${who}`,
      long: `${slotText(d, p)} ${classOf(one)} ${ps.map((x) => `${subj(x)}(${names.teacher(x.teacherId)} 선생님)`).join(", ")}과 맞바꿉니다.`,
    };
  };

  /* ── 이어 옮기기: 번호 칸과 화살표 ── */
  const cellOf = (o: Occurrence) => ({ cls: classOf(o), what: subj(o), who: names.teacher(o.teacherId), classIds: o.classIds });
  const routeCells = (() => {
    if (!route || !first) return null;
    const m = new Map<string, RouteCell>();
    const add = (k: string, c: Omit<RouteCell, "n">) => {
      if (!m.has(k)) m.set(k, { ...c, n: m.size + 1 });
    };
    add(slotKey(first[0].date, first[0].period), { ...cellOf(first[0]), tone: "tile-src", back: -1 });
    route.steps.forEach((s, i) => {
      const next = stages[i + 1];
      const k = slotKey(s.d, s.p);
      if (next?.source) add(k, { ...cellOf(next.source[0]), tone: "tile-chain tile-up", back: i });
      else {
        // 마지막 칸: 고른 수업과 맞바뀌는 수업(없으면 빈 시간)
        const pt = partnerOf(s.d, s.p);
        if (pt) add(k, { cls: pt.cls, what: pt.what, who: pt.who, classIds: source?.[0].classIds ?? [], tone: "tile-ok tile-up", back: i });
      }
    });
    return m;
  })();
  /** 다 풀렸을 때 확인 창에 적을, 자리가 바뀌는 수업들(번호 칸 순서대로) */
  const routeMoves = done
    ? stages
        .at(-1)!
        .cur.flatMap((o) => {
          const b = curByKey.get(o.key);
          if (!b || (b.date === o.date && b.period === o.period)) return [];
          return [{ key: o.key, n: routeCells?.get(slotKey(b.date, b.period))?.n ?? 0, what: `${names.teacher(o.teacherId)} ${classOf(o)} ${subj(o)}`, from: slotText(b.date, b.period), to: slotText(o.date, o.period) }];
        })
        .sort((a, b) => a.n - b.n)
    : [];
  /** 마우스를 올린 칸으로 보내면 생길 화살표까지. 다 풀렸으면 정해진 화살표만 */
  const arrowsFor = (hov: string | null): { list: RouteArrow[]; lit: string[] | null } => {
    if (!first) return { list: [], lit: null };
    const fixed = route ? routeArrows(cur, stages.at(-1)!) : [];
    const numbered = [...(routeCells?.keys() ?? [slotKey(first[0].date, first[0].period)])];
    if (done) return { list: fixed, lit: numbered };
    if (!hov || !source || routeCells?.has(hov)) return { list: fixed, lit: null };
    const v = verdicts.get(hov);
    if (!v || v.kind === "blocked") return { list: fixed, lit: null };
    const [d, p] = hov.split("#");
    return { list: routeArrows(cur, nextAt(d, Number(p))), lit: [...numbered, hov] };
  };

  /** 이어 고르는 중인데 갈 수 있는 칸이 하나도 없는지(안내 줄에 적는다) */
  const stuck = !!route && !done && ![...verdicts].some(([k, v]) => v.kind !== "blocked" && !routeCells?.has(k));
  const boardProps = {
    sourceClass: source ? classOf(source[0]) : undefined,
    shownWeeks: data.chosen,
    boxRef: gridBoxRef,
    data,
    maxP,
    classLabel: names.classes,
    quiet: quietSlot,
    verdicts,
    sourceKeys: firstKeys,
    toMoveKeys,
    draft,
    pendingKeySet,
    arrowsFor,
  };

  // 휴대폰에서는 교체를 하지 않는다(PC에서만)
  if (phone) return <PcOnly />;

  return (
    // 교체 화면만 모니터 폭을 넓게 쓴다(data-wide-page: 앱 본문 폭 제한을 넓힘). 칸 폭은 BoardGrid 가 화면에 맞춘다
    <div data-wide-page className="space-y-4">
      {isAdmin && data.done && <DoneCard text={data.done} />}


      {added ? (
        <ConfirmSwap
          slots={added.slots}
          moves={[]}
          next={{ title: added.title, go: errors.length ? "문제 보기" : "복무 설정하기" }}
          onYes={() => {
            setAdded(null);
            if (errors.length) goToProblems();
            else goToAbsence();
          }}
          onNo={() => setAdded(null)}
        />
      ) : done && routeCells ? (
        <ConfirmSwap slots={[...routeCells.keys()]} moves={routeMoves} onYes={commitRoute} onNo={stepBack} />
      ) : null}
      {menu && (
        <div className="fixed z-50 min-w-52 rounded-lg border border-edge bg-white py-1 text-sm shadow-lg" style={{
            left: Math.max(8, Math.min(menu.x, (typeof window === "undefined" ? 9999 : window.innerWidth) - 230)),
            // 화면 아래쪽에서 열면 위로 펼쳐 메뉴가 잘리지 않게
            ...(typeof window !== "undefined" && menu.y > window.innerHeight * 0.55 ? { bottom: Math.max(8, window.innerHeight - menu.y) } : { top: menu.y }),
            maxHeight: "calc(100vh - 16px)",
            overflowY: "auto",
          }} onClick={(e) => e.stopPropagation()}>
          {menu.occs.map((o) => (
            <div key={o.key} className="border-b border-line last:border-b-0">
              {(menu.occs.length > 1 || menu.borrowed) && (
                <div className="px-3 pt-1.5 text-xs text-muted">
                  {menu.borrowed ? `${classOf(o)} ` : ""}
                  {subj(o)} · {names.teacher(o.teacherId)}
                </div>
              )}
              {draft[o.key] && (
                <button type="button" className="block min-h-10 w-full px-3 text-left font-semibold hover:bg-slate-100" onClick={() => cancelMove(o)}>
                  {draft[o.key].targetDate || draft[o.key].targetPeriod ? "교체 취소 (원래 자리로)" : "대강·자습 취소"}
                </button>
              )}
              {(isAdmin || isMine(o) || menu.borrowed) && (
                <button type="button" className={`block min-h-10 w-full px-3 text-left hover:bg-slate-100 ${isAdmin ? "font-semibold" : ""}`} onClick={() => openCover(o, !!menu.borrowed)}>
                  {isAdmin ? (
                    <>
                      수업 편집
                    </>
                  ) : (
                    "과목/교사 수정"
                  )}
                </button>
              )}
            </div>
          ))}
          {/* 관리자: 선생님 시간표 칸을 교체 불가로(매주 그 요일·교시, 또는 그 날만) */}
          {isAdmin && menu.view === "teacher" && menu.slot && teacherId > 0 && (() => {
            const d = menu.slot.d;
            const wd = lessonWeekday(d);
            const p = menu.slot.p;
            const weekly = data.teacherBlocks.find((b) => !b.date && b.teacherId === teacherId && b.weekday === wd && b.period === p);
            const daily = data.teacherBlocks.find((b) => b.date === d && b.teacherId === teacherId && b.period === p);
            const when = `매주 ${"월화수목금"[wd - 1]} ${p}교시`;
            const day = `${formatDateShort(d)} ${p}교시`;
            // 사유는 그 선생님이 이미 쓰는 것을 먼저 채운다(예: 겸임)
            const open = (date: string | null) => {
              setMenu(null);
              setBlockDlg({ teacherId, weekday: wd, period: p, date, label: (date ? "" : data.teacherBlocks.find((b) => !b.date && b.teacherId === teacherId && b.label)?.label) ?? "", busy: false, error: null });
            };
            const item = "block min-h-10 w-full px-3 text-left hover:bg-slate-100";
            return (
              <div className={menu.occs.length ? "border-t border-line" : ""}>
                {daily ? (
                  <button type="button" className={item} onClick={() => toggleBlock(teacherId, wd, p, null, false, d)}>
                    교체 불가 풀기 <span className="text-xs text-muted">(이 날만 · {day}{daily.label ? ` · ${daily.label}` : ""})</span>
                  </button>
                ) : (
                  !weekly && (
                    <button type="button" className={item} onClick={() => open(d)}>
                      이 시간 교체 불가 <span className="text-xs text-muted">({day})</span>
                    </button>
                  )
                )}
                {weekly ? (
                  <button type="button" className={item} onClick={() => toggleBlock(teacherId, wd, p, null, false)}>
                    교체 불가 풀기 <span className="text-xs text-muted">({when}{weekly.label ? ` · ${weekly.label}` : ""})</span>
                  </button>
                ) : (
                  <button type="button" className={item} onClick={() => open(null)}>
                    매주 이 시간 교체 불가 <span className="text-xs text-muted">({"월화수목금"[wd - 1]} {p}교시)</span>
                  </button>
                )}
              </div>
            );
          })()}
          {/* 행사: 관리자·행사 권한 교사만. 빈칸에서도 열린다 */}
          {data.canEvents && menu.slot && (
            <div className={menu.occs.length ? "border-t border-line" : ""}>
              <button type="button" className="block min-h-10 w-full px-3 text-left hover:bg-slate-100" onClick={() => openEvent(newEventInput(menu.slot!.d, menu.slot!.p))}>
                행사 처리
              </button>
              {(menu.evs ?? [])
                .filter((ev) => canEditEvent(me, ev))
                .map((ev) => (
                  <div key={ev.id} className="border-t border-line">
                    <button
                      type="button"
                      className="block min-h-10 w-full px-3 text-left hover:bg-slate-100"
                      onClick={() => openEvent({ name: ev.name, dateFrom: ev.dateFrom, dateTo: ev.dateTo, periods: ev.periods, scope: ev.scope, grades: ev.grades, classIds: ev.classIds, cancelsLessons: ev.cancelsLessons, locksSwaps: ev.locksSwaps, note: ev.note, skips: ev.skips ?? [] }, ev.id)}
                    >
                      행사 &apos;{ev.name}&apos; 고치기
                    </button>
                    <button type="button" className="block min-h-10 w-full px-3 text-left text-[#b42318] hover:bg-signal-soft" onClick={() => cancelEv(ev)}>
                      행사 &apos;{ev.name}&apos; 취소
                    </button>
                  </div>
                ))}
            </div>
          )}
          {/* 관리자: 이 칸의 수업·행사 지우기(그 날 그 교시만) */}
          {isAdmin && menu.slot && (menu.occs.length > 0 || (menu.evs ?? []).length > 0) && (
            <div className="border-t border-line">
              <button type="button" className="block min-h-10 w-full px-3 text-left font-semibold text-[#b42318] hover:bg-signal-soft" onClick={() => openDelete(menu.occs, menu.slot!.d, menu.slot!.p, menu.evs ?? [])}>
                이 칸 삭제
              </button>
            </div>
          )}
        </div>
      )}
      {blockDlg && (
        <div className="fixed inset-0 z-50 !m-0 flex items-start justify-center bg-black/30 p-4 pt-20" onClick={() => !blockDlg.busy && setBlockDlg(null)}>
          <form
            role="dialog"
            aria-label="교체 불가 시간 지정"
            className="card w-full max-w-sm space-y-3"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              setBlockDlg({ ...blockDlg, busy: true, error: null });
              void toggleBlock(blockDlg.teacherId, blockDlg.weekday, blockDlg.period, blockDlg.label.trim() || null, true, blockDlg.date);
            }}
          >
            <div className="h2">{blockDlg.date ? "이 시간 교체 불가" : "매주 이 시간 교체 불가"}</div>
            <p className="text-sm">
              <b>{names.teacher(blockDlg.teacherId)}</b> 선생님 · {blockDlg.date ? `${formatDateShort(blockDlg.date)} ${blockDlg.period}교시 하루만` : `매주 ${"월화수목금"[blockDlg.weekday - 1]}요일 ${blockDlg.period}교시`}
            </p>
            <p className="text-xs text-muted">막지는 않습니다. 그 시간으로 수업을 옮기거나 대강·자습을 맡기면 경고가 나오고, 선생님 신청이면 관리자에게 &lsquo;주의&rsquo;로 보입니다. {blockDlg.date ? "다른 날에는 걸리지 않습니다." : "여러 시간을 한꺼번에 정하려면 관리 › 교체 불가 시간을 쓰세요."}</p>
            <div>
              <label className="label" htmlFor="blk-label">사유 (선택)</label>
              <input id="blk-label" autoFocus className="input w-full" maxLength={30} placeholder={blockDlg.date ? "연수" : "겸임"} value={blockDlg.label} onChange={(e) => setBlockDlg({ ...blockDlg, label: e.target.value })} />
            </div>
            {blockDlg.error && <p role="alert" className="text-sm font-semibold text-[#b42318]">{blockDlg.error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn" disabled={blockDlg.busy} onClick={() => setBlockDlg(null)}>
                닫기
              </button>
              <button type="submit" className="btn-primary" disabled={blockDlg.busy}>
                {blockDlg.busy ? "저장 중…" : "교체 불가로 정하기"}
              </button>
            </div>
          </form>
        </div>
      )}
      {delDlg && (
        <div className="fixed inset-0 z-50 !m-0 flex items-start justify-center bg-black/30 p-4 pt-20" onClick={() => !delDlg.busy && setDelDlg(null)}>
          <div role="dialog" aria-label="이 칸 삭제" className="card w-full max-w-md space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="h2">
              {formatDateShort(delDlg.d)} {delDlg.p}교시 삭제
            </div>
            <ul className="space-y-1.5 text-sm">
              {delDlg.occs.map((o) => (
                <li key={o.key}>
                  <label className="flex min-h-9 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!delDlg.offOccs.includes(o.key)}
                      onChange={(e) => setDelDlg({ ...delDlg, offOccs: e.target.checked ? delDlg.offOccs.filter((k) => k !== o.key) : [...delDlg.offOccs, o.key] })}
                    />
                    <span>
                      {classOf(o)} {subj(o)} <span className="text-muted">({names.teacher(o.teacherId)})</span>
                    </span>
                  </label>
                </li>
              ))}
              {delDlg.evs.map((ev) => (
                <li key={`ev${ev.id}`}>
                  <label className="flex min-h-9 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={!delDlg.offEvs.includes(ev.id)}
                      onChange={(e) => setDelDlg({ ...delDlg, offEvs: e.target.checked ? delDlg.offEvs.filter((k) => k !== ev.id) : [...delDlg.offEvs, ev.id] })}
                    />
                    <span>
                      행사 &apos;{ev.name}&apos; <span className="text-muted">(이 칸만 뺌)</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div>
              <label className="label" htmlFor="del-note">메모(선택)</label>
              <input id="del-note" className="input w-full" maxLength={200} value={delDlg.note} onChange={(e) => setDelDlg({ ...delDlg, note: e.target.value })} />
            </div>
            {delDlg.occs.some((o) => !delDlg.offOccs.includes(o.key)) && (
              <NotifyCheck
                checked={delDlg.notify}
                onChange={(v) => setDelDlg({ ...delDlg, notify: v })}
                names={[...new Set(delDlg.occs.filter((o) => !delDlg.offOccs.includes(o.key)).map((o) => names.teacher(o.teacherId)).filter(Boolean))]}
              />
            )}
            <p className="text-xs text-muted">그 날 그 교시에서만 사라지고 칸은 비워집니다. 수업은 기록 메뉴에서 [취소]로 되돌릴 수 있습니다.</p>
            {delDlg.error && <p role="alert" className="text-sm font-semibold text-[#b42318]">{delDlg.error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn" disabled={delDlg.busy} onClick={() => setDelDlg(null)}>
                취소
              </button>
              <button
                type="button"
                className="btn border-[#b42318] bg-[#b42318] font-semibold text-white hover:bg-[#912018]"
                disabled={delDlg.busy || (delDlg.occs.every((o) => delDlg.offOccs.includes(o.key)) && delDlg.evs.every((ev) => delDlg.offEvs.includes(ev.id)))}
                onClick={runDelete}
              >
                {delDlg.busy ? "지우는 중…" : "삭제"}
              </button>
            </div>
          </div>
        </div>
      )}
      {eventDlg && (
        <EventDialog
          classes={data.classes}
          maxPeriod={maxP}
          canLock={isAdmin}
          initial={eventDlg.input}
          editId={eventDlg.editId}
          onClose={() => setEventDlg(null)}
          onSaved={(msg) => {
            setEventDlg(null);
            setNotice(msg);
            router.refresh();
          }}
        />
      )}
      {coverOcc && (
        <SubjectTeacherDialog
          key={coverOcc.key}
          label={occLabel(coverOcc)}
          subjects={coverSubjects}
          currentSubjectId={coverOcc.subjectId}
          groups={teacherGroups}
          free={coverFree}
          blocked={new Map(data.teacherBlocks.filter((b) => blockAt([b], b.teacherId, coverOcc.date, coverOcc.period)).map((b) => [b.teacherId, b.label ?? ""]))}
          kindOf={(sid, tid) => editKind(sid, tid, subjectDept, departments, departments.get(coverOcc.origTeacherId))}
          isAdmin={isAdmin}
          canRestore={!!draft[coverOcc.key] && (draft[coverOcc.key].teacherId != null || draft[coverOcc.key].status === "self_study" || draft[coverOcc.key].subjectId != null)}
          onApply={(kind, sid, tid, rid) => applyCover(coverOcc, kind, tid, sid, rid)}
          onRestore={() => applyCover(coverOcc, "restore", null)}
          {...(isAdmin
            ? {
                canRevert: hasConfirmedChange(coverOcc),
                onRevert: () => revertOcc(coverOcc),
                currentTeacherId: coverOcc.teacherId,
                currentSelfStudy: coverOcc.status === "self_study",
                origTeacherId: lessonById.get(coverOcc.lessonId)?.teacherId ?? coverOcc.origTeacherId,
                origSubjectId: lessonById.get(coverOcc.lessonId)?.subjectId,
                rooms: data.rooms,
                currentRoomId: coverOcc.roomId,
                origRoomId: lessonById.get(coverOcc.lessonId)?.roomId ?? null,
              }
            : {})}
          onClose={() => setCoverKey(null)}
        />
      )}
      {/* 누구 시간표를 볼지 */}
      <div className="flex flex-wrap items-end gap-3">
        {/* 시간표가 한 화면에 다 들어오게 제목 · 보기/바꾸기 전환을 고르는 줄에 함께 둔다 */}
        <h1 className={isAdmin ? "sr-only" : "h1 mr-2 pb-1"}>{isAdmin ? "바꾸기" : "교체"}</h1>
        {isAdmin && <ViewSwitch current="swap" hint={false} teacherId={teacherId} />}
        <TeacherPicker groups={teacherGroups} value={teacherId} onChange={setTeacherId} marked={draftTeachers} meId={data.myTeacherId} />
        <label>
          <span className="label">학급</span>
          <select className="input min-h-11 text-[15px]" value={classId} onChange={(e) => setClassId(Number(e.target.value))}>
            {data.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.grade}-{c.number}
              </option>
            ))}
          </select>
        </label>
        {/* 칸을 이어 고르는 중이면 마지막 칸 하나, 아니면 마지막에 넣은 교체 하나를 되돌린다 */}
        <button type="button" className="btn min-h-11" onClick={undo} disabled={!route && !history.length} title="방금 한 것 하나를 되돌립니다. 칸을 고르는 중에는 Esc를 눌러도 됩니다">
          하나 되돌리기
        </button>
        <button type="button" className="btn min-h-11" onClick={clearAll} disabled={!route && !draftOps.length} title="바꾸는 내용을 모두 지우고 원래 시간표로 돌아갑니다">
          전체 취소
        </button>
        {data.myTeacherId != null && teacherId !== data.myTeacherId && (
          <button type="button" className="btn min-h-11" onClick={() => setTeacherId(data.myTeacherId!)}>
            내 시간표
          </button>
        )}
        <details ref={weekPickerRef} className="relative ml-auto">
          <summary className="btn min-h-11 cursor-pointer list-none">
            주 고르기 <span className="font-normal text-muted">{data.chosen.length}주</span>
          </summary>
          <div className="absolute right-0 z-30 mt-1 w-60 space-y-3 rounded-lg border border-edge bg-white p-3 text-sm shadow-lg">
            <label className="block">
              <span className="label">시작하는 주</span>
              <select className="input w-full" value={startWeek} onChange={(e) => setStartWeek(e.target.value)}>
                {data.weeks.map((w) => (
                  <option key={w.monday} value={w.monday}>
                    {w.no}주 {md(w.monday)}~{md(addDays(w.monday, 4))}
                    {w.monday === data.thisWeek ? " (이번 주)" : ""}
                  </option>
                ))}
              </select>
            </label>
            {BOARD_WEEK_CHOICES.map((n) => {
              const ws = weeksFrom(n);
              const on = ws.join() === data.chosen.join();
              return (
                <button key={n} type="button" aria-pressed={on} disabled={ws.length <= n - WEEKS_PER_ROW} onClick={() => showWeeks(n)} className={`btn w-full justify-between ${on ? "border-ink bg-ink text-white hover:bg-ink" : ""}`}>
                  {n}주 보기
                  <span className={`mono text-xs font-normal ${on ? "text-white" : "text-muted"}`}>~{md(addDays(ws.at(-1)!, 4))}{ws.length < n ? " 학기 끝" : ""}</span>
                </button>
              );
            })}
          </div>
        </details>
      </div>
      {/* 선생님·학급 고르는 줄 아래 한 줄: 수업을 고르기 전에는 할 일 안내, 고르면 칸 색 설명(같은 높이라 시간표가 밀리지 않는다) */}
      <div
        // 6·9주를 펼치고 아래로 내려가도 고른 수업과 칸 색 설명이 보이게 위에 붙여 둔다
        className={`flex min-h-[46px] flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted ${sourceOcc || route ? "sticky top-[var(--head-h,65px)] z-20 -mx-3 rounded-b-lg bg-sky px-3" : ""}`}
        aria-live="polite"
      >
        {route && routeCells ? (
          // 칸을 이어 고르는 중: 순서는 표의 번호와 화살표로 보이니 되돌리는 방법만 적는다
          <span className="tile-chain rounded-lg px-4 pt-1.5 pb-2.5 text-[15px] font-bold">
            {stuck && "갈 수 있는 칸이 없습니다. "}
            Esc키를 누르면 한 단계 전으로 돌아갑니다.
          </span>
        ) : !sourceOcc ? (
          <span className="inline-flex items-center gap-2 rounded-md border border-[#ffc2ad] bg-signal-soft px-3 py-0.5 text-[15px] text-ink">
            <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-signal" />
            <b>교체할 시간을 클릭하세요.</b>
            <span className="text-muted">({isAdmin ? "대강·자습은" : "대강·자습 신청은"} 오른쪽 클릭)</span>
          </span>
        ) : (
          <>
            {/* 여러 줄을 펼치면 고른 칸이 화면 밖일 수 있으니 무엇을 골랐는지 적는다 */}
            {data.chosen.length > WEEKS_PER_ROW && (
              <span>
                <b className="key bg-signal text-[#2b0e02]">고른 수업</b> {slotText(sourceOcc.date, sourceOcc.period)} {classOf(sourceOcc)} {subj(sourceOcc)}
              </span>
            )}
            {toMoveKeys.has(sourceOcc.key) ? <b className="text-ink">이 수업이 다른 수업과 겹칩니다.</b> : null}
            <span>
              <b className="key tile-ok">초록 칸</b> 1:1 교체 가능
            </span>
            <span>
              <b className="key tile-chain">노랑 칸</b> 3~4번 이동으로 교체 가능
            </span>
            <span>
              <b className="key tile-mine text-ink">회색 칸</b> {teacherId === data.myTeacherId ? "내 수업" : `${names.teacher(teacherId)} 선생님 수업`}
            </span>
            <span>
              <b className="key bg-pink-200 text-ink">
                {/* 오른쪽 단추를 칠한 마우스 */}
                <svg aria-hidden width="10" height="14" viewBox="0 0 10 14" className="shrink-0">
                  <rect x="0.75" y="0.75" width="8.5" height="12.5" rx="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M5 1.5 A3.5 3.5 0 0 1 8.5 5 V6 H5 Z" fill="currentColor" />
                  <path d="M1 6 H9 M5 1 V6" stroke="currentColor" strokeWidth="1" />
                </svg>
                오른쪽 클릭
              </b>{" "}
              대강·자습
            </span>
            <span>Esc를 누르면 취소</span>
          </>
        )}
      </div>
      {/* 안내 글상자: 선생님·학급 고르는 줄 바로 아래 */}
      {notice && (
        <div role="status" className="box-warn px-4 py-3 text-[15px] whitespace-pre-line">
          {notice}
        </div>
      )}

      <div ref={gridBoxRef} className="min-w-0 space-y-4">
        <BoardGrid
          {...boardProps}
          title={`${names.teacher(teacherId)} 선생님 시간표`}
          cellOccs={(d, p) => (bySlot.get(`${d}#${p}`) ?? []).filter((o) => o.teacherId === teacherId)}
          render={(o) => ({ title: classOf(o), sub: subj(o), badge: o.groupName ? (o.classIds.length > 1 ? setLetter(o.groupName) : "코") : undefined, square: !!o.groupName && o.classIds.length === 1 })}
          // 복무는 그 선생님 수업이 있던 칸에만(공강 시간에는 적지 않음)
          absence={(d, p) => (base.some((o) => o.origTeacherId === teacherId && o.origDate === d && o.origPeriod === p) ? absenceAt(data.absences, teacherId, d, p)?.type : undefined)}
          blocked={(d, p) => {
            const b = blockAt(data.teacherBlocks, teacherId, d, p);
            return b ? (b.label ?? "") : undefined;
          }}
          onCell={(d, p, occs, e) => clickCell("teacher", d, p, occs, e)}
          partner={partnerOf}
          trace={traceOf}
          onMenu={(e, occs, d, p, evs) => openMenu(e, occs, d, p, evs, "teacher")}
          events={(d, p, occs) => eventsForCell(data.events, d, p, [...new Set(occs.flatMap((o) => o.classIds))], gradeOf)}
          owns={(o) => o.teacherId === teacherId}
          routeCells={routeCells}
        />
        {/* 학급 시간표: 기본은 접어 두고 누르면 펼친다(마지막 상태를 기억) */}
        <button
          type="button"
          aria-expanded={showClass}
          onClick={toggleClass}
          className="flex min-h-11 w-full items-center gap-2 rounded-md border border-dashed border-edge bg-white px-3 text-left text-sm hover:bg-paper print:hidden"
        >
          <span aria-hidden className="mono w-3">{showClass ? "▾" : "▸"}</span>
          <span className="font-semibold">
            {names.classes([classId])} 학급 시간표 {showClass ? "접기" : "보기"}
          </span>
        </button>
        {showClass && (
        <BoardGrid
          {...boardProps}
          title={`${names.classes([classId])} 학급 시간표`}
          cellOccs={(d, p) => (bySlot.get(`${d}#${p}`) ?? []).filter((o) => o.classIds.includes(classId))}
          render={(o, all) =>
            o.groupName && all.length > 1 && all.every((x) => x.groupName === o.groupName)
              ? o.classIds.length > 1
                ? { title: setLabel(o.groupName), sub: all.length > 2 ? `${all.length}과목` : all.map((x) => names.teacher(x.teacherId)).join("·"), badge: setLetter(o.groupName) }
                : { title: subj(o), sub: all.map((x) => names.teacher(x.teacherId)).join("·"), badge: "코", square: true }
              : { title: subj(o), sub: names.teacher(o.teacherId) }
          }
          onCell={(d, p, occs, e) => clickCell("class", d, p, occs, e)}
          onMenu={(e, occs, d, p, evs) => openMenu(e, occs, d, p, evs, "class")}
          events={(d, p) => eventsForCell(data.events, d, p, [classId], gradeOf)}
          owns={(o) => o.classIds.includes(classId)}
          routeCells={routeCells && new Map([...routeCells].filter(([, c]) => c.classIds.includes(classId)))}
          arrowsFor={(hov) => {
            const a = arrowsFor(hov);
            return { ...a, list: a.list.filter((x) => x.classIds.includes(classId)) };
          }}
        />
        )}

        {/* 바꾸는 내용 */}
        <section id="draft" aria-labelledby="draft-h" className="card scroll-mt-32 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="draft-h" className="h2">
              바꾸는 내용 {kindWord && <span className="ml-1 text-[15px] font-normal text-muted">· {kindWord}</span>}
            </h2>
            {/* 결과는 같은데 수업 수를 줄일 수 있을 때만 */}
            {tidied && (
              <button type="button" className="btn ml-4" onClick={tidy} title="같은 수업끼리 주고받은 것, 옮겼다 되돌린 것 등을 빼서 결과는 그대로 두고 바꾸는 내용을 줄입니다">
                정리하기
              </button>
            )}
          </div>
          {draftOps.length === 0 ? (
            <p className="text-sm text-muted">
              아직 없습니다. 위 시간표에서 바꿀 수업을 누르면 여기에 정리됩니다. 대강·자습은 수업 칸을 오른쪽 클릭하세요.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="table !w-auto [&_td]:pr-12 [&_th]:pr-12">
                <thead>
                  <tr>
                    <th>선생님</th>
                    <th>수업</th>
                    <th>지금</th>
                    <th>바뀐 뒤</th>
                  </tr>
                </thead>
                <tbody>
                  {draftOps.map(([k, op]) => {
                    const o = baseByKey.get(k);
                    return (
                      <tr key={k}>
                        <td className="font-semibold">{o ? names.teacher(o.teacherId) : ""}</td>
                        <td>{o ? `${classOf(o)} ${subj(o)}` : k}</td>
                        <td className="mono">{o ? slotText(o.date, o.period) : ""}</td>
                        <td className="font-bold">→ {afterText(o, op)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {errors.length > 0 && (
            <div role="alert" className="box-warn px-4 py-3 text-sm">
              <b>해결할 문제</b>
              <ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
              {toMove.length > 0 && (
                <p className="mt-2">
                  이 수업을 눌러 다른 시간으로 옮기면 해결됩니다:{" "}
                  {toMove.map((x) => (
                    <button
                      key={x.key}
                      type="button"
                      className="btn mr-2 min-h-9"
                      onClick={() => {
                        if (x.teacherId) setTeacherId(x.teacherId);
                        setClassId(mainClassOf(x));
                        setSourceKey(x.key);
                      }}
                    >
                      {occLabel(x)}
                    </button>
                  ))}
                </p>
              )}
            </div>
          )}
          {soft.length > 0 && (
            <div className="box-warn px-4 py-3 text-sm">
              <b>주의</b> <span className="text-muted">({isAdmin ? "확정 가능합니다." : "신청 가능합니다."})</span>
              <ul className="list-disc pl-5">
                {soft.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {draftOps.length > 0 && !ownIncluded && <p className="text-sm font-semibold text-[#b42318]">바꾸는 내용에 본인 수업이 하나 이상 들어 있어야 신청할 수 있습니다.</p>}

          <form
            ref={formRef}
            action={formAction}
            onSubmit={() => {
              sessionStorage.removeItem(STORE);
              // 확정되면 '교체 완료' 창에 보여 줄 수업(옮긴 것 먼저, 둘까지)
              const moved = draftOps.filter(([, op]) => op.targetDate || op.targetPeriod);
              if (isAdmin)
                rememberDone(
                  moved.length > 0,
                  (moved.length ? moved : draftOps).slice(0, 2).flatMap(([k]) => {
                    const o = baseByKey.get(k);
                    return o ? [{ title: classOf(o), sub: subj(o) }] : [];
                  }),
                );
            }}
            className="flex flex-wrap items-end gap-3 border-t border-line pt-3"
          >
            <input type="hidden" name="draft" value={JSON.stringify({ ops: draftOps.map(([, op]) => op), kind: kind ?? "move" })} />
            <input type="hidden" name="back" value={`/swap?w=${data.chosen.join(",")}&t=${teacherId}&c=${classId}`} />
            <div className={`rounded-sm transition-[background-color,box-shadow] duration-300 ${flashAbsence ? "bg-[#ffdf6b] shadow-[0_0_0_6px_#ffdf6b]" : ""}`}>
              <label className="label" htmlFor="absenceType">복무</label>
              {/* 처음은 '-'(아직 안 고름): 꼭 하나 고르게 한다. 복무와 상관없는 교체는 맨 아래 '없음'(none) */}
              <select
                ref={absenceRef}
                id="absenceType"
                name="absenceType"
                className={`input min-h-11 ${absenceMissing ? "outline-2 outline-offset-2 outline-[#b42318]" : ""}`}
                defaultValue=""
                aria-invalid={absenceMissing || undefined}
                aria-describedby={absenceMissing ? "absenceMissing" : undefined}
                onChange={() => setAbsenceMissing(false)}
              >
                <option value="">-</option>
                {data.absenceTypes.map((t) => <option key={t} value={t}>{t}</option>)}
                <option value="none">없음 · 수업만 바꾸기</option>
              </select>
            </div>
            {/* 관리자: 누구의 복무인지(병가 전화를 받고 바로 대강을 넣을 때). 그 선생님 수업이 빠진 시간에 복무로 적힌다 */}
            {isAdmin && absenceTeachers.length > 0 && (
              <div>
                <label className="label" htmlFor="absenceTeacher">복무인 선생님</label>
                <select id="absenceTeacher" name="absenceTeacher" className="input min-h-11" defaultValue={absenceTeachers[0]}>
                  {absenceTeachers.map((id) => <option key={id} value={id}>{names.teacher(id)}</option>)}
                </select>
              </div>
            )}
            {/* 짧게 적는 칸: 복무 칸의 1.5배쯤. 복무 사유는 관리 › 복무에서 적는다 */}
            <div className="w-60">
              <label className="label" htmlFor="reason">{isAdmin ? "메모 (선택 · 관리자만 봄)" : "사유 (선택)"}</label>
              <input id="reason" name="reason" className="input min-h-11 w-full" maxLength={200} />
            </div>
            {isAdmin && (
              <div className="w-full">
                <NotifyCheck checked={notifyConfirm} onChange={setNotifyConfirm} names={[...draftTeachers].map((id) => names.teacher(id))} name />
              </div>
            )}
            <SubmitButton
              className="btn-signal min-h-12 px-6"
              disabled={!canSubmit}
              onClick={(e) => {
                if (absenceRef.current?.value) return;
                e.preventDefault();
                setAbsenceMissing(true);
                absenceRef.current?.focus();
                absenceRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
              }}
              confirm={isAdmin ? (notifyConfirm ? `시간표가 바로 바뀌고 선생님 ${affected}명에게 알림이 갑니다. 확정할까요?` : "시간표가 바로 바뀝니다(선생님께 알리지 않음). 확정할까요?") : undefined}>
              {isAdmin ? "확정" : "교체 신청"}
            </SubmitButton>
            <p className="w-full text-sm text-muted">
              {isAdmin
                ? "확정하면 시간표에 바로 반영됩니다. 복무를 고르면 그 선생님 수업이 빠진 시간에 복무로 적히고 결재용 기록에도 들어갑니다. 잘못했으면 기록 메뉴에서 취소할 수 있습니다."
                : "신청하면 관리자 승인을 기다립니다. 승인되어 시간표에 반영되면 '신청 내역'과 시간표 위에 소식이 옵니다."}
            </p>
            {absenceMissing && (
              <p id="absenceMissing" role="alert" className="w-full text-sm font-semibold text-[#b42318]">
                복무를 고르세요. 복무와 상관없는 교체면 맨 아래 &apos;없음 · 수업만 바꾸기&apos;를 고르세요.
              </p>
            )}
            {state.error && <p role="alert" className="w-full text-sm font-semibold whitespace-pre-line text-[#b42318]">{state.error}</p>}
          </form>
        </section>
      </div>
      {/* 표를 보는 동안에도 고른 내용과 신청하는 곳이 보이게: 화면 아래에 붙는 줄 */}
      {draftOps.length > 0 && !formInView && (
        <div className="sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-edge bg-white px-4 py-2 sm:-mx-8 sm:px-8 print:hidden">
          <span className="text-sm">
            <b>바꾸는 내용 {draftOps.length}건</b>
            {kindWord && <span className="text-muted"> · {kindWord}</span>}
            {errors.length > 0 && <b className="text-[#b42318]"> · 해결할 문제 {errors.length}개</b>}
          </span>
          {errors.length > 0 && (
            <button type="button" className="btn-signal ml-auto min-h-10" onClick={goToProblems}>
              문제 보기 ↓
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 요일 칸 너비: 고른 주가 모두 한눈에 들어오게 나누되 MIN_DAY_W 보다 좁아지면 옆으로 민다. 1·2주는 원래 너비(94px)까지만 */
const MIN_DAY_W = 72;
/** 교시 번호 칸 너비 */
const PERIOD_W = 30;
function dayWidth(box: number, weeks: number, periodW: number): number {
  const max = weeks >= 3 ? 120 : 94;
  if (!box || !weeks) return 94;
  return Math.max(MIN_DAY_W, Math.min(max, Math.floor((box - 2 - weeks * (periodW + 2)) / (weeks * 5))));
}

/** 요소의 안쪽 너비(창 크기가 바뀌면 다시 잰다). 처음 그릴 때는 0 */
function useBoxWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

type TilePos = { x: number; y: number; slot: string };

/**
 * 바꾸는 내용이 달라져 자리가 바뀐 수업을 옛 자리에서 새 자리로 미끄러지게 한다(보이는 것만, 자료는 이미 바뀌어 있음).
 * scope(선생님·주·칸 너비)가 달라졌을 때는 다른 표이므로 움직이지 않는다. Windows 에서 애니메이션을 끈 PC 에서도 움직이지 않는다
 */
function useTileMoves(ref: React.RefObject<HTMLTableElement | null>, scope: string, draft: Draft) {
  const last = useRef<{ scope: string; draft: Draft; at: Map<string, TilePos> } | null>(null);
  useLayoutEffect(() => {
    const at = new Map<string, TilePos>();
    const prev = last.current;
    const move = prev && prev.scope === scope && prev.draft !== draft && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const el of ref.current?.querySelectorAll<HTMLElement>("[data-occ]") ?? []) {
      const td = el.closest("td")!;
      const now: TilePos = { x: td.offsetLeft, y: td.offsetTop, slot: el.dataset.slot! };
      at.set(el.dataset.occ!, now);
      const was = move ? prev.at.get(el.dataset.occ!) : undefined;
      if (!was || was.slot === now.slot) continue; // 줄 높이만 조금 달라진 칸은 움직이지 않는다
      const [x, y] = [was.x - now.x, was.y - now.y];
      el.animate(
        [
          { transform: `translate(${x}px, ${y}px) scale(1.05)`, zIndex: 6 },
          { transform: `translate(${x / 2}px, ${y / 2 - 28}px) scale(1.12)`, zIndex: 6, offset: 0.5 },
          { transform: "none", zIndex: 6 },
        ],
        { duration: 420, easing: "cubic-bezier(.45, 0, .25, 1)" },
      );
    }
    last.current = { scope, draft, at };
  });
}

function BoardGrid(props: {
  /** 보여 줄 주. 한 줄에 3주씩 놓고 나머지는 아래 줄로 */
  shownWeeks: string[];
  /** 이어 옮기기의 번호 칸 */
  routeCells: Map<string, RouteCell> | null;
  arrowsFor: (hov: string | null) => { list: RouteArrow[]; lit: string[] | null };
  /** 표가 들어갈 자리(칸 너비를 이 폭에 맞춘다) */
  boxRef: React.RefObject<HTMLDivElement | null>;
  title: string;
  data: BoardData;
  maxP: number;
  cellOccs: (d: string, p: number) => Occurrence[];
  /** badge: 세트 글자(동그라미) 또는 "코"(square, 코티칭) */
  render: (o: Occurrence, all: Occurrence[]) => { title: string; sub: string; badge?: string; square?: boolean };
  absence?: (d: string, p: number) => string | undefined;
  /** 교체 불가 시간이면 그 이유(겸임 등, 없으면 "") */
  blocked?: (d: string, p: number) => string | undefined;
  onCell: (d: string, p: number, occs: Occurrence[], e: React.MouseEvent) => void;
  /** 초록·노랑 칸에 적을 맞바꿀 상대(선생님 시간표에서만). 없으면 "바꾸기 가능"만 */
  /** 고른 수업의 반 */
  sourceClass?: string;
  partner?: (d: string, p: number) => { cls: string; what: string; who: string; short: string; long: string } | undefined;
  onMenu: (e: React.MouseEvent, occs: Occurrence[], d: string, p: number, evs: SchoolEvent[]) => void;
  /** 창체 칸: 초록·노랑으로 칠하지 않는다 */
  quiet?: (d: string, p: number) => boolean;
  /** 그 칸에 적을 행사(학급: 그 반 대상, 선생님: 전체 + 그 칸 수업 반 대상) */
  events: (d: string, p: number, occs: Occurrence[]) => SchoolEvent[];
  classLabel: (ids: number[]) => string;
  verdicts: Map<string, SlotVerdict>;
  sourceKeys: Set<string>;
  toMoveKeys: Set<string>;
  draft: Draft;
  pendingKeySet: Set<string>;
  /** 추천 목록에서 마우스를 올린 방법: 옮길 수업 번호와 옮겨 갈 자리 */
  /** 흔적: 원래 이 칸에 있다가 옮겨 갔거나 대강·자습으로 넘긴 수업(선생님 시간표) */
  trace?: (d: string, p: number) => { title: string; sub: string } | undefined;
  /** 이 시간표에 나오는 수업인지(옮겨 갈 자리 표시용) */
  owns: (o: Occurrence) => boolean;
}) {
  const { data, verdicts, sourceKeys, toMoveKeys, draft } = props;
  const weeks = props.shownWeeks;
  /** 한 줄에 놓는 주들. 모든 줄이 한 표 안에 있어야 다른 줄의 칸까지 화살표를 그릴 수 있다 */
  const rows = Array.from({ length: Math.ceil(weeks.length / WEEKS_PER_ROW) }, (_, i) => weeks.slice(i * WEEKS_PER_ROW, (i + 1) * WEEKS_PER_ROW));
  const cols = Math.min(weeks.length, WEEKS_PER_ROW);
  const weekNo = new Map(data.weeks.map((w) => [w.monday, w.no]));
  // 모든 요일 칸을 같은 너비로(내용 길이에 따라 넓어지지 않게). 너비는 화면 폭에 맞춰 3주가 한눈에 들어오게
  // 판 좌우 여백(px-1.5)만큼 뺀 너비를 나눈다
  const DAY_W = dayWidth(Math.max(0, useBoxWidth(props.boxRef) - 12), cols, PERIOD_W);
  const tableRef = useRef<HTMLTableElement>(null);
  useTileMoves(tableRef, `${props.title}|${weeks.join()}|${DAY_W}`, draft);
  const periods = Array.from({ length: props.maxP }, (_, i) => i + 1);
  return (
    <div className="board w-fit max-w-full rounded-xl px-1.5 pb-2.5">
      <div className="jua px-3 pt-2.5 pb-0.5 text-[19px]">{props.title}</div>
      <div className="overflow-x-auto">
        <SwapArrows arrowsFor={props.arrowsFor}>
        <table ref={tableRef} className={`table-fixed border-collapse leading-tight text-[13px]`} style={{ width: cols * (PERIOD_W + 5 * DAY_W) }}>
          <colgroup>
            {rows[0]?.map((w) => [<col key={`p${w}`} style={{ width: PERIOD_W }} />, ...[0, 1, 2, 3, 4].map((i) => <col key={`${w}-${i}`} style={{ width: DAY_W }} />)])}
          </colgroup>
          {rows.map((row, ri) => {
            const dates = data.dates.filter((d) => row.includes(weekStart(d)));
            return (
          <tbody key={row[0]}>
            <tr>
              {row.map((w) => (
                <th key={w} scope="colgroup" colSpan={6} className={`jua px-2 pb-1 text-center text-lg font-normal ${ri ? "pt-5" : "pt-1"}`}>
                  {weekNo.get(w)}주 <span className="mono ml-1 text-[14px] font-normal text-muted">{md(w)}~{md(addDays(w, 4))}</span>
                </th>
              ))}
            </tr>
            <tr>
              {dates.map((d, i) => [
                ...(i % 5 === 0
                  ? [
                      <th key={`p${d}`} scope="col" className={`bg-board text-xs font-normal text-[#3e566f] ${i === 0 ? "sticky left-0 z-10" : ""}`}>
                        교시
                      </th>,
                    ]
                  : []),
                <th key={d} scope="col" className={`px-1.5 py-1 text-center font-semibold ${d === data.now.date ? "rounded-md bg-ink text-white" : ""}`}>
                  {DAYS[i % 5]}<span className="mono ml-2 font-normal">{md(d)}</span>
                  <DayPlanMark date={d} className="block text-xs leading-tight font-semibold" />
                </th>,
              ])}
            </tr>
            {periods.map((p) => (
              <tr key={p}>
                {dates.map((d, i) => {
                  // 주마다 맨 앞에 교시 번호(첫 주 것은 가로로 밀어도 고정)
                  const periodCell =
                    i % 5 === 0 ? (
                      <th key={`p${d}`} scope="row" className={`mono bg-board text-center font-bold ${i === 0 ? "sticky left-0 z-10" : ""}`}>
                        {p}
                      </th>
                    ) : null;
                  const off = p > periodsOn(data.settings, d);
                  const occs = props.cellOccs(d, p);
                  const rc = props.routeCells?.get(slotKey(d, p));
                  const v = rc ? undefined : verdicts.get(slotKey(d, p));
                  // 창체 칸은 색·상대 표시 없이(누르면 그대로 옮겨진다)
                  const quiet = !!v && v.kind !== "blocked" && !!props.quiet?.(d, p);
                  const abs = off ? undefined : props.absence?.(d, p);
                  const isSource = !rc && occs.some((o) => sourceKeys.has(o.key));
                  // 이 선생님의 다른 수업이 있는 칸(선생님 시간표): 노랑 대신 옅은 회색, 칸에는 원래 수업을 그대로 적는다(눌러서 여러 번 바꾸기는 그대로)
                  const mine = !!props.partner && !props.routeCells && v?.kind === "chain" && !quiet && !isSource && occs.length > 0;
                  const changed = occs.some((o) => draft[o.key]);
                  const pending = occs.some((o) => props.pendingKeySet.has(o.key) || (o.overrideId != null && o.overrideId < 0));
                  const confirmed = occs.some((o) => o.overrideId != null && o.overrideId > 0);
                  const mustMove = occs.some((o) => toMoveKeys.has(o.key));
                  const past = isPast({ date: d, period: p }, data.now);
                  const tr = !occs.length ? props.trace?.(d, p) : undefined;
                  const evs = off ? [] : props.events(d, p, occs);
                  const block = off ? undefined : props.blocked?.(d, p);
                  const dim = v?.kind === "blocked" && !isSource;
                  const bg = rc
                    ? rc.tone
                    : isSource
                    ? "tile-src"
                    : v?.kind === "ok" && !quiet
                      ? "tile-ok tile-live tile-pop"
                      : mine
                        ? "tile-mine tile-live"
                        : v?.kind === "chain" && !quiet
                          ? `${props.routeCells ? "tile-chain-soft" : "tile-chain"} tile-live tile-pop`
                          : changed
                            ? "tile-changed"
                            : pending
                              ? "tile-pending"
                              : confirmed
                                ? "tile-moved"
                                : tr
                                  ? "tile-trace"
                                  : off && !occs.length
                                    ? "tile-well print:bg-faint"
                                    : block !== undefined
                                      ? "hatch-block"
                                      : !occs.length && !abs && !evs.length
                                        ? "tile-well"
                                        : dim
                                          ? "tile-dim"
                                          : past
                                            ? ""
                                            : "tile-live";
                  // 칸보다 긴 이름은 …로 줄이므로 마우스를 올리면 전체를 보여 준다
                  const full = occs.length ? (({ title: t, sub }) => `${t} ${sub}`)(props.render(occs[0], occs)) : tr ? `원래 ${tr.title} ${tr.sub}` : "";
                  const pt = v && v.kind !== "blocked" && !isSource && !quiet && !mine ? props.partner?.(d, p) : undefined;
                  const title = [rc ? "누르면 이 단계 앞으로 돌아갑니다" : "", pt?.long ?? "", mine ? "수업이 있는 칸: 누르면 이 수업을 이어서 옮깁니다" : v?.kind === "chain" && !quiet ? `여러 번 바꾸기: 누르면 밀려난 수업이 갈 칸을 이어서 고릅니다(${v.reasons.join(" ")})` : "", full, v?.kind === "blocked" && !isSource ? `옮길 수 없음: ${v.reasons.join(" ")}` : "", block !== undefined ? `교체 불가 시간${block ? `(${block})` : ""}: 바꾸면 경고가 나옵니다` : "", pending ? "승인을 기다리는 수업" : "", confirmed ? "이미 바뀐 수업" : ""].filter(Boolean).join(" · ");
                  return [
                    periodCell,
                    <td
                      key={d}
                      title={title || undefined}
                      onClick={(e) => props.onCell(d, p, occs, e)}
                      onContextMenu={(e) => props.onMenu(e, occs, d, p, evs)}
                      className={`relative h-[62px] p-[3px] text-center align-middle ${dim ? "cursor-not-allowed" : "cursor-pointer"}`}
                    >
                      {rc && <RouteNo n={rc.n} className="absolute -top-0.5 -left-0.5 z-[9]" />}
                      <div
                        data-occ={occs[0]?.key}
                        data-slot={slotKey(d, p)}
                        // 마우스를 올리면 화살표가 나오는 칸
                        data-can={(v && v.kind !== "blocked" && !isSource && !quiet) || undefined}
                        // 고른 수업에서 가까운 칸부터 차례로 톡톡 나타나게
                        style={bg.includes("tile-pop") ? { animationDelay: `${((i % 5) + p) * 14}ms` } : undefined}
                        className={`tile flex min-h-[56px] flex-col justify-center px-1.5 pt-0.5 pb-1.5 ${bg} ${past ? "opacity-85" : ""} ${mustMove ? "outline-2 -outline-offset-2 outline-red-600" : ""} ${evs.length ? "pt-[17px]" : ""}`}
                      >
                      {/* 행사 띠: 칸 맨 위에 떠 있게(수업과 함께 적힘) */}
                      <EventBand events={evs} classLabel={props.classLabel} className="absolute inset-x-0 top-0" />
                      {rc ? (
                        <>
                          <div className="truncate font-semibold">{rc.cls}</div>
                          <div className="truncate">{rc.what}</div>
                          {rc.who && <div className="truncate text-xs font-bold">{rc.who}</div>}
                        </>
                      ) : pt ? (
                        // 수업을 고른 동안 옮길 수 있는 칸: 고른 반 기준(그 반이 그 시간에 듣는 수업 ↔ 맞바꿀 선생님)
                        <>
                          {/* 고른 수업과 같은 반이면 모든 칸이 같은 반이라 적지 않는다 */}
                          {pt.cls !== props.sourceClass && <div className="truncate font-semibold">{pt.cls}</div>}
                          <div className="truncate font-semibold">{pt.what}</div>
                        </>
                      ) : occs.length > 0 ? (
                        (() => {
                          const r = props.render(occs[0], occs);
                          const color = r.badge && !r.square ? SET_COLORS[r.badge] : undefined;
                          return (
                            <>
                              <div className={`${r.badge ? "px-3.5" : ""} ${occs.every((o) => o.eventOff) ? "opacity-70 line-through" : ""}`} title={occs.every((o) => o.eventOff) ? `'${occs[0].eventOff}' 행사로 수업 없음` : `${r.title} ${r.sub}`}>
                                <div className="relative">
                                  {/* 세트·코티칭 표시: 칸 왼쪽, 첫 줄(과목) 높이 */}
                                  {r.badge && (
                                  <span
                                    aria-label={r.square ? "코티칭" : `${r.badge}세트`}
                                    className={`absolute top-1/2 -left-[19px] flex h-[18px] w-[18px] -translate-y-1/2 items-center justify-center border-[1.5px] border-current text-[11px] leading-none font-bold ${r.square ? "rounded-[3px]" : "rounded-full"}`}
                                    style={color ? { background: color[0], borderColor: color[1], color: color[1] } : undefined}
                                  >
                                    {r.badge}
                                  </span>
                                )}
                                  <div className="truncate font-semibold">{r.title}</div>
                                </div>
                                <div className="truncate opacity-85">{r.sub}{occs.length > 1 && !occs.every((o) => o.groupName && o.groupName === occs[0].groupName) ? ` 외 ${occs.length - 1}` : ""}</div>
                              </div>
                            </>
                          );
                        })()
                      ) : null}
                      {/* 수업이 없는 교체 불가 칸: 가운데 사유(옮길 수 있다는 안내가 뜰 때는 그 안내를 먼저) */}
                      {bg === "hatch-block" && !occs.length && !abs && !isSource && !(v && v.kind !== "blocked" && !quiet) && <div className="-mx-1.5"><BlockTag label={block} /></div>}
                      {abs && !pt && !rc && <div className="truncate font-bold text-signal">{abs}</div>}
                      {v && v.kind !== "blocked" && !isSource && !quiet && !mine && (
                        <div className={`truncate text-xs font-bold ${v.kind === "ok" ? "text-green-900" : "text-yellow-900"}`}>
                          {pt ? (pt.what === "빈 시간" ? "" : pt.short) : v.kind === "ok" ? (v.mode === "swap" ? "바꾸기 가능" : "옮기기 가능") : ""}
                        </div>
                      )}
                      {isSource && (
                        <div className="text-xs leading-tight font-bold">
                          선택함
                        </div>
                      )}
                      {pt || rc || occs.some((o) => o.status === "self_study") ? (
                        null /* 자습은 과목 자리에 '자습'으로 나온다 */
                      ) : occs.some((o) => o.substituted || (draft[o.key]?.teacherId != null && draft[o.key]!.teacherId !== o.origTeacherId)) ? (
                        <div className="text-xs font-bold">대강</div>
                      ) : null}
                      {pending && !pt && !rc && <div className="text-xs font-bold text-amber-800">신청 중</div>}
                      </div>
                    </td>,
                  ];
                })}
              </tr>
            ))}
          </tbody>
            );
          })}
        </table>
        </SwapArrows>
      </div>
    </div>
  );
}

const RouteNo = ({ n, className = "" }: { n: number; className?: string }) => (
  <span aria-label={`${n}번`} className={`jua flex h-[21px] w-[21px] shrink-0 items-center justify-center rounded-full bg-ink text-[13px] leading-none text-white ${className}`}>
    {n}
  </span>
);
