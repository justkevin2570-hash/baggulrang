# GitHub 의 Windows 컴퓨터에서 도는 시험: 진행 창(scripts\progress-window.ps1)이 학교 PC 와 같은 Windows PowerShell 5.1 에서
#   여러 상태(업데이트 · 설치 · 제거 · HTTPS · 되살리기 · 서버 다시 켜기의 진행 중 · 묻기 · 입력 칸 · 끝 · 실패 화면)를 문제없이 그리는지 본다(창을 띄우지 않고 PNG 로 그려 봄).
# 실행(.github/workflows/release-zip.yml):  powershell -File scripts\ci-window-check.ps1 [-Out <그림을 둘 폴더>]
param([string]$Out)

$ErrorActionPreference = "Stop"
$work = Join-Path $(if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $env:TEMP }) ("win-check-" + (Get-Date -Format "HHmmss"))
New-Item -ItemType Directory -Force $work | Out-Null
$env:BAGGULRANG_DATA = Join-Path $work "data"
. (Join-Path $PSScriptRoot "common.ps1")
if (-not $Out) { $Out = $work }
New-Item -ItemType Directory -Force $Out | Out-Null

$steps = @(@("새 버전 확인", ""), @("새 버전 받기", "서버는 켜 둔 채"), @("백업", "서버를 잠깐 멈춥니다"), @("바꿔 끼우기", ""), @("다시 켜고 확인", ""))
function Shot([string]$name) {
  $png = Join-Path $Out "$name.png"
  & powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "progress-window.ps1") -Status $global:UiStatusFile -Shot $png
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $png) -or (Get-Item $png).Length -lt 20000) { throw "시험 실패: '$name' 상태를 그리지 못했습니다" }
  Write-Host "  ok  $name"
}

$global:UiStatusFile = Join-Path $work "status.json"
New-UiStatus "바꿀랑 업데이트" "새 버전으로 바꾸는 중입니다." $steps
Set-UiStep 3 "백업 파일을 만드는 중입니다. 잠깐 바꿀랑에 들어갈 수 없습니다."
# 업데이트 중에 다른 스크립트(server-task.ps1 등)가 common.ps1 을 다시 불러도 진행 창 상태가 그대로여야 한다
. (Join-Path $PSScriptRoot "common.ps1")
if (-not $global:UiStatus -or $global:UiStatus.steps[2].state -ne "now") { throw "시험 실패: common.ps1 을 다시 불렀더니 진행 창 상태가 지워졌습니다" }
Write-Host "  ok  common.ps1 을 다시 불러도 진행 창 상태가 남는다"
Say "  백업 <C:\BaggulrangData\backups> & '따옴표' 도 그대로 보여야 합니다"
Shot "1-progress"

New-UiStatus "바꿀랑 업데이트" "새 버전으로 바꾸는 중입니다." $steps
Set-UiStep 5
$null = Complete-ProgressWindow "done" "새 버전으로 바꿨습니다." "업데이트를 마쳤습니다." "" "http://192.168.0.10:3000/" "http://localhost:3000/" -autoClose 10
Shot "2-done"

New-UiStatus "바꿀랑 업데이트" "새 버전으로 바꾸는 중입니다." $steps
Set-UiStepState 2 "skip" "필요 없음"; Set-UiStep 3; Set-UiStepState 4 "skip" "필요 없음"; Set-UiStepState 5 "skip" "필요 없음"
$null = Complete-ProgressWindow "done" "바꿀 것이 없었습니다." "이미 최신 버전입니다." "버전 ec0b34c · 백업은 하나 만들어 두었습니다." -autoClose 5
Shot "3-latest"

New-UiStatus "바꿀랑 업데이트" "새 버전으로 바꾸는 중입니다." $steps
Set-UiStep 5
$null = Complete-ProgressWindow "failed" "옛 버전으로 되돌렸습니다." "새 버전이 열리지 않아 옛 버전으로 되돌렸습니다." "지금은 예전처럼 쓸 수 있습니다. '기록 열기'의 기록을 관리하는 분께 보여 주세요.`n새 버전이 자료 구조를 바꾸는 버전이라, 자료도 업데이트 직전 백업으로 되돌렸습니다." -failRight "되돌림"
Shot "4-failed"

# 설치: 묻기(버튼 · 정보 줄) · 입력 칸(비밀번호 포함) · 끝 화면(큰 주소)
$isteps = @(@("이 PC 점검", ""), @("필요한 프로그램", "Node.js · Git"), @("앱 받기", ""), @("자료 준비", ""), @("서버 켜기", "PC 를 켜면 저절로"), @("관리자 계정", ""), @("마무리", "방화벽 · 자동 백업 · 바로가기"))
function Set-Ask($a) { $global:UiStatus.phase = "ask"; $global:UiStatus["ask"] = $a; $global:UiStatus["askId"] = "test"; Write-UiStatus }
New-UiStatus "바꿀랑 설치" "이 PC 를 점검했습니다." $isteps
Set-UiStep 1; $global:UiStatus.steps[0].state = "done"; $global:UiStatus.steps[0].right = "완료"
Set-Ask @{ title = "점검을 통과했습니다. 설치할까요?"; body = "Windows 빌드 22631 · 메모리 8GB · 남은 공간 120GB · 인터넷 연결 모두 통과"
  info = @(@("설치할 곳", "C:\Baggulrang"), @("자료(DB · 백업)", "C:\BaggulrangData"), @("걸리는 시간", "보통 5분 안팎"))
  buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "yes"; label = "설치하기"; primary = $true }) }
Shot "5-install-confirm"

New-UiStatus "바꿀랑 설치" "설치하는 중입니다." $isteps
Set-UiStepState 4 "skip" "필요 없음"; Set-UiStep 6
Set-Ask @{ title = "관리자 계정을 정하세요."; body = "관리 화면에 들어갈 아이디와 비밀번호입니다. 이미 만들었으면 '건너뛰기'를 누르세요."
  fields = @(@{ id = "id"; label = "관리자 아이디"; value = "admin" }, @{ id = "pw1"; label = "비밀번호"; type = "password" }, @{ id = "pw2"; label = "한 번 더"; type = "password" })
  error = "두 번 적은 비밀번호가 다릅니다."; foot = "비밀번호는 8자 이상"
  buttons = @(@{ id = "skip"; label = "건너뛰기" }, @{ id = "ok"; label = "계정 만들기"; primary = $true }) }
Shot "6-install-admin"

New-UiStatus "바꿀랑 설치" "설치하는 중입니다." $isteps
Set-UiStepState 4 "skip" "필요 없음"; Set-UiStep 7
$global:UiStatus["bigUrl"] = $true
$global:UiStatus["todo"] = @("· 이 주소가 바뀌지 않게 정보부에서 고정 IP 를 받아 두세요.", "· 처음 할 일: 관리자로 로그인 → 설정 › 학교 설정 → 시간표 양식 가져오기 → 교사 · 계정")
$global:UiStatus["resultFile"] = "C:\Baggulrang\설치 결과.txt"
$null = Complete-ProgressWindow "done" "모두 끝났습니다." "설치를 마쳤습니다." "" "http://192.168.0.10:3000" "http://localhost:3000/"
Shot "7-install-done"

# 제거: 묻기(정보 여러 줄) · 자료 폴더 질문(정보 한 줄) · 한 번 더 묻기 · 끝 화면
$us = @(@("서버 멈추기", ""), @("작업 · 방화벽 · 바로가기 지우기", ""), @("자료 폴더", ""), @("설치 폴더 지우기", ""))
New-UiStatus "바꿀랑 제거" "지울 것을 찾았습니다." $us
Set-Ask @{ title = "바꿀랑을 이 PC 에서 지울까요?"; body = "자료 폴더(C:\BaggulrangData)는 다음에 남길지 묻습니다.`n남기는 것: Node.js · Git, 절전 설정, 선생님 PC 의 'PC 알림 프로그램'"
  info = @(@("설치 폴더", "C:\Baggulrang"), @("작업 스케줄러", "바꿀랑 서버, 바꿀랑 자동 백업"), @("방화벽 규칙", "바꿀랑 3000"), @("바탕화면 바로가기", "3개"))
  buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "yes"; label = "제거하기"; primary = $true }) }
Shot "8-uninstall-confirm"
New-UiStatus "바꿀랑 제거" "지우는 중입니다." $us
Set-UiStep 1; Set-UiStep 2; Set-UiStep 3
Set-Ask @{ title = "자료 폴더도 지울까요?"; body = "자료 폴더에는 시간표 · 선생님 · 복무 자료와 백업이 들어 있습니다."
  info = @(, @("자료 폴더", "C:\BaggulrangData"))
  buttons = @(@{ id = "delete"; label = "자료까지 지우기" }, @{ id = "keep"; label = "자료는 남기기"; primary = $true }) }
Shot "9-uninstall-data"
# 한 줄짜리 정보가 풀린 채(["이름", "값"])로 와도 창이 그린다(창이 둘씩 다시 묶음)
Set-Ask @{ title = "정말 자료까지 모두 지울까요?"; body = "되돌릴 수 없습니다."
  info = @(@("지울 자료 폴더", "C:\BaggulrangData"))
  buttons = @(@{ id = "delete"; label = "모두 지우기" }, @{ id = "keep"; label = "자료는 남기기"; primary = $true }) }
Shot "10-uninstall-sure"
New-UiStatus "바꿀랑 제거" "지우는 중입니다." $us
Set-UiStep 1; Set-UiStep 2; Set-UiStep 3; Set-UiStepState 3 "skip" "남김"; Set-UiStep 4
$null = Complete-ProgressWindow "done" "모두 끝났습니다." "바꿀랑을 지웠습니다." "다시 설치하면 남겨 둔 자료(C:\BaggulrangData)를 그대로 씁니다."
Shot "11-uninstall-done"

# HTTPS: 주소 · 토큰 입력 · 진행 중 · 켬 · 끔
$hs = @(@("주소 · Cloudflare 토큰", ""), @("HTTPS 프로그램(Caddy) 받기", ""), @("설정 검사", ""), @("방화벽 · 자동 실행 등록", ""), @("앱을 HTTPS 용으로 다시 켜기", ""), @("인증서 받기", "Let's Encrypt, 1~3분"))
New-UiStatus "바꿀랑 HTTPS 켜기" "HTTPS 를 켜는 중입니다." $hs
Set-UiStep 1
Set-Ask @{ title = "HTTPS 주소와 Cloudflare 토큰을 적으세요."; body = "선생님들이 접속할 주소입니다('https://' 는 빼고)."
  fields = @(@{ id = "domain"; label = "HTTPS 주소"; value = "school.example.kr" }, @{ id = "token"; label = "Cloudflare 토큰"; type = "password" })
  buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "ok"; label = "다음"; primary = $true }) }
Shot "12-https-form"
New-UiStatus "바꿀랑 HTTPS 켜기" "HTTPS 를 켜는 중입니다." $hs
1..6 | ForEach-Object { Set-UiStep $_ }
Say "  인증서를 받는 중입니다(1~3분). 창을 닫지 마세요."
Shot "13-https-running"
$global:UiStatus["bigUrl"] = $true
$global:UiStatus["todo"] = @("· 선생님들께 이 주소를 안내하세요.", "· 인증서는 3개월마다 저절로 갱신됩니다.")
$null = Complete-ProgressWindow "done" "모두 끝났습니다." "HTTPS 를 켰습니다." "" "https://school.example.kr" "https://school.example.kr/"
Shot "14-https-done"
New-UiStatus "바꿀랑 HTTPS 끄기" "HTTPS 를 끄는 중입니다." @(@("HTTPS 끄기", ""), @("앱을 http 용으로 다시 켜기", ""))
Set-UiStep 1; Set-UiStep 2
$null = Complete-ProgressWindow "done" "모두 끝났습니다." "HTTPS 를 껐습니다." "다시 http://(이 PC 주소):3000 로 접속합니다." "http://192.168.0.10:3000/"
Shot "15-https-off"

# 되살리기: 묻기 · 진행 중 · 끝
$rs = @(@("지금 상태 백업", "혹시 몰라 한 번 더"), @("백업으로 바꿔 끼우기", "서버를 잠깐 멈춥니다"), @("다시 켜고 확인", ""))
New-UiStatus "바꿀랑 되살리기" "백업 파일을 확인하는 중입니다." $rs
Set-Ask @{ title = "이 백업으로 되살릴까요?"; body = "지금 자료는 이 백업 내용으로 바뀝니다. 되살리기 전에 지금 상태도 한 번 더 백업해 둡니다."
  info = @(@("백업 파일", "baggulrang-20261218-0700.db"), @("만든 때", "2026-12-18 오전 7:00:02"), @("있는 곳", "C:\BaggulrangData\backups"))
  buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "yes"; label = "되살리기"; primary = $true }) }
Shot "16-restore-confirm"
New-UiStatus "바꿀랑 되살리기" "백업 파일을 확인하는 중입니다." $rs
Set-UiStep 1; Set-UiStep 2 "서버를 멈추고 백업 파일로 바꿔 끼우는 중입니다."
Shot "17-restore-running"
Set-UiStep 3
$null = Complete-ProgressWindow "done" "모두 끝났습니다." "되살렸습니다." "baggulrang-20261218-0700.db 의 자료로 되돌렸습니다." "" "http://localhost:3000/" -autoClose 10
Shot "18-restore-done"

# 서버 다시 켜기: 진행 중 · 끝 · 실패
$ss = @(@("서버 멈추기", ""), @("다시 켜고 확인", ""))
New-UiStatus "바꿀랑 서버 다시 켜기" "서버를 다시 켜는 중입니다." $ss
Set-UiStep 1; Set-UiStep 2 "서버를 켜는 중입니다(보통 1분 안팎)."
Shot "19-restart-running"
$null = Complete-ProgressWindow "done" "모두 끝났습니다." "다시 켰습니다." "" "" "http://localhost:3000/" -autoClose 5
Shot "20-restart-done"
New-UiStatus "바꿀랑 서버 다시 켜기" "서버를 다시 켜는 중입니다." $ss
Set-UiStep 1; Set-UiStep 2
$null = Complete-UiFailure "앱이 열리지 않습니다. 위의 기록을 관리하는 분께 보여 주세요." "멈췄습니다."
Shot "21-restart-failed"

# 업데이트: ZIP 파일로 업데이트할 때 묻기
New-UiStatus "바꿀랑 업데이트" "ZIP 파일을 확인하는 중입니다." $steps
Set-Ask @{ title = "이 ZIP 파일로 업데이트할까요?"; info = @(@("ZIP 파일", "baggulrang.zip"), @("만든 때", "2026-12-19 오후 3:12:40"), @("있는 곳", "C:\Users\교무실\Downloads"))
  buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "yes"; label = "업데이트하기"; primary = $true }) }
Shot "22-update-zip"

# 스크립트에서 한 줄짜리 정보를 @(@("이름", 값)) 로 쓰면 PowerShell 이 풀어 버린다: @(, @(...)) 로 써야 한다
$bad = @(Get-ChildItem $PSScriptRoot -Filter "*.ps1" | Where-Object { $_.Name -ne "ci-window-check.ps1" } | Select-String -Pattern 'info = @\(@\(' | Where-Object { $_.Line -notmatch '\), @\(' -and $_.Line -notmatch '^\s*#' })
if ($bad) { throw "시험 실패: 한 줄짜리 정보는 @(, @(...)) 로 써야 합니다:`n$($bad -join "`n")" }
Write-Host "  ok  한 줄짜리 정보를 풀리지 않게 썼다"

Write-Host "진행 창 시험을 모두 통과했습니다." -ForegroundColor Green
