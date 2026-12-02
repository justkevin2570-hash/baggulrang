export interface Slot {
  date: string;
  period: number;
}

export interface BaseLesson {
  id: number;
  weekday: number;
  period: number;
  subjectId: number;
  teacherId: number;
  roomId: number | null;
  groupName: string | null;
  classIds: number[];
  /** 이 수업이 있는 기간(그 날 포함). 비어 있으면 처음부터 / 계속 */
  validFrom?: string | null;
  validTo?: string | null;
}

export type OverrideStatus = "normal" | "self_study" | "cancel";

export interface Override {
  id: number;
  bundleId: number;
  lessonId: number;
  /** 원래 수업 날짜 */
  date: string;
  targetDate: string | null;
  targetPeriod: number | null;
  teacherId: number | null;
  status: OverrideStatus;
  /** 관리자 수업 편집: 이 날만 과목·특별실 */
  subjectId?: number | null;
  roomId?: number | null;
  /** 관리자 '삭제': 결강처럼 수업이 없고, 시간표 칸에도 아무것도 적지 않는다 */
  removed?: boolean;
}

export interface Absence {
  id: number;
  teacherId: number;
  date: string;
  periodFrom: number;
  periodTo: number;
  type: string;
}

/** 실제로 진행되는 수업 1회 */
export interface Occurrence {
  /** `${lessonId}@${origDate}` */
  key: string;
  lessonId: number;
  origDate: string;
  origPeriod: number;
  origTeacherId: number;
  date: string;
  period: number;
  /** 자습(감독 없음)이면 null */
  teacherId: number | null;
  subjectId: number;
  roomId: number | null;
  groupName: string | null;
  classIds: number[];
  status: OverrideStatus;
  moved: boolean;
  substituted: boolean;
  overrideId?: number;
  bundleId?: number;
  /** 관리자가 이 날만 과목·특별실을 바꾼 수업 */
  edited?: boolean;
  /** '수업 하지 않음' 행사로 빠진 수업이면 그 행사 이름 */
  eventOff?: string;
  /** 관리자가 삭제한 수업(status 는 cancel, 칸에는 적지 않음) */
  removed?: boolean;
  /** 확정된 변경이 있던 수업에 작성 중 변경을 얹은 것(원래 자리로 옮기면 '원래대로 되돌림' 변경이 된다) */
  hadOverride?: boolean;
}

/** 변경 작업 1건: 수업 1회(lessonId@date)를 어떻게 바꿀지 */
export interface Op {
  lessonId: number;
  date: string;
  targetDate?: string | null;
  targetPeriod?: number | null;
  teacherId?: number | null;
  status?: OverrideStatus;
  /** 관리자 수업 편집 전용: 이 날만 과목·특별실 */
  subjectId?: number | null;
  roomId?: number | null;
  /** 관리자 '삭제'(status 는 cancel) */
  removed?: boolean;
}

export interface EngineSettings {
  /** 요일별 교시 수 [월,화,수,목,금] */
  periodsPerDay: number[];
  maxDailyLessons: number;
  maxConsecutiveLessons: number;
  /** 그날 없는 교시로 옮기기 허용(관리 설정, 기본 꺼짐) */
  allowExtraSlots?: boolean;
}

export interface Names {
  teacher: (id: number | null) => string;
  subject: (id: number) => string;
  classes: (ids: number[]) => string;
}

/**
 * 아무것도 바꾸지 않는 변경 = 원래 수업으로 되돌림.
 * 이미 바뀐 수업을 원래 자리·원래 선생님으로 돌릴 때 쓴다(확정하면 이전 변경만 끄고 새 변경은 남기지 않는다).
 */
export function isRevertOp(op: Op): boolean {
  return op.targetDate == null && op.targetPeriod == null && op.teacherId == null && (op.status ?? "normal") === "normal" && op.subjectId == null && op.roomId == null && !op.removed;
}

/** 옮길 자리가 원래 자리와 같으면 옮기기를 뺀다(원래 자리로 돌아온 수업) */
export function normalizeTarget(op: Op, lessonPeriod: number): Op {
  if (op.targetDate == null && op.targetPeriod == null) return op;
  if ((op.targetDate ?? op.date) !== op.date || (op.targetPeriod ?? lessonPeriod) !== lessonPeriod) return op;
  const rest = { ...op };
  delete rest.targetDate;
  delete rest.targetPeriod;
  return rest;
}

export function occKey(lessonId: number, date: string) {
  return `${lessonId}@${date}`;
}

export function slotKey(date: string, period: number) {
  return `${date}#${period}`;
}
