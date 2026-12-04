import { sqliteTable, integer, text, primaryKey, index, uniqueIndex, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import type { Op } from "@/lib/timetable/types";

/*
 * SQLite 로 옮기면서 정한 저장 방식
 *  - 날짜(date): 'YYYY-MM-DD' 글자 그대로(글자 순서 = 날짜 순서)
 *  - 시각(timestamp): 1970-01-01 UTC 부터의 밀리초 정수. 코드에서는 Date 로 다룬다
 *  - 참/거짓: 0/1 정수, 목록·묶음(jsonb): JSON 글자
 */
const id = (name: string) => integer(name).primaryKey({ autoIncrement: true });
const varchar = (name: string, o: { length: number }) => text(name, o);
const boolean = (name: string) => integer(name, { mode: "boolean" });
const date = (name: string) => text(name);
const json = (name: string) => text(name, { mode: "json" });
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
/** 지금 시각(밀리초). 앱은 값을 직접 넣고, 이 기본값은 SQL 로 직접 넣을 때만 쓰인다 */
const NOW_MS = sql`(cast(unixepoch('subsec') * 1000 as integer))`;

/* ───────────── 기초 데이터 ───────────── */

export const teachers = sqliteTable("teachers", {
  id: id("id"),
  name: varchar("name", { length: 50 }).notNull(),
  /** 담당 교과(표시용). 예: "수학" */
  department: varchar("department", { length: 50 }),
  active: boolean("active").notNull().default(true),
  /** 담임 반 */
  homeroomClassId: integer("homeroom_class_id").references((): AnySQLiteColumn => classes.id, { onDelete: "set null" }),
  /** 비고(겸임 등). 시간표 양식의 비고 칸 */
  note: text("note"),
  /** 시간표 양식에서의 순서(번호) */
  sortOrder: integer("sort_order"),
  /** 학교 밖 보기에 실명 대신 보이는 이름(예: 국어1). 비어 있으면 학교 밖 보기에 이름 없이 */
  publicName: varchar("public_name", { length: 20 }),
  /** 공개 이름을 앱이 정했는지(교과명·번호). 선생님이나 관리자가 직접 정하면 false */
  publicNameAuto: boolean("public_name_auto").notNull().default(true),
});

export const classes = sqliteTable(
  "classes",
  {
    id: id("id"),
    grade: integer("grade").notNull(),
    number: integer("number").notNull(),
  },
  (t) => [uniqueIndex("classes_grade_number").on(t.grade, t.number)],
);

export const subjects = sqliteTable("subjects", {
  id: id("id"),
  name: varchar("name", { length: 50 }).notNull(),
  shortName: varchar("short_name", { length: 10 }),
  /** 창체(자율·진로·동아리 등): 교체 추천에서 빼고 초록·노랑 칸으로 표시하지 않는다 */
  isCreative: boolean("is_creative").notNull().default(false),
});

export const rooms = sqliteTable("rooms", {
  id: id("id"),
  name: varchar("name", { length: 50 }).notNull(),
});

/** 교시별 시작/종료 시각 */
export const periods = sqliteTable("periods", {
  number: integer("number").primaryKey(),
  startTime: varchar("start_time", { length: 5 }).notNull(), // "09:00"
  endTime: varchar("end_time", { length: 5 }).notNull(),
});

/** 단일 행 학교 설정 */
export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey().default(1),
  schoolName: varchar("school_name", { length: 100 }).notNull().default("우리고등학교"),
  termStart: date("term_start"),
  termEnd: date("term_end"),
  /** 지난 학기들(학기 날짜를 새 학기로 바꿀 때 남겨 둔다): 이 기간은 '방학'으로 보지 않아 지난 학기 시간표를 계속 볼 수 있다 */
  pastTerms: json("past_terms").$type<{ start: string; end: string }[]>().notNull().default([]),
  /** 요일별 교시 수 [월,화,수,목,금] */
  periodsPerDay: json("periods_per_day").$type<number[]>().notNull().default([7, 7, 7, 7, 7]),
  maxDailyLessons: integer("max_daily_lessons").notNull().default(5),
  maxConsecutiveLessons: integer("max_consecutive_lessons").notNull().default(3),
  /** 학교급: high(고등학교, 기본 50분) / middle(중학교, 기본 45분) */
  schoolLevel: varchar("school_level", { length: 10 }).notNull().default("high"),
  /** 한 교시 수업 시간(분): 교시 시간 입력 때 끝 시각을 채우는 데만 쓴다. 단축수업 등으로 바꿀 수 있다 */
  lessonMinutes: integer("lesson_minutes").notNull().default(50),
  /** 학교 로고(이미지 data URL, 작게). 없으면 위쪽 메뉴에 학교 이름만 */
  logo: text("logo"),
  /** 그날 없는 교시(예: 금요일 7교시)로 교체 허용. 기본은 막고, 학교 사정이 있을 때 관리자가 켠다 */
  allowExtraSlots: boolean("allow_extra_slots").notNull().default(false),
  /** 복무 종류(출장·병가 등)를 다른 선생님 시간표에서도 보이기. 끄면 본인·관리자 말고는 '복무'로만 보인다 */
  showAbsenceType: boolean("show_absence_type").notNull().default(true),
  /** 결재용 표의 결재란 칸 이름 */
  approvalLine: json("approval_line").$type<string[]>().notNull().default(["담당", "교무부장", "교감", "교장"]),
  /** 신청을 승인하면 바로 시간표에 반영(끄면 승인 뒤 '반영하고 알리기'를 따로 누른다) */
  autoApply: boolean("auto_apply").notNull().default(true),
  /** 예전 '학생용 보기'(2026-12 없앰)의 주소 열쇠. 쓰지 않는다(열만 남김) */
  publicKey: varchar("public_key", { length: 40 }),
  /** 예전 '학생용 보기'의 선생님 이름 보이기. 쓰지 않는다(열만 남김) */
  boardShowTeachers: boolean("board_show_teachers").notNull().default(true),
  /** 마지막으로 자동·수동 백업에 성공한 시각(scripts/backup.ps1 이 적는다). 오래되면 관리 첫 화면에 알린다 */
  lastBackupAt: timestamp("last_backup_at"),
});

/* ───────────── 기본 시간표 ───────────── */

/**
 * 기본 시간표 한 칸.
 * 이동수업(선택과목)은 여러 학급이 하나의 수업에 묶이며(lesson_classes),
 * 같은 시간 같은 학급들에 대해 여러 수업이 동시에 존재할 수 있다(같은 groupName).
 */
export const lessons = sqliteTable(
  "lessons",
  {
    id: id("id"),
    weekday: integer("weekday").notNull(), // 1=월 … 5=금
    period: integer("period").notNull(),
    subjectId: integer("subject_id")
      .notNull()
      .references(() => subjects.id),
    teacherId: integer("teacher_id")
      .notNull()
      .references(() => teachers.id),
    roomId: integer("room_id").references(() => rooms.id),
    /** 이동수업 묶음 이름. 예: "2학년 선택A" */
    groupName: varchar("group_name", { length: 50 }),
    /** 시간표 양식에 표시할 반(세트수업은 여러 반 학생이 섞이므로 수업하는 교실의 반) */
    displayClassId: integer("display_class_id").references(() => classes.id, { onDelete: "set null" }),
    /**
     * 이 수업이 있는 기간(둘 다 그 날 포함). 비어 있으면 처음부터 / 계속.
     * 학기 중에 시간표가 바뀌면 옛 수업은 지우지 않고 validTo 로 끝내서, 지난 시간표와 교체 기록이 그대로 남는다.
     */
    validFrom: date("valid_from"),
    validTo: date("valid_to"),
  },
  (t) => [index("lessons_slot").on(t.weekday, t.period), index("lessons_teacher").on(t.teacherId)],
);

export const lessonClasses = sqliteTable(
  "lesson_classes",
  {
    lessonId: integer("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    classId: integer("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.lessonId, t.classId] })],
);

/* ───────────── 사용자 ───────────── */

export const users = sqliteTable("users", {
  id: id("id"),
  loginId: varchar("login_id", { length: 50 }).notNull().unique(),
  name: varchar("name", { length: 50 }).notNull(),
  passwordHash: text("password_hash").notNull(),
  role: varchar("role", { length: 10 }).$type<"admin" | "teacher">().notNull().default("teacher"),
  /** 행사 처리 권한(관리자는 항상 가능) */
  canManageEvents: boolean("can_manage_events").notNull().default(false),
  /** 관리자가 정해 준 비밀번호: 처음 로그인하면 본인이 바꿔야 한다 */
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  teacherId: integer("teacher_id").references(() => teachers.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(NOW_MS).$defaultFn(() => new Date()),
});

export const sessions = sqliteTable("sessions", {
  id: varchar("id", { length: 64 }).primaryKey(), // sha256(token)
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at").notNull(),
  /** 여럿이 함께 쓰는 PC에서 한 로그인(브라우저를 닫으면 끝, 위쪽에 '공용 PC' 표시) */
  shared: boolean("shared").notNull().default(false),
});

/* ───────────── 복무 ───────────── */

export const ABSENCE_TYPES = ["출장", "연가", "병가", "공가", "특별휴가", "조퇴", "외출", "연수", "기타"] as const;
export type AbsenceType = (typeof ABSENCE_TYPES)[number];

/** 선생님별 교체 불가 시간(매주 반복, 겸임 등). 막지는 않고 그 시간으로 바꾸면 경고한다 */
export const teacherBlocks = sqliteTable(
  "teacher_blocks",
  {
    id: id("id"),
    teacherId: integer("teacher_id")
      .notNull()
      .references(() => teachers.id, { onDelete: "cascade" }),
    /** 1=월 … 5=금 */
    weekday: integer("weekday").notNull(),
    period: integer("period").notNull(),
    /** 사유(예: 겸임) */
    label: varchar("label", { length: 30 }),
  },
  (t) => [uniqueIndex("teacher_blocks_slot").on(t.teacherId, t.weekday, t.period)],
);

/** 선생님별 교체 불가 시간(그 날 하루만). 매주 반복(teacher_blocks)과 같이 경고만 한다 */
export const teacherDayBlocks = sqliteTable(
  "teacher_day_blocks",
  {
    id: id("id"),
    teacherId: integer("teacher_id")
      .notNull()
      .references(() => teachers.id, { onDelete: "cascade" }),
    /** YYYY-MM-DD */
    date: text("date").notNull(),
    period: integer("period").notNull(),
    /** 사유(예: 연수) */
    label: varchar("label", { length: 30 }),
  },
  (t) => [uniqueIndex("teacher_day_blocks_slot").on(t.teacherId, t.date, t.period)],
);

/** 복무 한 건 = 하루 단위. 여러 날짜 복무는 같은 batchId로 여러 행을 만든다. */
export const absences = sqliteTable(
  "absences",
  {
    id: id("id"),
    batchId: varchar("batch_id", { length: 36 }).notNull(),
    teacherId: integer("teacher_id")
      .notNull()
      .references(() => teachers.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    periodFrom: integer("period_from").notNull(),
    periodTo: integer("period_to").notNull(),
    type: varchar("type", { length: 20 }).$type<AbsenceType>().notNull(),
    /** 사유: 관리자와 본인만 볼 수 있음 */
    reason: text("reason"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(NOW_MS).$defaultFn(() => new Date()),
  },
  (t) => [index("absences_date").on(t.date), index("absences_teacher").on(t.teacherId)],
);

/* ───────────── 수업 변경 ───────────── */

/** dayplan: 요일 바꾸기 등록·지우기(수업 단위 변경 없이 바뀐 기록에 한 줄만) */
export type ChangeKind = "swap" | "cycle" | "move" | "substitute" | "self_study" | "cancel" | "edit" | "dayplan";

/** 함께 확정된 변경들의 묶음(예: 맞교환 = 수업 2개 이상 이동) */
export const changeBundles = sqliteTable("change_bundles", {
  id: id("id"),
  kind: varchar("kind", { length: 20 }).$type<ChangeKind>().notNull(),
  summary: text("summary").notNull(),
  note: text("note"),
  /** confirmed: 반영됨 · cancelled: 취소됨 · replaced: 수업을 모두 나중 교체가 다시 바꿈(기록은 남김) */
  status: varchar("status", { length: 12 }).$type<"confirmed" | "cancelled" | "replaced">().notNull().default("confirmed"),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(NOW_MS).$defaultFn(() => new Date()),
  cancelledAt: timestamp("cancelled_at"),
  /** 관리자가 경고(겹침 등)를 무시하고 저장한 변경 */
  forced: boolean("forced").notNull().default(false),
  /** 저장할 때 무시한 경고 */
  warnings: json("warnings").$type<string[]>().notNull().default([]),
  /** 관리자가 바로 확정하면서 적은 복무(종류와 absences.batch_id). 취소하면 함께 지운다 */
  absenceType: varchar("absence_type", { length: 20 }).$type<AbsenceType>(),
  absenceBatchId: varchar("absence_batch_id", { length: 36 }),
  /** 관리자가 '관련 선생님께 알리기'를 끄고 저장했으면 false(바뀐 기록에 '알리지 않음') */
  notified: boolean("notified").notNull().default(true),
});

/**
 * 수업 1회(기본 수업 lessonId 의 date 날짜 진행분)에 대한 덮어쓰기.
 * - targetDate/targetPeriod 가 있으면 그 시간으로 이동
 * - teacherId 가 있으면 담당 교사 변경(대강)
 * - status 가 self_study/cancel 이면 자습/결강
 * 확정 상태의 변경은 수업 1회당 하나만 존재한다(부분 유니크 인덱스).
 */
export const lessonOverrides = sqliteTable(
  "lesson_overrides",
  {
    id: id("id"),
    bundleId: integer("bundle_id")
      .notNull()
      .references(() => changeBundles.id, { onDelete: "cascade" }),
    lessonId: integer("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    targetDate: date("target_date"),
    targetPeriod: integer("target_period"),
    teacherId: integer("teacher_id").references(() => teachers.id),
    /** 관리자 수업 편집: 이 날만 과목·특별실 바꾸기 */
    subjectId: integer("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    roomId: integer("room_id").references(() => rooms.id, { onDelete: "set null" }),
    status: varchar("status", { length: 12 }).$type<"normal" | "self_study" | "cancel">().notNull().default("normal"),
    /** 관리자 '삭제': status 는 cancel 이고 시간표 칸에는 아무것도 적지 않는다 */
    removed: boolean("removed").notNull().default(false),
    active: boolean("active").notNull().default(true),
    /** 이 변경을 다시 바꾼 나중 교체(묶음). 나중 교체를 취소하면 이 변경이 다시 살아난다 */
    replacedBy: integer("replaced_by").references(() => changeBundles.id, { onDelete: "set null" }),
  },
  (t) => [
    index("overrides_date").on(t.date),
    index("overrides_target_date").on(t.targetDate),
    index("overrides_bundle").on(t.bundleId),
    index("overrides_replaced_by").on(t.replacedBy),
    uniqueIndex("overrides_active_occurrence").on(t.lessonId, t.date).where(sql`active`),
  ],
);

/* ───────────── 교체 신청 ───────────── */

/**
 * pending: 승인 대기 → approved: 승인됨(알림 전, 시간표 미반영) → applied: 알림 보냄(시간표 반영)
 * 그 밖에 rejected(반려), withdrawn(철회), expired(같은 수업이 먼저 변경됨), cancelled(승인 후 취소)
 */
export type RequestStatus = "pending" | "approved" | "applied" | "rejected" | "withdrawn" | "expired" | "cancelled";

/**
 * 교사가 낸 수업 교체 신청. 관리자가 승인한 뒤 "교체 사항 알림"을 보내면 change_bundles 로 확정된다.
 * 같은 수업 1회(lessonId@date)에 진행 중(대기·승인)인 신청은 하나만 둔다.
 */
export const changeRequests = sqliteTable(
  "change_requests",
  {
    id: id("id"),
    requestedBy: integer("requested_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teacherId: integer("teacher_id")
      .notNull()
      .references(() => teachers.id, { onDelete: "cascade" }),
    lessonId: integer("lesson_id")
      .notNull()
      .references(() => lessons.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    kind: varchar("kind", { length: 20 }).$type<ChangeKind>().notNull(),
    ops: json("ops").$type<Op[]>().notNull(),
    summary: text("summary").notNull(),
    merits: json("merits").$type<string[]>().notNull().default([]),
    warnings: json("warnings").$type<string[]>().notNull().default([]),
    /** 교체가 필요한 복무 종류(출장·연가 등). 교체 사항 알림 때 복무로 기록된다. */
    absenceType: varchar("absence_type", { length: 20 }).$type<AbsenceType>(),
    /** 교체 사항 알림 때 만든 복무(absences.batch_id). 교체를 취소하면 함께 지운다. */
    absenceBatchId: varchar("absence_batch_id", { length: 36 }),
    reason: text("reason"),
    status: varchar("status", { length: 12 }).$type<RequestStatus>().notNull().default("pending"),
    adminComment: text("admin_comment"),
    decidedBy: integer("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at"),
    bundleId: integer("bundle_id").references(() => changeBundles.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(NOW_MS).$defaultFn(() => new Date()),
  },
  (t) => [
    index("requests_status").on(t.status),
    index("requests_teacher").on(t.teacherId),
    uniqueIndex("requests_open_occurrence").on(t.lessonId, t.date).where(sql`status in ('pending', 'approved')`),
  ],
);

/* ───────────── 행사 ───────────── */

/* ───────────── 요일 바꾸기 ───────────── */

/**
 * 그날은 다른 요일 시간표로 운영(예: 12/1(화)은 월요일 시간표). 학교 전체에 적용된다.
 * 수업·교시 수가 그 요일을 따르고, 복무·행사는 날짜 그대로다.
 */
export const dayPlans = sqliteTable("day_plans", {
  date: date("date").primaryKey(),
  /** 1=월 … 5=금 */
  weekday: integer("weekday").notNull(),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().default(NOW_MS).$defaultFn(() => new Date()),
});

/**
 * 학교 행사(체육대회·시험·수련회 등). 기본 시간표·교체와 따로 두는 표시 층이라
 * 한 칸에 행사와 수업이 함께 적히고, 행사를 취소해도 수업은 그대로다.
 * 취소는 지우지 않고 cancelled_at 을 남긴다.
 */
export const events = sqliteTable(
  "events",
  {
    id: id("id"),
    name: varchar("name", { length: 30 }).notNull(),
    dateFrom: date("date_from").notNull(),
    dateTo: date("date_to").notNull(),
    /** 해당 교시. 빈 배열이면 종일 */
    periods: json("periods").$type<number[]>().notNull().default([]),
    /** 대상: 전체 / 학년 / 학급 */
    scope: varchar("scope", { length: 10 }).$type<"all" | "grade" | "class">().notNull().default("all"),
    grades: json("grades").$type<number[]>().notNull().default([]),
    classIds: json("class_ids").$type<number[]>().notNull().default([]),
    /** 그 시간 수업은 하지 않음(false: 수업과 함께 적기) */
    cancelsLessons: boolean("cancels_lessons").notNull().default(false),
    /** 교체 불가 시간: 이 행사 시간의 수업을 바꾸면 경고한다(막지는 않음) */
    locksSwaps: boolean("locks_swaps").notNull().default(false),
    /** 관리자가 '삭제'로 뺀 칸(그 날짜·교시에는 행사가 없는 것으로 본다) */
    skips: json("skips").$type<{ date: string; period: number }[]>().notNull().default([]),
    note: text("note"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").notNull().default(NOW_MS).$defaultFn(() => new Date()),
    updatedAt: timestamp("updated_at"),
    cancelledAt: timestamp("cancelled_at"),
    cancelledBy: integer("cancelled_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [index("events_range").on(t.dateFrom, t.dateTo)],
);

/* ───────────── 알림 ───────────── */

export const notifications = sqliteTable(
  "notifications",
  {
    id: id("id"),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    url: text("url"),
    readAt: timestamp("read_at"),
    createdAt: timestamp("created_at").notNull().default(NOW_MS).$defaultFn(() => new Date()),
  },
  (t) => [index("notifications_user").on(t.userId), index("notifications_created").on(t.createdAt)],
);

/**
 * PC 알림 프로그램(작업 표시줄 트레이) 연결 코드. 선생님마다 하나.
 * 코드 자체는 저장하지 않고 SHA-256 값만 둔다. 이 코드로는 자기 알림 읽기만 할 수 있다.
 * 관리자가 비밀번호를 재설정하거나 재직 해제하면 지운다(로그인과 함께 끊김). 다시 내려받으면 이전 코드는 끊긴다.
 */
export const notifyTokens = sqliteTable(
  "notify_tokens",
  {
    userId: integer("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    createdAt: timestamp("created_at").notNull().default(NOW_MS).$defaultFn(() => new Date()),
    /** 알림 프로그램이 마지막으로 확인한 때(몇 분 단위로만 적는다) */
    lastSeenAt: timestamp("last_seen_at"),
  },
  (t) => [uniqueIndex("notify_tokens_hash").on(t.tokenHash)],
);
