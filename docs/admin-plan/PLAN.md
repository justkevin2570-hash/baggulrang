# 관리자 모드 · 행사 처리 계획

> master(8f37a0f) 기준으로 다시 맞춤: 메뉴 이름은 시간표 · 교체 · 신청함 · 관리, 마이그레이션은 0007, 행사 색은 청록(교체 화면의 '처음 고른 칸'이 이미 연한 남색이라 겹치지 않게).

시안 이미지: 같은 폴더의 `1-menu.png` ~ `6-permission.png`

## 0. 목표 요약

| 기능 | 일반 교사 | 행사 권한 교사 | 관리자 |
|---|---|---|---|
| 대강·자습, 교환 **신청** | O | O | (바로 확정) |
| 행사 처리(등록·수정·취소) | **메뉴 없음** | O | O |
| 수업 편집(이 날만 / 매주), 결강, 경고 무시 저장 | X | X | O |
| 행사 권한 주기 | X | X | O |

---

## 1. 권한: "행사 처리 권한"을 따로 둔다 (시안 6)

- DB: `users.can_manage_events boolean not null default false` (마이그레이션 `0007_events_permission.sql`)
- `SessionUser`에 `canManageEvents` 추가. 판단 함수 하나로 통일:
  `canEvents(u) = u.role === "admin" || u.canManageEvents`
- `requireEventManager()` 서버 가드 추가(행사 서버 액션·페이지 모두 여기서 검사, 화면에서 숨기는 것만으로 끝내지 않음)
- 관리 › 교사·계정 표에 **행사 처리 권한** 켜기/끄기 칸. 관리자 행은 "관리자는 항상 가능"으로 표시
- 상단 메뉴(시간표 · 교체 · 신청함 · 관리): 권한 있는 사람에게만 **행사** 메뉴를 신청함 뒤에 노출

## 2. 오른쪽 클릭 메뉴 정리 (시안 1)

`SwapBoard.tsx`의 메뉴를 권한별로 만든다. `BoardData`에 `canEvents`, `events` 추가.

- 일반 교사: `교체 취소(원래 자리로)`(작성 중일 때) / `대강·자습으로 처리`만. 지금의 "행사 처리(준비 중)" 줄은 **삭제**
- 행사 권한 교사: 위 + `행사 처리…`
- 관리자: 위 + `수업 편집…` / `결강` / `행사 처리…` / (행사가 걸린 칸이면) `행사 '○○' 취소`
- **빈칸** 오른쪽 클릭도 허용(지금은 수업 칸만): 행사 처리…(권한자), 수업 추가…(관리자)
- 행사 처리…를 누르면 그 칸의 날짜·교시가 행사 창에 미리 채워짐. 여러 칸을 끌어 고른 뒤 오른쪽 클릭하면 그 범위로 채움(2차)

## 3. 행사 처리 창 (시안 2)

| 칸 | 내용 |
|---|---|
| 행사명 | 필수, 30자 |
| 기간 | 시작일 ~ 종료일(날짜 선택), "하루만" 버튼. 주말·학기 밖 날짜는 건너뜀 |
| 교시 | 1~7 칩 다중 선택 + 종일 / 오전(1~4) / 오후(5~7) 빠른 버튼. 그날 교시 수보다 큰 교시는 자동 무시 |
| 대상 | 전체(기본) / 학년(복수) / 학급(복수) |
| 그 시간 수업은 | **수업과 함께 적기(기본)** — 수업 그대로, 칸에 행사명 같이 표시 / **수업 하지 않음** — 수업이 '행사'로 빠지고 교체 대상 아님 |
| 메모 | 선택 |

- 아래 **미리보기**: 날짜·교시·대상 학급 수, 걸리는 수업 수·교사 수, 그 시간에 있는 승인 대기 신청 수
- 같은 창을 **수정**에도 씀(행사 목록의 수정 버튼, 행사 칸 클릭)

## 4. "행사와 수업이 동시에 적히기" (시안 3)

- 행사는 **기본 시간표·교체와 별개 층**으로 저장 → 수업 데이터는 건드리지 않음. 그래서 한 칸에 행사 + 수업이 같이 보이고, 행사를 취소해도 수업은 그대로
- 칸 맨 위에 행사 띠
  - 연한 청록 띠(왼쪽 선) = 함께 적기 → 수업은 정상, 교체·대강도 가능
  - 진한 청록 띠 = 수업 하지 않음 → 수업명은 지운 줄 + "수업 없음"
- 한 칸에 행사 둘 이상이면 "체육대회 외 1", 마우스를 올리면 행사명·기간·교시·등록자·메모
- 표시 위치: 교체 화면, 시간표(선생님·학급·전체 선생님·전체 학급), 바뀐 기록 결재용 내려받기(행사 열 추가는 선택)
- 행사 색은 기존 색(주황=결원, 초록/노랑=교체 후보, 연한 남색=처음 고른 칸, 연분홍=옮긴 수업 흔적, 세트 파스텔 A~K)과 겹치지 않게 청록(#0f766e) 하나만 추가

## 5. 행사 목록 · 취소 (시안 4)

- 새 화면 `/events` (권한자만): 예정 / 지난 행사 / 취소됨 탭, 행사명·기간·교시·대상·수업 처리·걸린 수업 수·등록자
- **취소** = 지우지 않고 `cancelled_at` 기록(이력 남김). 확인 창: "행사 '체육대회'를 취소할까요? 수업 108개가 원래대로 표시됩니다."
- 오른쪽 클릭 `행사 '○○' 취소`로도 바로 취소 가능
- 행사 권한 교사는 **모든 행사**를 수정·취소할 수 있게 할지, **본인이 등록한 것만**일지 → 기본은 본인 것만, 관리자는 전부(아래 결정 사항 참고)
- 알림: "수업 하지 않음" 행사를 등록·수정·취소하면 걸린 수업 교사에게 앱 알림. "함께 적기"는 알림 없음(옵션)

## 6. 관리자 자유 수정 (시안 5)

지금은 관리자도 교체 화면에서 교사와 같은 제약(이미 바뀐 수업·지난 수업 잠금, 겹침이면 확정 불가)을 받는다. 관리자는 아래처럼 풀어 준다.

### 6-1. 수업 편집 창 (오른쪽 클릭 › 수업 편집…)
- **이 날만**: 과목·교사·학급·특별실·날짜/교시·상태(수업/자습/결강)를 바꿈 → 기존 `lesson_overrides`에 과목·학급·특별실 덮어쓰기 칸 추가
- **매주(기본 시간표)**: 기존 '기본 시간표 편집'과 같은 저장(앞으로 모든 주에 반영). 창 안에서 바로 처리
- **원래 수업으로 되돌리기**: 그 수업에 걸린 확정 변경을 그 수업만 취소
- 빈칸 › **수업 추가…**(이 날만 하는 1회 수업, 예: 보강) → 새 테이블 `extra_lessons`

### 6-2. 잠금 풀기
- 이미 확정된 교체에 든 수업: 관리자는 다시 옮길 수 있음. 저장 시 이전 override를 비활성(active=false) 처리하고 새 묶음에 연결, 변경 이력에 "○○ 교체를 고쳐 씀"으로 남김
- 지난 수업: 관리자는 수정 가능(기록 정정용), 확인 문구 한 번
- 승인 대기 신청에 든 수업: 관리자는 편집 가능, 저장하면 그 신청은 무효 + 신청자 알림(지금 `commitChange` 동작과 같음)

### 6-3. 검사 → "경고"로 낮추기
- 교사·학급·특별실 겹침, 복무 중 교사 배정, 고정 일정, 다른 교과 대강 등 지금의 **오류**를 관리자에게는 **경고**로 보여 주고 `경고 무시하고 저장` 버튼 제공
- 서버: `commitChange({ ..., force: true })` — `force`는 `role === "admin"`일 때만 받음. 저장한 묶음에 `forced=true`와 경고 목록을 기록해 변경 이력에서 보이게
- DB 유니크 제약(같은 수업 1회에 확정 변경 하나)은 유지 — 덮어쓰기는 이전 것을 끄고 새로 넣는 방식

## 7. 데이터 모델 (마이그레이션 0007 권한 · 0008 행사 · 이후 0009~)

```sql
alter table users add column can_manage_events boolean not null default false;

create table events (
  id serial primary key,
  name varchar(30) not null,
  date_from date not null,
  date_to date not null,
  periods jsonb not null,            -- [5,6,7]  (빈 배열 = 종일)
  scope varchar(10) not null,        -- 'all' | 'grade' | 'class'
  grades jsonb, class_ids jsonb,     -- scope 에 따라
  cancels_lessons boolean not null default false,  -- 수업 하지 않음
  note text,
  created_by int references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by int references users(id) on delete set null
);
create index events_range on events (date_from, date_to) where cancelled_at is null;

alter table lesson_overrides add column subject_id int references subjects(id),
                             add column room_id int references rooms(id),
                             add column class_ids jsonb;       -- 이 날만 학급 변경
alter table change_bundles add column forced boolean not null default false,
                           add column warnings jsonb not null default '[]';

create table extra_lessons (          -- 이 날만 하는 1회 수업
  id serial primary key, bundle_id int not null references change_bundles(id) on delete cascade,
  date date not null, period int not null, subject_id int not null references subjects(id),
  teacher_id int references teachers(id), room_id int references rooms(id),
  class_ids jsonb not null, active boolean not null default true
);
```

`change_bundles.kind`에 `"edit"`(수업 편집), `"extra"`(1회 수업) 추가.

## 8. 엔진(순수 함수) 변경 — `src/lib/timetable/`

- `types.ts`: `SchoolEvent` 타입, `Occurrence`에 `events?: number[]`, `status`에 `"event"`(수업 하지 않음) 추가
- `effective.ts`: `buildOccurrences` 뒤에 `applyEvents(occs, events)` — 행사 범위에 든 수업에 행사 id를 붙이고, `cancels_lessons`면 status를 `"event"`로
- `recommend.ts`·`board.ts`
  - "수업 하지 않음" 행사 시간 = 그 학급들에 대한 학교 고정 시간처럼 취급 → 그 시간으로 옮겨 오지 않음, 그 시간 수업은 교체 대상 아님(`lockReason`: "행사로 수업이 없는 시간입니다.")
  - "함께 적기"는 제약 없음
- `board.ts`: `lockReason`/`draftErrors`에 `admin` 모드 인자 → 관리자는 잠금 대신 경고
- 테스트(`tests/`): 행사 범위 계산(기간·교시·대상), 수업 하지 않음이 추천에서 빠지는지, 행사 취소 시 원상 복구, 관리자 force 저장 경고 목록

## 9. 화면·파일별 작업

| 파일 | 작업 |
|---|---|
| `src/db/schema.ts`, `drizzle/0007~` | 위 스키마 |
| `src/lib/server/auth.ts` | `canManageEvents`, `requireEventManager` |
| `src/lib/server/events.ts` (새) | 행사 불러오기(날짜 범위), 등록·수정·취소, 미리보기 계산, 알림 |
| `src/lib/server/changes.ts` | `force`, 이전 override 끄고 덮어쓰기, `extra_lessons` |
| `src/lib/server/data.ts`·`views.ts` | `loadDays`가 행사도 함께 반환 |
| `src/app/(app)/events/page.tsx`, `actions.ts` (새) | 행사 목록·취소 |
| `src/components/EventDialog.tsx` (새) | 행사 처리 창(보드·목록에서 공용) |
| `src/components/LessonEditDialog.tsx` (새) | 관리자 수업 편집 창 |
| `src/app/(app)/swap/SwapBoard.tsx` | 권한별 메뉴, 빈칸 메뉴, 행사 띠 표시, 관리자 경고 모드 |
| `src/app/(app)/timetable/*` | 행사 띠 표시 |
| `src/lib/server/history.ts`, 바뀐 기록 | 강제 저장·행사 등록/취소를 기록에 표시 |
| `src/app/(app)/layout.tsx` | '행사' 메뉴(권한자만, 신청함 뒤) |
| `src/app/(app)/admin/teachers/page.tsx`, `admin/actions.ts` | 행사 권한 켜기/끄기 |
| `scripts/seed.ts` | 데모 행사 2개, 행사 권한 교사 1명 |
| `README.md`, `PLAN.md` | 기능 설명 갱신 |

## 10. 진행 순서

1. ✅ **권한**(완료, `step1-teachers.png`): 스키마·마이그레이션, 교사·계정 권한 칸, 일반 교사 메뉴에서 '행사 처리' 삭제 → 바로 확인 가능
2. ✅ **행사 저장·표시**(완료, `step2-class.png`): events 테이블, 엔진 `eventsForCell`(src/lib/timetable/events.ts), 시간표·교체 화면에 띠 표시
3. ✅ **행사 처리 창 + 목록·취소**(완료, `step3-dialog.png`, `step3-list.png`): 오른쪽 클릭·빈칸·/events, 미리보기, 취소
4. ✅ **수업 하지 않음**(완료, `step4-off-class.png`, `step4-off-dialog.png`): 엔진 제약(검사·잠금·결원 제외), 진행 중 신청 무효+알림, 걸린 선생님 알림
5. ✅ **관리자 자유 수정**(완료, `step5-edit-warn.png`, `step5-history.png`): 수업 편집 창(이 날만, 매주는 기본 시간표 편집으로 연결), 잠금 풀기, 경고 무시 저장, 되돌리기, 결강. ⏸ 1회 수업 추가·이 날만 학급 바꾸기는 뒤로 미룸
6. ✅ 테스트(96개)·데모 데이터·문서, 화면으로 확인

## 11. 정해 주셔야 할 것 (기본값으로 진행 가능)

1. 행사 권한 교사가 **남이 등록한 행사**도 수정·취소? → 기본: 본인 것만, 관리자는 전부
2. 행사 대상에 **학년·학급 선택** 필요? → 기본: 넣음(전체/학년/학급)
3. "수업 하지 않음"일 때 그 시간 **승인 대기 교체 신청** → 기본: 등록 전에 물어보고 무효 처리 + 신청자 알림
4. 관리자 **경고 무시 저장**을 허용할 범위 → 기본: 겹침 포함 전부 허용(변경 이력에 '강제' 표시)
5. 지난 날짜 수정 허용 → 기본: 관리자만, 확인 문구 한 번
