# 업데이트: 새 코드 받기 → 새 실행 폴더 받기(서버는 켜 둔 채) → 서버 잠깐 멈추고 백업 → 바꿔 끼우기 → 다시 켜기.
# 백업은 서버를 멈춘 바로 뒤에 한다(백업과 바꿔 끼우기 사이에 바뀌는 자료가 없게). 지금 깔린 백업 프로그램으로 안 되면
#   새로 받은 버전의 백업 프로그램으로 한 번 더 하고, 그래도 안 되면 아무것도 바꾸지 않고 서버를 다시 켠다.
# 새 실행 폴더는 GitHub 이 master 마다 미리 만들어 둔 것에서 바뀐 파일만 git 으로 받는다(안 되면 ZIP 을 통째로. 버전이 맞을 때만).
#   방금 올라온 버전이면 GitHub 이 다 만들 때까지 기다리고(최대 15분), 그래도 없으면 이 PC 에서 직접 만든다(npm ci → next build, 몇 분).
#   이미 최신이면 아무것도 바꾸지 않는다(그래도 다시 받으려면 -Force).
# DB 구조 변경은 서버가 켜질 때 자동 적용된다. 새 버전이 열리지 않으면 옛 실행 폴더로 저절로 되돌린다.
#   새 버전이 DB 구조를 바꾸는 버전이었으면 DB 도 위의 백업으로 되돌린다(옛 프로그램이 새 구조의 DB 를 쓰지 않게).
#   되돌리기 전의 DB 는 backups\before-rollback-… 폴더에 보관한다.
# 서버를 멈춘 뒤 어디서 실패하든(바꿔 끼우기·작업 등록 등) 실행 폴더를 맞춰 두고 서버를 다시 켠 뒤 끝낸다(꺼진 채 끝나지 않게).
# 실행: 바탕화면 '바꿀랑 업데이트' 더블클릭(관리자 권한 창에서 '예'), 또는  powershell -ExecutionPolicy Bypass -File scripts\update.ps1
# 새 코드를 받는 방법은 둘 중 하나(알아서 고른다):
#   · GitHub 에 연결된 폴더(.git 있음) → git fetch 후 앞으로 감기(기록이 새로 정리됐으면 새 버전으로 바꿔 끼움)
#   · 연결되지 않은 폴더(ZIP 으로 설치) → '다운로드' 폴더(또는 이 폴더)에 둔 새 버전 ZIP 을 풀어 덮어쓴다.
#     .env·설치 결과.txt·runtime 은 건드리지 않는다(DB 는 C:\BaggulrangData 라 상관없음). ZIP 을 직접 정하려면 -Zip <경로>
# 되살리기(문제가 생겼을 때): powershell -ExecutionPolicy Bypass -File scripts\restore.ps1
# 진행은 작은 창(scripts\progress-window.ps1)이 단계 목록으로 보여 주고, 검은 창은 숨긴다(자세한 기록은 창의 '자세한 기록').
#   진행 창을 열지 못하거나 -NoWindow 면 예전처럼 검은 창에 보여 준다.

param([string]$Zip, [switch]$Force, [switch]$NoWindow)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
# 다 되면 창을 저절로 닫는다(실패하면 Enter 를 기다린다)
$global:AutoCloseWindow = $true
$forward = @()
if ($Zip) { $forward += @("-Zip", "`"$Zip`"") }
if ($Force) { $forward += "-Force" }
if ($NoWindow) { $forward += "-NoWindow" }
$wantWindow = -not $NoWindow -and -not $env:CI -and [Environment]::UserInteractive
$global:RestartMinimized = $wantWindow
Restart-AsAdmin $PSCommandPath $forward
Set-Location $Root
$checked = $null
$linked = Test-Path (Join-Path $Root ".git")
$UiSteps = @(@("새 버전 확인", ""), @("새 버전 받기", "서버는 켜 둔 채"), @("백업", "서버를 잠깐 멈춥니다"), @("새 버전 적용", ""), @("다시 켜고 확인", ""))
$ui = $false
if ($wantWindow) {
  $ui = Start-ProgressWindow "update" "바꿀랑 업데이트" "새 버전으로 바꾸는 중입니다." $UiSteps
  if ($global:UiStatus) {
    $global:UiStatus.closeNote = "업데이트는 이 창을 닫아도 계속됩니다."
    $global:UiStatus.stuckNote = "'기록 열기'로 어디까지 했는지 확인하세요. 바꿀랑이 열리지 않으면 바탕화면 '바꿀랑 업데이트'를 다시 실행하세요."
  }
}

# GitHub 이 이 커밋의 실행 폴더를 다 만들 때까지 기다린다(runtime.json 을 못 읽었을 때 방금 올라온 버전이면, 최대 15분. 보통은 확인된 커밋으로 가므로 바로 돌려준다). runtime.json(맞지 않으면 마지막으로 읽은 것)을 돌려준다
function Wait-RuntimeManifest([string]$commit, $known = $null) {
  # 앞에서 이미 읽은 것이 이 커밋이면 다시 읽지 않는다
  if ($known -and $known.commit -eq $commit) { return $known }
  $m = Get-RuntimeManifest
  if ($m -and $m.commit -eq $commit) { return $m }
  $t = "$(cmd /c "git log -1 --format=%ct $commit 2>nul")".Trim()
  if ($t -notmatch '^\d+$' -or ([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - [long]$t) -gt 40 * 60) { return $m }
  Say "  새 버전을 준비하는 중입니다. 준비되면 바로 받습니다(보통 5~10분, 최대 15분 기다림)…"
  $until = (Get-Date).AddMinutes(15)
  while ((Get-Date) -lt $until) {
    Start-Sleep -Seconds 30
    $n = Get-RuntimeManifest
    if ($n) { $m = $n }
    if ($m -and $m.commit -eq $commit) { return $m }
    Write-Host "." -NoNewline
  }
  Write-Host ""
  return $m
}

# 서버를 멈췄는지(멈췄으면 실패해도 다시 켜고 끝낸다)
# 단계마다 걸린 시간: 기록에 남겨 느릴 때 어느 단계인지 알 수 있게 한다
$script:Laps = New-Object System.Collections.ArrayList
$script:LapName = $null
$script:LapWatch = [Diagnostics.Stopwatch]::StartNew()
$script:TotalWatch = [Diagnostics.Stopwatch]::StartNew()
function Lap([string]$name) {
  if ($script:LapName) { [void]$script:Laps.Add("$($script:LapName) $([math]::Round($script:LapWatch.Elapsed.TotalSeconds))초") }
  $script:LapName = $name
  $script:LapWatch.Restart()
}
function Format-Took {
  $s = [int][math]::Round($script:TotalWatch.Elapsed.TotalSeconds)
  if ($s -lt 60) { "${s}초" } else { "$([math]::Floor($s / 60))분 $($s % 60)초" }
}
function Write-Laps([string]$result) {
  Lap $null
  $line = "걸린 시간 $(Format-Took) ($($script:Laps -join ' · '))"
  Write-Host $line
  try { Add-Content -Path (Join-Path $LogDir "update.log") -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $result · $line" -Encoding UTF8 } catch { }
}

$script:ServerStopped = $false
function Fail([string]$msg, [string]$right = "멈춤") {
  Write-Laps "실패"
  if ($script:ServerStopped) {
    $script:ServerStopped = $false
    Remove-Item (Get-UpdateMark) -ErrorAction SilentlyContinue
    try {
      if (Repair-Runtime) { Say "실행 폴더를 지난번 것으로 되살렸습니다." Yellow }
      Start-AppServer
      if (Wait-AppReady 120) { $msg += "`n서버는 다시 켰습니다(지금 쓰던 버전으로 쓸 수 있습니다)." }
      else { Show-ServerLog; $msg += "`n서버를 다시 켰지만 아직 열리지 않습니다. PC를 다시 켜 보고, 그래도 안 되면 위의 기록을 관리하는 분께 보여 주세요." }
    } catch { $msg += "`n서버를 다시 켜지 못했습니다($($_.Exception.Message)). PC를 다시 켜 주세요." }
  }
  if ($global:UiStatus) {
    # 진행 창에 알린다(창이 없어졌으면 아래에서 검은 창으로)
    $sub = if ($right -eq "되돌림") { "옛 버전으로 되돌렸습니다." } else { "업데이트하지 못했습니다." }
    if (Complete-UiFailure $msg $sub $right) { [Environment]::Exit(1) }
  }
  Say $msg Red; Read-Host "Enter를 누르면 창이 닫힙니다" | Out-Null; [Environment]::Exit(1)
}
# 예상하지 못한 오류도 창이 바로 닫히지 않게 문구를 보여 주고 기다린다
trap { Fail "업데이트 중 문제가 생겼습니다: $($_.Exception.Message)" }

# ZIP 방식이면 먼저 쓸 ZIP 을 찾고 확인을 받는다(백업 전에: 없으면 아무것도 하지 않는다)
if (-not $linked) {
  if (-not $Zip) {
    $places = @((Join-Path $env:USERPROFILE "Downloads"), $Root)
    $found = $places | Where-Object { Test-Path $_ } | ForEach-Object { Get-ChildItem $_ -Filter "*.zip" -File -ErrorAction SilentlyContinue } |
      Where-Object { $_.Name -match "baggulrang|바꿀랑|timetable" } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $found) {
      Fail "새 버전 ZIP 파일을 찾지 못했습니다.`n이 폴더는 GitHub에 연결돼 있지 않아 ZIP 파일로 업데이트합니다.`n새 버전 ZIP 파일(이름에 baggulrang이 들어간 것)을 '다운로드' 폴더에 넣은 뒤 다시 실행하세요.`n(GitHub에 연결하려면 '설치.cmd'를 다시 실행하세요. 자료는 그대로입니다)"
    }
    $Zip = $found.FullName
  }
  if (-not (Test-Path $Zip)) { Fail "ZIP 파일을 찾을 수 없습니다: $Zip" }
  $zi = Get-Item $Zip
  Say "이 ZIP 파일로 업데이트합니다: $($zi.Name)  ($($zi.LastWriteTime))"
  # 묻는 동안에는 아직 시작하지 않았음을 보인다
  if ($global:UiStatus) { $global:UiStatus.sub = "ZIP 파일을 확인하는 중입니다." }
  $r = Ask-Ui @{ title = "이 ZIP 파일로 업데이트할까요?"; info = @(@("ZIP 파일", "$($zi.Name)"), @("만든 때", "$($zi.LastWriteTime)"), @("있는 곳", "$($zi.DirectoryName)"))
    buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "yes"; label = "업데이트하기"; primary = $true }) }
  $answer = if ($r) { if ($r.button -eq "yes") { "예" } else { "" } } else { Read-Host "계속하려면 예 를 입력하세요" }
  if ($answer -ne "예") {
    if (Complete-ProgressWindow "done" "멈췄습니다." "업데이트하지 않았습니다." "아무것도 바뀌지 않았습니다." -autoClose 5) { [Environment]::Exit(0) }
    Say "멈췄습니다. 아무것도 바뀌지 않았습니다."; Start-Sleep -Seconds 3; [Environment]::Exit(0)
  }
  if ($global:UiStatus) { $global:UiStatus.sub = "새 버전으로 바꾸는 중입니다."; Write-UiStatus }
}

# 자료(DB) 파일이 없을 때: 쓰던 PC 에서 없어졌으면 되살리기를, 설치한 적이 없으면 설치를 안내한다
if (-not (Test-Path $DbFile)) {
  if (Get-KnownDbFile) {
    Fail "자료 파일(DB)이 없습니다: $DbFile`n지난번에는 $(Get-KnownDbFile)를 썼습니다. 자료 폴더가 옮겨졌거나 지워졌을 수 있습니다.`n프로젝트 폴더의 '설치.cmd'를 실행하면 가장 최근 백업(또는 USB의 '바꿀랑 백업' 폴더 파일)으로 되살릴 수 있습니다."
  }
  Fail "아직 설치되지 않았습니다.`n프로젝트 폴더의 '설치.cmd'를 실행하세요."
}

# 지난 업데이트가 바꿔 끼우다 멈춰 실행 폴더가 없으면 먼저 되살린다(백업에 실행 폴더가 필요하다)
Remove-Item (Get-UpdateMark) -ErrorAction SilentlyContinue
try { if (Repair-Runtime) { Say "실행 폴더가 없어 지난번 것으로 되살렸습니다." Yellow; Start-AppServer } } catch { Fail "실행 폴더를 되살리지 못했습니다: $($_.Exception.Message)`n설치.cmd를 다시 실행하세요(자료는 그대로입니다)." }

# 예전 이름(timetable)으로 설치된 PC 면 바꿀랑 이름으로 옮긴다(자료 폴더 · DB · 작업 스케줄러 · 방화벽 규칙)
$null = Move-OldNames

Lap "확인"
Say "▶ 새 버전 확인" Cyan
Set-UiStep 1 "새 버전이 있는지 알아보는 중입니다."
if ($linked) {
  git fetch -q origin master
  if ($LASTEXITCODE -ne 0) { Fail "새 버전을 받지 못했습니다. 인터넷 연결을 확인하세요." }
  # 보통은 이어진 새 버전이라 그대로 앞으로 감는다. 저장소 기록을 새로 정리한 뒤라 이어지지 않으면
  # 받은 새 버전으로 바꿔 끼운다(.env · 설치 결과.txt · runtime · backups 는 git 이 다루지 않아 그대로, 데이터는 C:\BaggulrangData)
  # (PowerShell 5.1 은 git 의 오류 출력을 오류로 바꿔 멈추므로 cmd 로 돌리고 결과 번호만 본다)
  $latest = "$(cmd /c "git rev-parse origin/master 2>nul")".Trim()
  if ($latest -notmatch '^[0-9a-f]{40}$') { Fail "받은 새 버전을 확인하지 못했습니다. 인터넷 연결을 확인하세요." }
  # GitHub 이 만들어 켜지는 것까지 확인한 버전(runtime.json 의 커밋)까지만 간다(10차 점검 AE13).
  # 방금 올라와 아직 확인 중이거나 만들기가 실패한 버전은 건너뛰고, 다음 업데이트 때 확인된 뒤 받는다.
  # runtime.json 을 못 읽거나, 그 커밋이 받은 기록에 없거나, 지금 코드가 이미 그보다 새것이면 예전처럼 한다
  $checked = Get-RuntimeManifest
  if ($checked -and "$($checked.commit)" -match '^[0-9a-f]{40}$' -and $checked.commit -ne $latest) {
    cmd /c "git merge-base --is-ancestor $($checked.commit) origin/master >nul 2>&1"
    if ($LASTEXITCODE -eq 0) {
      $head = "$(cmd /c "git rev-parse HEAD 2>nul")".Trim()
      cmd /c "git merge-base --is-ancestor $($checked.commit) $head >nul 2>&1"
      $headNewer = ($LASTEXITCODE -eq 0 -and $head -ne $checked.commit)
      if (-not $headNewer) {
        Say "  최신 버전($($latest.Substring(0, 7)))은 아직 검사 중이라, 검사를 마친 버전($($checked.commit.Substring(0, 7)))으로 업데이트합니다." Yellow
        $latest = "$($checked.commit)"
      } elseif ($head -match '^[0-9a-f]{40}$') {
        $latest = $head
      }
    }
  }
  # 코드도 실행 폴더도 이미 최신이면 바꿀 것이 없다(서버를 멈추지 않는다). 바로가기 주소만 지금 것으로 맞춘다
  if (-not $Force -and $latest -eq (Get-CodeCommit) -and $latest -eq (Get-RuntimeCommit)) {
    # 바꿀 것이 없어도 예전처럼 백업은 하나 만든다(서버는 켜 둔 채)
    Say "▶ 백업" Cyan
    Set-UiStepState 2 "skip" "필요 없음"
    Set-UiStep 3 "백업 파일을 만드는 중입니다(서버는 켜 둔 채)."
    if (-not (Backup-WithRuntimes @($RuntimeDir) @("--prune", "--usb"))) { Fail "백업하지 못했습니다. 위의 문구를 관리하는 분께 보여 주세요(프로그램은 이미 최신 버전입니다)." }
    try { Write-DesktopShortcuts } catch { }
    Say "이미 최신 버전입니다($($latest.Substring(0, 7))). 바꾼 것이 없습니다." Green
    if ($global:UiStatus) { Set-UiStepState 4 "skip" "필요 없음"; Set-UiStepState 5 "skip" "필요 없음" }
    if (Complete-ProgressWindow "done" "바꿀 것이 없었습니다." "이미 최신 버전입니다." "버전 $($latest.Substring(0, 7)) · 백업은 하나 만들어 두었습니다." -autoClose 5) { [Environment]::Exit(0) }
    Say "5초 뒤 이 창은 저절로 닫힙니다." Gray
    Start-Sleep -Seconds 5
    [Environment]::Exit(0)
  }
  cmd /c "git merge -q --ff-only $latest >nul 2>&1"
  if ($LASTEXITCODE -ne 0) {
    Say "  새 버전으로 바꿉니다(자료와 설정은 그대로)." Yellow
    git checkout -q -f -B master $latest
    if ($LASTEXITCODE -ne 0) { Fail "새 버전으로 바꾸지 못했습니다." }
  }
  Say "  새 버전: $($latest.Substring(0, 7))" Green
} else {
  # ZIP 을 임시 폴더에 풀고, 그 안의 프로젝트 폴더(scripts\install.ps1 과 package.json 이 있는 곳)를 이 폴더에 덮어쓴다
  $tmp = Join-Path $env:TEMP ("baggulrang-update-" + (Get-Date -Format "yyyyMMddHHmmss"))
  try {
    Expand-Archive -Path $Zip -DestinationPath $tmp -Force
    $src = Get-ChildItem $tmp -Recurse -Filter "install.ps1" -File | Where-Object { $_.Directory.Name -eq "scripts" -and (Test-Path (Join-Path $_.Directory.Parent.FullName "package.json")) } |
      Sort-Object { $_.FullName.Length } | Select-Object -First 1
    if (-not $src) { Fail "이 ZIP은 시간표 프로그램 파일이 아닙니다. 아무것도 바꾸지 않았습니다." }
    $srcRoot = $src.Directory.Parent.FullName
    robocopy $srcRoot $Root /E /NFL /NDL /NJH /NJS /NP /XF ".env" "설치 결과.txt" /XD "backups" ".git" "node_modules" "runtime" "runtime.new" "runtime.old" "runtime.git" "data" | Out-Null
    if ($LASTEXITCODE -ge 8) { Fail "새 파일을 덮어쓰지 못했습니다(robocopy $LASTEXITCODE)." }
    Say "  새 버전 파일을 덮어썼습니다." Green
  } finally {
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  }
}

Lap "받기"
Say "▶ 새 버전 받기(서버는 켜 둔 채)" Cyan
Set-UiStep 2 "새 버전을 받는 중입니다. 그동안 바꿀랑은 그대로 쓸 수 있습니다."
$commit = Get-CodeCommit
try {
  $manifest = if ($linked -and $commit) { Wait-RuntimeManifest $commit $checked } else { $null }
  Get-Runtime $commit $manifest
} catch { Fail "$($_.Exception.Message)`n지금 쓰던 버전은 그대로 켜져 있습니다." }

$newRuntime = Join-Path $Root "runtime.new"
# 새 버전이 DB 구조를 바꾸는지(새 버전이 열리지 않아 되돌릴 때 DB 도 되돌릴지 정한다)
$schemaChanged = Test-MigrationsDiffer $RuntimeDir $newRuntime

Lap "백업"
Say "▶ 백업(서버를 잠깐 멈춥니다)" Cyan
Set-UiStep 3 "백업 파일을 만드는 중입니다. 잠깐 바꿀랑에 들어갈 수 없습니다."
# 바꿔 끼우는 동안 서버 지킴이 · 자동 백업이 끼어들지 않게 표시해 두고, 이제부터 실패하면 서버를 다시 켜고 끝낸다
Set-Content -Path (Get-UpdateMark) -Value (Get-Date -Format "yyyy-MM-dd HH:mm:ss") -Encoding UTF8
$script:ServerStopped = $true
Stop-AppServer
# 지금 실행 폴더의 백업 프로그램으로, 안 되면 새로 받은 버전의 것으로(USB 복사 · 오래된 백업 정리는 서버를 오래 멈추지 않게 다음 자동 백업에 맡긴다)
$backupFile = Backup-WithRuntimes @($RuntimeDir, $newRuntime)
if (-not $backupFile) { Fail "백업이 안 되어 업데이트를 멈췄습니다. 아무것도 바꾸지 않았습니다. 위의 문구를 관리하는 분께 보여 주세요." }

Lap "적용"
Say "▶ 새 버전 적용" Cyan
Set-UiStep 4 "새 버전을 적용하는 중입니다."
try { Switch-Runtime } catch { Fail "새 버전을 적용하지 못했습니다: $($_.Exception.Message)" }
# 서버·백업 작업 등록을 지금 방식으로 맞춘다
try { & (Join-Path $PSScriptRoot "server-task.ps1") } catch { Say "서버 작업을 새로 등록하지 못했습니다(지금 등록된 것으로 켭니다): $($_.Exception.Message)" Yellow }
try { & (Join-Path $PSScriptRoot "backup-task.ps1") } catch { Say "자동 백업 시간을 새로 등록하지 못했습니다(설치.cmd를 다시 실행하면 등록됩니다)." Yellow }
# HTTPS 를 켜 둔 PC 면 새 Caddyfile 을 검사해 적용하고 작업 등록을 맞춘다(검사에 실패하면 예전 설정 그대로)
try { & (Join-Path $PSScriptRoot "https.ps1") -Refresh } catch { Say "HTTPS 설정을 새로 맞추지 못했습니다(예전 설정으로 계속 켜 둡니다): $($_.Exception.Message)" Yellow }
Remove-Item (Get-UpdateMark) -ErrorAction SilentlyContinue
Lap "켜기"
Set-UiStep 5 "새 버전을 켜는 중입니다(보통 1분 안팎)."
Start-AppServer
if (-not (Wait-AppReady 180)) {
  Show-ServerLog
  Say "새 버전이 열리지 않아 옛 버전으로 되돌립니다…" Yellow
  Stop-AppServer
  $undone = $false
  try { $undone = Undo-SwitchRuntime } catch { Say $_.Exception.Message Yellow }
  $dbNote = ""
  if ($undone) {
    if ($schemaChanged) {
      # 새 버전이 DB 구조를 바꿨을 수 있다: 옛 프로그램에 맞게 DB 도 업데이트 직전 백업으로 되돌린다(되돌리기 전 것은 보관)
      Set-Content -Path (Get-UpdateMark) -Value (Get-Date -Format "yyyy-MM-dd HH:mm:ss") -Encoding UTF8
      try {
        $aside = Restore-DbBeforeUpdate $backupFile
        $dbNote = "`n새 버전이 자료 구조를 바꾸는 버전이라, 자료도 업데이트 직전 백업으로 되돌렸습니다.`n되돌리기 전 자료는 ${aside}에 보관했습니다(업데이트하는 몇 분 사이에 넣은 교체가 있다면 관리하는 분께 이 폴더를 알려 주세요)."
      } catch {
        $dbNote = "`n자료는 업데이트 직전 상태로 되돌리지 못했습니다($($_.Exception.Message)).`n업데이트 직전 백업: $backupFile"
      }
      Remove-Item (Get-UpdateMark) -ErrorAction SilentlyContinue
    }
    Start-AppServer
    if (Wait-AppReady 120) { $script:ServerStopped = $false; Fail "새 버전이 열리지 않아 옛 버전으로 되돌렸습니다.`n지금은 예전처럼 쓸 수 있습니다. 위의 기록을 관리하는 분께 보여 주세요.$dbNote" "되돌림" }
  }
  Fail "바꿀랑이 열리지 않습니다. 위의 기록을 관리하는 분께 보여 주세요. 자료는 백업($BackupDir)에 있습니다.$dbNote"
}
$script:ServerStopped = $false
# 바탕화면 바로가기도 새 이름·아이콘으로(이름이 바뀐 버전에서 넘어올 때)
try { Write-DesktopShortcuts } catch { Say "바탕화면 바로가기를 새로 만들지 못했습니다(앱은 정상입니다): $($_.Exception.Message)" Yellow }
Write-Laps "업데이트 $("$commit".PadRight(7).Substring(0, 7))"
Say "업데이트했습니다. 브라우저에서 ${Url}을 확인하세요." Green
if ($global:UiStatus) {
  $teacher = try { Get-TeacherUrl } catch { $null }
  if (Complete-ProgressWindow "done" "새 버전으로 바꿨습니다." "업데이트를 마쳤습니다." "걸린 시간 $(Format-Took)" "$teacher" "$Url/" -autoClose 10) { [Environment]::Exit(0) }
}
Say "5초 뒤 이 창은 저절로 닫힙니다." Gray
Start-Sleep -Seconds 5
[Environment]::Exit(0)
