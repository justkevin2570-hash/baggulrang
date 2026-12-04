# 학교 PC 설치·운영 안내

교무실(인터넷망) PC 한 대에 앱을 설치해 교내에서 쓰는 순서입니다.
자료(시간표·선생님·복무)는 이 PC의 `C:\BaggulrangData`에만 저장되고 학교 밖으로 나가지 않습니다.
Docker 없이 Node.js 로 실행하고, DB는 파일 하나(SQLite)입니다.

---

## 가장 쉬운 방법: 더블클릭 설치

1. **프로젝트 폴더를 학교 PC로 옮깁니다.** [바꿀랑 ZIP](https://github.com/justkevin2570-hash/baggulrang/releases/latest/download/baggulrang.zip)(누구나 받을 수 있고 로그인 필요 없음)으로 받거나, USB로 복사합니다. 어디에 풀어도 됩니다: `설치.cmd`가 프로그램을 **`C:\Baggulrang`** 으로 복사해 설치합니다(이미 설치된 PC는 그 폴더를 그대로 씀). 그 뒤 받은 폴더는 지워도 됩니다.
2. **`설치.cmd` 더블클릭** → 관리자 권한 확인 창에서 '예'.
   - 먼저 이 PC에서 돌아갈 수 있는지(Windows 버전·메모리·공간·인터넷) **점검**합니다. 안 되면 이유를 보여 주고 아무것도 바꾸지 않은 채 멈춥니다.
   - 통과하면 설치할 곳(`C:\Baggulrang`, 이미 설치된 PC는 그 폴더)을 보여 주고 설치할지 묻습니다. `예`를 입력하면 나머지는 알아서 합니다(다른 것을 입력하면 점검만 하고 끝).
   - Node.js(LTS)·Git 설치(재부팅 없음, Docker 필요 없음)
   - 데이터 폴더 **`C:\BaggulrangData`** 만들기(DB·백업·기록. OneDrive 같은 동기화 폴더 밖 고정 자리)
   - 앱 받기(GitHub이 미리 만들어 둔 것을 받아 1분 안팎. 받지 못하면 이 PC에서 직접 만들어 5~10분. 데이터는 밖으로 보내지 않습니다)
   - **예전 Docker 판을 쓰던 PC면** 그 데이터를 새 DB 파일로 옮길지 묻습니다(아래 '예전 Docker 판에서 넘어오기')
   - 서버 등록: **PC를 켜면 Windows에 로그인하지 않아도 앱이 저절로 켜지고**, 멈추면 다시 켭니다(작업 스케줄러 `baggulrang server`)
   - **관리자 아이디·비밀번호 입력**(이것만 직접 합니다)
   - 방화벽 열기, 절전 끄기, 9시~19시 매시 정각 자동 백업 등록(그 시간에 꺼져 있었으면 다음에 켤 때)
   - 이 폴더를 GitHub에 연결(계정·로그인 필요 없음) → 앞으로 '바꿀랑 업데이트'가 새 버전을 알아서 받음
   - 바탕화면에 **'바꿀랑 (관리자)' · '바꿀랑 (교사)' · '바꿀랑 업데이트'** 바로가기
     - '바꿀랑 (관리자)'는 `http://localhost:3000`, '바꿀랑 (교사)'는 `http://이 PC IP:3000` 을 엽니다. 로그인은 주소마다 따로 기억되므로, 관리자 선생님이 관리자 아이디와 본인 교사 아이디를 **한 브라우저에서 함께** 로그인해 둘 수 있습니다.
     - 이 PC 의 IP 가 바뀌면 '바꿀랑 업데이트'를 한 번 누르세요. 교사 바로가기가 새 주소로 맞춰집니다.
     - 백업은 저절로 되므로 백업 바로가기는 두지 않습니다(아래 '백업' 참고). 예전에 설치한 PC 의 '바꿀랑 열기' · '바꿀랑 백업' · '바꿀랑 백업 폴더'는 다음 업데이트 때 정리됩니다.
4. 마지막 화면에 **선생님들께 안내할 주소**(`http://교내IP:3000`)가 나오고, 프로젝트 폴더의 `설치 결과.txt`에도 저장됩니다.

- 중간에 멈추면 화면의 안내를 따르고 `설치.cmd`를 다시 실행하면 됩니다(이미 된 단계는 건너뜁니다).
- **차지하는 공간:** 프로그램(부품 포함) 약 1GB, DB는 수 MB입니다. 설치 드라이브에 3GB 이상 비어 있어야 점검을 통과합니다.
- 업데이트는 바탕화면 **'바꿀랑 업데이트'** 더블클릭(관리자 권한 창에서 '예'). 백업 → 새 버전 받기(그동안 앱은 그대로 켜져 있음) → 잠깐 멈추고 바꿔 끼우기. **새 버전이 열리지 않으면 옛 버전으로 저절로 되돌립니다.**
  - 새 버전은 GitHub이 미리 만들어 둔 것을 받아 보통 **1~2분**이면 끝납니다(받은 파일의 확인값과 버전이 맞을 때만 씀). 방금 올라온 버전이면 GitHub이 다 만들 때까지 최대 15분 기다리고, 그래도 없으면 예전처럼 이 PC에서 직접 만듭니다(몇 분).
  - 이미 최신이면 아무것도 바꾸지 않고 "이미 최신 버전입니다"로 끝납니다(서버도 멈추지 않음). 그래도 다시 받으려면 `scripts\update.ps1 -Force`.
  - **GitHub에 연결한 경우:** 새 버전을 알아서 받습니다.
  - **GitHub에 연결되지 않은 경우(Git이 없거나 학교 인터넷이 GitHub를 막아 연결하지 못함):** 새 버전 ZIP 파일(이름에 `baggulrang`이 들어간 것)을 **'다운로드' 폴더**에 넣고 '바꿀랑 업데이트'를 누르면, 확인을 물은 뒤 그 ZIP을 풀어 덮어씁니다. `.env`·`설치 결과.txt`는 그대로 남고, 데이터는 `C:\BaggulrangData`에 있어 건드리지 않습니다.

### 예전 Docker 판에서 넘어오기

Docker(PostgreSQL)로 쓰던 PC는 **'바꿀랑 업데이트'가 아니라 `설치.cmd`** 로 넘어옵니다(예전 업데이트 스크립트는 새 방식을 모릅니다).

1. 새 버전 받기
   - GitHub 연결 PC: '바꿀랑 업데이트'를 한 번 누르면 백업과 새 코드 받기까지 하고 "앱을 다시 띄우지 못했습니다"로 끝납니다. **정상입니다**(예전 앱은 그대로 켜져 있음).
   - ZIP으로 쓰는 PC: 새 버전 ZIP을 아무 곳에나 풀어 둡니다(`설치.cmd`가 `C:\Baggulrang`으로 복사해 설치하고, 예전 폴더의 `.env`도 가져갑니다).
2. 프로젝트 폴더의 **`설치.cmd`** 를 실행합니다. 앱을 만든 뒤 "예전 Docker 판 데이터를 옮길까요?"에 **예**.
   - 예전 앱을 멈추고, PostgreSQL 백업(`C:\BaggulrangData\backups\before-sqlite-….sql`)을 하나 남긴 뒤 표마다 옮기고 **행 수를 대조해** 보여 줍니다. 하나라도 다르면 옮기지 않고 예전 앱을 다시 켭니다.
   - 옮기고 나면 예전 컨테이너는 멈춰 두고 **지우지 않습니다**(PC를 켜도 다시 뜨지 않게만). 며칠 써 보고 문제가 없으면 Docker Desktop을 지워도 됩니다.
   - Docker Desktop이 꺼져 있으면 켜 보고, 그래도 안 되면 "예전 데이터 없이 새로 시작할까요?"를 묻습니다. 데이터가 있던 PC라면 **아니요** → Docker를 켠 뒤 다시 실행하세요.
3. 예전 Docker 판이 최신(마이그레이션 0026까지)이어야 옮길 수 있습니다. 아니라고 나오면 예전 방식으로 먼저 업데이트한 뒤 다시 합니다.
4. 예전 Docker 판에서 **HTTPS를 쓰던 PC**는 옮긴 뒤 `scripts\https.ps1`을 한 번 실행합니다(아래 6번). `.env`에 남아 있는 주소·토큰을 그대로 쓰므로 Enter만 누르면 됩니다. 옛 caddy 컨테이너는 옮기기 때 함께 멈춥니다. 그 전까지는 로그인이 안 될 수 있습니다(설치 결과에도 안내가 나옵니다).

아래 0~5번은 같은 일을 **손으로 하는 방법**입니다. `설치.cmd`가 잘 안 될 때 참고하세요.

---

## 0. 준비물

| 항목 | 내용 |
|---|---|
| PC | **인터넷망** PC(업무망·나이스 PC는 쓰지 않음), 64비트 Windows 10(1809 이상)/11, 메모리 4GB 이상 권장 |
| 고정 IP | 정보부에 받은 교내 고정 IP (예: `10.x.x.x`, `192.168.x.x`) |
| 프로그램 | [Node.js LTS](https://nodejs.org/)(20 이상), [Git](https://git-scm.com/download/win) |
| 확인 | 선생님 자리 PC(인터넷 쪽 브라우저)에서 이 PC로 접속되는지(아래 4번) |

정보부에 여쭐 내용은 [정보부 요청서](it-request.md)에 정리돼 있습니다.

---

## 1. 프로그램 설치

1. **Node.js LTS** 설치(기본값 그대로 다음).
2. **Git** 설치(기본값 그대로 다음).

## 2. 앱 받기와 처음 실행

PowerShell을 **관리자 권한으로** 열고 차례로 실행합니다(폴더는 원하는 곳으로).
저장소가 공개라서 GitHub 계정 없이 받을 수 있습니다.

```powershell
cd C:\
git clone https://github.com/justkevin2570-hash/baggulrang.git
cd baggulrang
copy .env.example .env
notepad .env
```

메모장에서 `INSECURE_COOKIES=1` 로 고치고 저장합니다(학교 내부망 http). 그다음 앱을 만들고 서버를 등록합니다.

```powershell
npm ci
npm run build:runtime
Rename-Item runtime.new runtime
powershell -ExecutionPolicy Bypass -File scripts\server-task.ps1
Start-ScheduledTask "baggulrang server"
$env:DB_FILE = "C:\BaggulrangData\baggulrang.db"; node runtime\scripts\setup.cjs admin 관리자비밀번호
```

- DB 파일은 `C:\BaggulrangData\baggulrang.db` 입니다(서버가 처음 켜질 때 만듭니다). 다른 자리를 쓰려면 시스템 환경 변수 `BAGGULRANG_DATA`에 폴더를 적습니다. **OneDrive·네이버 MYBOX 같은 동기화 폴더는 쓰지 마세요**(자료가 학교 밖으로 나갑니다).
- 브라우저에서 `http://localhost:3000` → 관리자 로그인 → 관리 › 학교 설정, 시간표 양식 가져오기, 교사 · 계정 순서로 준비합니다.
- **데모 데이터(`db:seed`)는 실행하지 마세요.** 있는 자료를 모두 지웁니다.

## 3. 항상 켜져 있게

| 할 일 | 방법 |
|---|---|
| 절전 끄기 | 설정 › 시스템 › 전원 › 화면·절전 → **절전 모드: 안 함**(화면 끄기는 괜찮음) |
| 업데이트 재시작 시간 | 설정 › Windows 업데이트 › 고급 옵션 › **사용 시간**을 근무 시간(예: 7시~18시)으로 |
| 켜면 앱도 뜨게 | 작업 스케줄러 `baggulrang server`가 **PC를 켤 때(로그인 없이도)** `scripts\run-server.ps1`을 실행합니다. 서버가 멈추면 10초 뒤, 지킴이 스크립트가 끝나면 1분 뒤 다시 켭니다. 기록은 `C:\BaggulrangData\logs` |

## 4. 선생님 자리 PC에서 접속되게

**방화벽 열기** — PowerShell을 **관리자 권한으로** 열고 한 번 실행합니다.

```powershell
New-NetFirewallRule -DisplayName "baggulrang http" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Domain,Private
```

**이 PC의 IP 확인**

```powershell
ipconfig
```

'IPv4 주소'(예: `10.20.30.40`)를 확인합니다.

**접속 시험** — 선생님 자리 PC의 **인터넷 쪽 브라우저**에서 `http://10.20.30.40:3000`을 엽니다(업무망·나이스 쪽 화면에서는 보통 열리지 않습니다).

- 열리면 → 선생님들께 이 주소를 안내하면 됩니다.
- 안 열리면 → 먼저 아래 '공용 네트워크' 항목을 확인하고, 그래도 안 되면 망이 나뉘어 있을 가능성이 큽니다. 정보부에 "선생님 PC에서 이 PC 3000번으로 접속되게" 요청합니다([요청서](it-request.md) 2번).
- 네트워크가 '공용(Public)'으로 잡혀 있으면 위 방화벽 규칙이 적용되지 않습니다. 설정 › 네트워크에서 '개인'으로 바꾸거나, 규칙의 `-Profile`에 `Public`을 더합니다.

## 5. 백업과 업데이트

| 할 일 | 명령(프로젝트 폴더에서) |
|---|---|
| 백업 | `powershell -ExecutionPolicy Bypass -File scripts\backup.ps1` → `C:\BaggulrangData\backups`에 날짜 붙은 `.db` 파일(DB를 통째로 복사, 서버가 켜져 있어도 됨), 오래된 것은 세대별로 정리(최근 2일 모두 · 30일은 하루 하나 · 그 전은 달마다 하나, 20개 이하면 지우지 않음) |
| 업데이트 | `powershell -ExecutionPolicy Bypass -File scripts\update.ps1` → 백업 → 새 코드 받기 → 새 버전 받기(GitHub이 만든 것, 안 되면 직접 만들기) → 바꿔 끼우기(안 열리면 옛 버전으로 되돌림) |
| 되살리기 | `powershell -ExecutionPolicy Bypass -File scripts\restore.ps1` (가장 최근 백업으로. 파일을 정하려면 뒤에 경로) |
| 지우기 | **`제거.cmd`** 더블클릭(= `scripts\uninstall.ps1`) → 서버 · 자동 백업 · HTTPS 작업, 방화벽 규칙, 바탕화면 바로가기, 설치 폴더를 지움. 자료 폴더(`C:\BaggulrangData`)는 물어보고 기본은 남김(`삭제` 입력 시 바탕화면에 마지막 DB 복사본을 남기고 지움). 새 ZIP의 `제거.cmd`로도 예전 설치 폴더를 찾아 지움 |

**자동 백업**(작업 스케줄러 `baggulrang backup`) — `설치.cmd`가 등록합니다. 손으로 등록하려면 관리자 PowerShell에서:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\backup-task.ps1
```

매일 9시~19시 매시 정각(하루 11번), 그 시간에 PC가 꺼져 있었으면 다음에 켤 때 따라잡습니다(로그인하지 않아도). DB가 잠시 바쁘면 1분씩 세 번까지 기다렸다 다시 합니다.

- **USB 백업**: 관리 화면 맨 아래 **USB 백업**에서 이 PC에 꽂은 USB를 한 번 고르면 USB에 `바꿀랑 백업` 폴더가 생기고, 그다음부터는 그 USB가 꽂혀 있을 때마다 자동 백업이 그 날 백업(`baggulrang-날짜.db`, 하루 하나)을 복사합니다. 늘 꽂아 두지 않아도 되지만 일주일에 한 번은 꽂아 두세요(7일 넘으면 관리 › 오늘에 알림). PC가 고장 나면 이 파일로만 살릴 수 있습니다.
- 오래된 백업은 가장 최근 백업을 기준으로 세대별로 정리합니다(최근 2일 모두 · 30일은 하루 하나 · 그 전은 달마다 하나). 방학처럼 오래 껐다 켜도 예전 백업이 한꺼번에 지워지지 않습니다.
- 자료 파일(DB)이 없어지면(자료 폴더 이름·드라이브가 바뀜, 백신 격리 등) 앱은 빈 시간표로 켜지지 않고 멈춰 기다립니다. `설치.cmd` 를 실행하면 가장 최근 백업(USB 포함)으로 되살릴지 묻습니다.
- 업데이트가 새 버전으로 바꿔 끼우다 실패하면 지난번 실행 폴더로 되돌리고 서버를 다시 켠 뒤 끝냅니다.
- 백업 파일 하나가 곧 DB 전체입니다. 새 PC로 옮길 때는 설치한 뒤 `restore.ps1 <백업 파일>` 로 되살립니다.

---

## 6. HTTPS 켜기 (나중에: 휴대폰 '앱 설치'·알림에 필요)

PC로만 쓰는 동안에는 건너뛰어도 됩니다. 휴대폰으로도 쓰기로 하면 정보부와 도메인·인증서 접속을 상의한 뒤 진행합니다.

HTTPS를 켜면 `https://baggulrang.○○.kr` 같은 자물쇠 주소로 쓰게 되고, 교내 와이파이에서 비밀번호를 엿볼 수 없게 됩니다.
인증서는 무료(Let's Encrypt)이고 3개월마다 **저절로 갱신**됩니다. 교내 PC는 밖에서 들어올 수 없으므로 "주소 주인 확인"을 **DNS 기록**으로 합니다(Cloudflare DNS).
이 일은 **Caddy**라는 작은 프로그램(`caddy.exe`)이 합니다. `https://주소`로 들어온 요청을 앱(`localhost:3000`)에 넘기고 인증서를 받아 갱신합니다. 앱 서버처럼 작업 스케줄러(`baggulrang https`)가 PC를 켤 때 띄웁니다(Windows 로그인 없이도).

### 가. 개인 도메인으로 (가장 간단)

1. 도메인을 하나 삽니다(영문 주소, 예: `ourtt.kr`, 1년 1~2만 원, 가비아 등 국내 업체도 됩니다). [Cloudflare](https://dash.cloudflare.com/)(무료)에 가입해 그 도메인을 추가하고, 도메인을 산 곳에서 **네임서버를 Cloudflare가 알려 주는 두 개로** 바꿉니다(반영까지 몇 시간 걸릴 수 있음).
2. Cloudflare › 그 도메인 › **DNS › 레코드 추가**
   - 유형 `A`, 이름 `baggulrang`, IPv4 주소 = **교내 고정 IP**(예: `10.20.30.40`)
   - **프록시 상태: 끔(회색 구름, DNS만)** ← 꼭 끄기. 켜면 접속이 Cloudflare를 거칩니다.
3. Cloudflare › 오른쪽 위 프로필 › **API 토큰 › 토큰 만들기 › 'DNS 영역 편집' 템플릿** → 영역: 그 도메인만 → 만든 토큰을 복사합니다.
4. 프로젝트 폴더에서 PowerShell을 열고 실행합니다(관리자 권한 창이 뜨면 '예').
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\https.ps1
   ```
   주소(`baggulrang.ourtt.kr`)와 토큰(마우스 오른쪽 클릭으로 붙여 넣기)을 물으면 적습니다. 나머지는 스크립트가 합니다.
   - `.env`에 `DOMAIN`·`CF_API_TOKEN`을 적고
   - Cloudflare 모듈이 든 `caddy.exe`를 caddyserver.com 공식 내려받기에서 `C:\BaggulrangData\caddy\`에 받고(처음 한 번, 약 50MB)
   - `Caddyfile`을 그 폴더로 옮겨 적어 `caddy validate`로 검사하고(토큰 모양이 틀리면 여기서 알려 줌)
   - 방화벽 80·443번을 열고, 작업 스케줄러 `baggulrang https`를 등록해 켜고
   - `.env`의 `INSECURE_COOKIES`를 비운 뒤(로그인 쿠키는 https에서만) 앱 서버를 다시 켭니다.
   - 마지막에 인증서를 받을 때까지(1~3분) 기다렸다가 결과를 알려 줍니다. 바탕화면 '바꿀랑 (교사)'도 새 주소(https)로 바뀝니다('바꿀랑 (관리자)'는 그대로 localhost).
5. 휴대폰(교사 와이파이)과 선생님 PC에서 `https://baggulrang.ourtt.kr`을 엽니다. 이제부터는 이 주소를 안내합니다.

토큰이나 주소를 바꿀 때도 `scripts\https.ps1`만 다시 실행하면 됩니다. 업데이트('바꿀랑 업데이트')는 HTTPS 등록을 그대로 두고, 새 `Caddyfile`이 검사를 통과할 때만 바꿔 끼웁니다.

| 하고 싶은 일 | 명령(프로젝트 폴더에서) |
|---|---|
| HTTPS 끄기(내부망 http로 되돌리기) | `powershell -ExecutionPolicy Bypass -File scripts\https.ps1 -Off` (작업·방화벽 규칙을 지우고 `INSECURE_COOKIES=1`. 받은 인증서는 남겨 둠) |
| caddy.exe 새로 받기 | `powershell -ExecutionPolicy Bypass -File scripts\https.ps1 -NewCaddy` |
| HTTPS만 다시 켜기 | 관리자 PowerShell: `Stop-ScheduledTask "baggulrang https"; Start-ScheduledTask "baggulrang https"` |

기록은 `C:\BaggulrangData\logs\caddy.log`(Caddy 출력), `run-caddy.log`(켜고 멈춘 때). 인증서와 Caddy 설정은 `C:\BaggulrangData\caddy\`에 있습니다.

### 나. 학교 도메인으로 (교육청 DNS)

학교 DNS는 보통 교육청이 관리해 자동 갱신용 접근(API)을 주지 않습니다. 그래서 **처음 한 번만** 학교 DNS에 기록 두 개를 만들고, 갱신은 Cloudflare 쪽에서 자동으로 합니다(위 '가'의 개인 도메인이 함께 필요).

1. 학교 DNS(정보부·교육청)에 요청:
   - `baggulrang.○○.hs.kr` → `A` → 교내 고정 IP
   - `_acme-challenge.baggulrang.○○.hs.kr` → `CNAME` → `_acme-challenge.baggulrang.ourtt.kr`
2. `.env`에 한 줄을 더합니다(메모장): `ACME_OVERRIDE_DOMAIN=_acme-challenge.baggulrang.ourtt.kr`
   (`Caddyfile`은 고치지 않습니다. 스크립트가 옮겨 적을 때 그 줄을 켭니다.)
3. '가'의 3~5번을 따르고, 주소를 물으면 `baggulrang.○○.hs.kr`을 적습니다.

### 안 될 때

| 증상 | 확인할 것 |
|---|---|
| "설정 검사에 실패" · `API token ... appears invalid` | 토큰을 앞뒤 따옴표·빈칸 없이 붙여 넣었는지. 스크립트를 다시 실행해 토큰을 새로 붙여 넣기 |
| "인증서를 받지 못했습니다" · 기록에 `403`·`Authentication` | 토큰 권한이 그 도메인의 'DNS 편집'인지(Cloudflare › API 토큰). 고친 뒤 스크립트를 다시 실행 |
| "80·443 번을 이미 다른 프로그램이 쓰고 있습니다" | IIS 등 다른 웹 서버를 끄기. 예전 Docker 판에서 넘어온 PC면 옛 caddy 컨테이너(`docker ps`로 이름 확인 → `docker stop 이름`) |
| caddy.exe를 받지 못함 | 이 PC에서 `caddyserver.com`에 접속되는지(학교 인터넷 차단). 다른 PC에서 같은 주소로 받아 `C:\BaggulrangData\caddy\caddy.exe`에 두고 다시 실행해도 됩니다 |
| 휴대폰에서 주소를 못 찾음 | 학교 DNS가 '바깥 주소 → 교내 IP' 응답을 막을 수 있습니다(DNS 리바인딩 보호). 정보부에 그 이름만 허용해 달라고 요청 |
| 자물쇠 주소는 열리는데 로그인이 안 됨 | `.env`의 `INSECURE_COOKIES`가 비어 있는지. `scripts\restart-server.ps1`로 앱 다시 켜기 |
| `http://IP:3000`으로 로그인이 안 됨 | HTTPS를 켜면 정상입니다(보안 쿠키는 https에서만). 선생님들께 새 https 주소를 안내 |

---

## 7. 문제가 생겼을 때

| 증상 | 확인할 것 |
|---|---|
| 아무 화면도 안 열림 | PC가 켜져 있는지, 작업 스케줄러에서 `baggulrang server`가 '실행 중'인지. 기록: `C:\BaggulrangData\logs\run-server.log`, `server-error.log` |
| 서버를 다시 켜고 싶음 | 관리자 PowerShell: `Stop-ScheduledTask "baggulrang server"; Start-ScheduledTask "baggulrang server"` (또는 PC 다시 시작) |
| 업데이트 뒤 이상함 | `C:\BaggulrangData\logs\server-error.log` 확인, 필요하면 `restore.ps1`로 되살리기 |
| 관리자 비밀번호를 잊음 | 프로젝트 폴더에서 PowerShell: `$env:DB_FILE="C:\BaggulrangData\baggulrang.db"; node runtime\scripts\setup.cjs admin 새비밀번호` |
| 선생님 계정이 잠김 | 관리 › 교사 · 계정에서 '잠금 풀기' |
