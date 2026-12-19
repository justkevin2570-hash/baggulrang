# 학교 PC 원클릭 설치(Docker 없이): 점검 → Node.js·Git 설치 → 앱 만들기 → (예전 Docker 판이면 데이터 옮기기)
#   → 서버 등록(PC 를 켜면 저절로) → 관리자 계정 → 방화벽·절전·자동 백업·바탕화면 바로가기 → 선생님들께 안내할 주소
# 실행: 프로젝트 폴더의 '설치.cmd' 더블클릭(관리자 권한을 묻습니다)
# 먼저 이 PC 를 점검하고, 통과하면 설치할 곳을 보여 주고 '예' 를 입력해야 설치한다(아니면 점검만 하고 끝)
# 점검만(설치는 하지 않음): powershell -ExecutionPolicy Bypass -File scripts\install.ps1 -CheckOnly
# 여러 번 실행해도 됩니다. 이미 된 단계는 건너뜁니다.
#
# 자리: 프로그램은 C:\Baggulrang(이미 설치된 PC 는 그 폴더), 데이터(DB·백업·기록)는 C:\BaggulrangData(동기화 폴더 밖 고정 자리)
#   예전 이름(C:\TimetableData · 작업 'timetable …')으로 설치된 PC 는 설치할 때 바꿀랑 이름으로 옮긴다.
#   받은 ZIP 을 어디에 풀든(다운로드 폴더 등) 이 폴더의 파일을 그 자리로 복사한 뒤 거기서 설치를 이어 간다.
#   그 뒤 받은 폴더는 지워도 된다. (-From: 그렇게 복사해 온 원래 폴더. 설치가 저절로 넘긴다)

# 진행은 작은 창(scripts\progress-window.ps1)이 단계 목록으로 보여 주고 묻는 것도 그 창에서 받는다(검은 창은 숨김).
#   진행 창을 열지 못하거나 -NoWindow 면 예전처럼 검은 창에서 묻는다.

param([switch]$CheckOnly, [string]$From, [switch]$NoWindow)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
Set-Location $Root
$RepoUrl = "https://github.com/justkevin2570-hash/baggulrang.git"

function Step([string]$msg) { Write-Host ""; Write-Host "▶ $msg" -ForegroundColor Cyan }
function Stop-Install([string]$msg) {
  if ($global:UiStatus -and (Complete-UiFailure $msg "설치를 멈췄습니다.")) { exit 1 }
  Write-Host ""
  Write-Host "설치를 멈췄습니다." -ForegroundColor Red
  Write-Host $msg -ForegroundColor Red
  Write-Host ""
  Read-Host "Enter를 누르면 창이 닫힙니다" | Out-Null
  exit 1
}
function Has([string]$cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Node-Major {
  $n = Find-Node
  if (-not $n) { return 0 }
  $v = (& $n --version) -replace '^v', ''
  return [int]($v.Split(".")[0])
}

$wantWindow = -not $NoWindow -and -not $env:CI -and [Environment]::UserInteractive

# ── 관리자 권한으로 다시 실행 ──
if (-not (Test-IsAdmin) -and -not $CheckOnly) {
  $a = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
  if ($NoWindow) { $a += "-NoWindow" }
  # 진행 창을 쓰면 관리자 검은 창은 작업 표시줄로 연다(진행 창이 뜨면 숨김)
  Start-Process powershell.exe -Verb RunAs -WindowStyle $(if ($wantWindow) { "Minimized" } else { "Normal" }) -ArgumentList $a
  exit 0
}

# ── 진행 창 ──
$InstSteps = @(@("이 PC 점검", ""), @("필요한 프로그램", "Node.js · Git"), @("앱 받기", ""), @("자료 준비", ""), @("서버 켜기", "PC 를 켜면 저절로"), @("관리자 계정", ""), @("마무리", "방화벽 · 자동 백업 · 바로가기"))
if ($wantWindow) {
  $ui = Start-ProgressWindow "install" $(if ($CheckOnly) { "바꿀랑 설치 점검" } else { "바꿀랑 설치" }) "이 PC 를 점검하는 중입니다." $InstSteps
  if ($global:UiStatus) {
    $global:UiStatus.closeNote = "설치는 이 창을 닫아도 계속됩니다."
    $global:UiStatus.stuckNote = "'기록 열기'로 어디까지 했는지 확인하세요. 설치.cmd 를 다시 실행하면 이미 된 단계는 건너뛰고 이어서 설치합니다."
  }
}

# ── 설치할 자리 ──
# 이미 설치된 PC 는 그 폴더, 처음이면 C:\Baggulrang. 받은 폴더(다운로드 등)에서 실행했으면 점검 · 확인을 마친 뒤 그 자리로 복사하고 거기서 이어 간다
$here = [IO.Path]::GetFullPath($Root).TrimEnd('\')
$installed = Get-InstalledFolder
$target = if ($installed) { $installed } else { $DefaultRoot }
$nodeMajor = Node-Major

# 받은 폴더에서 복사해 온 뒤(-From): C:\Baggulrang 안에 풀었던 폴더는 앱을 만들 때 함께 읽혀 문제를 일으키므로 먼저 지운다
if ($From -and $From.StartsWith("$here\", [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $From)) {
  cmd /c "rd /s /q `"\\?\$From`" >nul 2>&1" | Out-Null
  if (Test-Path -LiteralPath $From) { Stop-Install "$From 폴더를 지우지 못했습니다. 그 폴더를 열어 둔 창을 닫고 손으로 지운 뒤, $here 의 설치.cmd 를 실행하세요." }
  $From = $null
  $resumed = $true
} else { $resumed = [bool]$From }

Clear-Host
Say "==============================================" Cyan
Say "  바꿀랑 (시간표 · 수업교체)  학교 PC 설치" Cyan
if ($CheckOnly) { Say "  (점검만 합니다. 아무것도 설치하지 않습니다)" Cyan }
Say "==============================================" Cyan

# 점검과 '설치할까요?' 는 처음 한 번만(받은 폴더에서 복사해 와 이어 갈 때는 건너뜀)
if (-not $resumed) {
  # ── 1. 이 PC 에서 돌아갈 수 있는지 ──
  Step "1. 이 PC 점검"
  Set-UiStep 1 "이 PC 를 점검하는 중입니다."
  $problems = @()
  $build = [int](Get-CimInstance Win32_OperatingSystem).BuildNumber
  if ($build -lt 17763) { $problems += "Windows 버전이 낮습니다(빌드 $build). Windows 10 1809 이상이나 Windows 11 이 필요합니다." }
  else { Say "  Windows 빌드 $build : 통과" Green }
  if (-not [Environment]::Is64BitOperatingSystem) { $problems += "64비트 Windows 가 필요합니다." }

  $cs = Get-CimInstance Win32_ComputerSystem
  $ramGB = [math]::Round($cs.TotalPhysicalMemory / 1GB)
  if ($ramGB -lt 2) { $problems += "메모리가 ${ramGB}GB 입니다. 2GB 이상(4GB 권장)이 필요합니다." }
  else { Say "  메모리 ${ramGB}GB : 통과" Green }

  $drive = Get-PSDrive -Name ($target.Substring(0, 1))
  $freeGB = [math]::Round($drive.Free / 1GB, 1)
  $cFreeGB = [math]::Round((Get-PSDrive -Name C).Free / 1GB, 1)
  if ($freeGB -lt 3) { $problems += "$($drive.Name): 드라이브 남은 공간이 ${freeGB}GB 입니다. 3GB 이상 필요합니다(앱 만들 때 쓰는 부품)." }
  else { Say "  남은 공간 ($($drive.Name):) ${freeGB}GB : 통과" Green }
  if ($cFreeGB -lt 1) { $problems += "C: 드라이브 남은 공간이 ${cFreeGB}GB 뿐입니다. 1GB 이상 비워 주세요(데이터는 $DataDir 에 둡니다)." }

  if (Test-SyncedPath $target) { Say "  설치할 폴더가 OneDrive 같은 동기화 폴더 안에 있습니다. 프로그램은 괜찮지만, 데이터는 동기화되지 않는 $DataDir 에 둡니다." Yellow }

  if (-not (Has "winget") -and ($nodeMajor -lt 20 -or -not (Has "git"))) { $problems += "프로그램 자동 설치 도구(winget)가 없습니다. Microsoft Store 에서 '앱 설치 관리자(App Installer)'를 설치한 뒤 다시 실행하세요." }
  else { Say "  자동 설치 도구 : 통과" Green }

  try {
    $null = Invoke-WebRequest -Uri "https://registry.npmjs.org" -UseBasicParsing -TimeoutSec 10 -Method Head
    Say "  인터넷 연결 : 통과" Green
  } catch { $problems += "인터넷(registry.npmjs.org)에 연결되지 않습니다. 인터넷망 PC 인지 확인하세요(앱을 만들 때 부품을 받습니다. 데이터는 밖으로 보내지 않습니다)." }

  if ($problems.Count) {
    if ($global:UiStatus -and (Complete-UiFailure ("이 PC 에서는 아직 설치할 수 없습니다.`n" + (($problems | ForEach-Object { "· $_" }) -join "`n")) "설치할 수 없습니다." "통과 못 함")) { exit 1 }
    Say ""
    Say "이 PC 에서는 아직 설치할 수 없습니다:" Red
    foreach ($p in $problems) { Say "  · $p" Red }
    Read-Host "`nEnter를 누르면 창이 닫힙니다" | Out-Null
    exit 1
  }
  if ($CheckOnly) {
    if (Complete-ProgressWindow "done" "점검을 마쳤습니다." "이 PC 에서 설치할 수 있습니다." "설치하려면 '설치.cmd'를 더블클릭하세요.") { exit 0 }
    Say ""
    Say "이 PC 에서 설치할 수 있습니다. 설치하려면 '설치.cmd'를 더블클릭하세요." Green
    Read-Host "`nEnter를 누르면 창이 닫힙니다" | Out-Null
    exit 0
  }

  Say ""
  Say "점검을 통과했습니다." Green
  if ($installed) { Say "설치할 곳: $target  (이미 설치된 폴더를 새 버전으로 바꿉니다. 설정 · 자료는 그대로)" }
  else { Say "설치할 곳: $target" }
  Say "자료(DB · 백업)는 $DataDir 에 둡니다." Gray
  $summary = "Windows 빌드 $build · 메모리 ${ramGB}GB · 남은 공간 ${freeGB}GB · 인터넷 연결 모두 통과"
  if (Test-SyncedPath $target) { $summary += "`n설치할 폴더가 OneDrive 같은 동기화 폴더 안에 있습니다. 데이터는 동기화되지 않는 $DataDir 에 둡니다." }
  $r = Ask-Ui @{ title = "점검을 통과했습니다. 설치할까요?"; body = $summary
    info = @(@("설치할 곳", $(if ($installed) { "$target  (이미 설치된 폴더를 새 버전으로 바꿉니다. 설정 · 자료는 그대로)" } else { $target })), @("자료(DB · 백업)", $DataDir), @("걸리는 시간", "보통 5분 안팎"))
    buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "yes"; label = "설치하기"; primary = $true }) }
  $go = if ($r) { if ($r.button -eq "yes") { "예" } else { "" } } else { Read-Host "설치하려면 예 를 입력하세요(다른 것을 입력하면 점검만 하고 끝냅니다)" }
  if ($go -ne "예") {
    if (Complete-ProgressWindow "done" "설치하지 않았습니다." "설치하지 않았습니다." "아무것도 바뀌지 않았습니다." -autoClose 5) { exit 0 }
    Say "설치하지 않았습니다. 아무것도 바뀌지 않았습니다."
    Read-Host "`nEnter를 누르면 창이 닫힙니다" | Out-Null
    exit 0
  }

  # 받은 폴더에서 실행했으면 설치할 자리로 복사하고 거기서 이어 간다
  if ($target -ine $here) {
    # C:\Baggulrang 안에 풀어 한 단계 아래 폴더(C:\Baggulrang\baggulrang)에서 실행한 경우: 그 폴더는 이어 갈 때 지운다
    $nested = $here.StartsWith("$target\", [StringComparison]::OrdinalIgnoreCase)
    if ((Test-Path -LiteralPath $target) -and -not (Test-AppFolder $target)) {
      # 알림\ 은 이 PC 에 깐 바꿀랑 알림(PC 알림 프로그램)이라 함께 두어도 된다
      $others = @(Get-ChildItem -LiteralPath $target -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne "알림" } | Where-Object { -not ($nested -and ($here -ieq $_.FullName -or $here.StartsWith("$($_.FullName)\", [StringComparison]::OrdinalIgnoreCase))) })
      if ($others) { Stop-Install "$target 에 다른 파일이 들어 있어 설치하지 않았습니다. 그 폴더를 비우거나 이름을 바꾼 뒤 설치.cmd 를 다시 실행하세요." }
    }
    Step "$target 에 프로그램 복사"
    Set-UiStep 2 "설치할 곳($target)으로 프로그램을 옮기는 중입니다."
    Say "  받은 폴더: $here" Gray
    New-Item -ItemType Directory -Force $target | Out-Null
    robocopy $here $target /E /NFL /NDL /NJH /NJS /NP /XF ".env" "설치 결과.txt" /XD "backups" ".git" "node_modules" "runtime" "runtime.new" "runtime.old" "data" "$here\.next" | Out-Null
    if ($LASTEXITCODE -ge 8) { Stop-Install "$target 에 파일을 복사하지 못했습니다(robocopy $LASTEXITCODE)." }
    # 설정(.env)은 덮어쓰지 않지만, 그 자리에 아직 없으면 가져간다(예전 Docker 판 폴더의 HTTPS 주소 등)
    if ((Test-Path -LiteralPath (Join-Path $here ".env")) -and -not (Test-Path -LiteralPath (Join-Path $target ".env"))) { Copy-Item -LiteralPath (Join-Path $here ".env") (Join-Path $target ".env") }
    Say "  복사했습니다." Green
    # 받은 폴더를 지울 수 있게 그 안에 머물지 않는다
    Set-Location $env:TEMP
    # 같은 창(진행 창)에서 이어 간다: 진행 창 상태는 그대로 넘어간다
    if ($NoWindow) { & (Join-Path $target "scripts\install.ps1") -From $here -NoWindow } else { & (Join-Path $target "scripts\install.ps1") -From $here }
    exit $LASTEXITCODE
  }
}

# 예전 이름(timetable)으로 설치된 PC 면 바꿀랑 이름으로 옮긴다(자료 폴더 · DB · 작업 스케줄러 · 방화벽 규칙)
$null = Move-OldNames

# ── 2. Node.js·Git 설치 ──
Step "2. 필요한 프로그램 설치"
Set-UiStep 2 "필요한 프로그램(Node.js · Git)을 확인하는 중입니다."
if ($nodeMajor -lt 20) {
  Say "  Node.js(LTS) 설치 중…"
  winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
  Refresh-Path
  if ((Node-Major) -lt 20) { Stop-Install "Node.js 를 설치하지 못했습니다. https://nodejs.org 에서 LTS 버전을 직접 설치한 뒤 다시 실행하세요." }
}
Say "  Node.js $(& (Find-Node) --version) : 있음" Green
if (-not (Has "git")) {
  Say "  Git 설치 중…(업데이트 받을 때 씁니다)"
  winget install --id Git.Git -e --silent --accept-package-agreements --accept-source-agreements | Out-Host
  Refresh-Path
  if (-not (Has "git")) { Say "  Git 을 설치하지 못했습니다. 업데이트는 ZIP 파일로 할 수 있습니다." Yellow }
} else { Say "  Git : 이미 있음" Green }

# ── 3. 데이터 폴더·설정 파일 ──
Step "3. 데이터 폴더 · 설정 파일"
Set-UiStep 3 "자료 폴더와 설정 파일을 준비하는 중입니다."
try { Initialize-DataDir } catch { Stop-Install $_.Exception.Message }
Say "  데이터 폴더: $DataDir (DB·백업·기록)" Green
$envFile = Join-Path $Root ".env"
if (-not (Test-Path $envFile)) {
  $text = (Get-Content (Join-Path $Root ".env.example") -Raw -Encoding UTF8) -replace "(?m)^INSECURE_COOKIES=.*$", "INSECURE_COOKIES=1"
  [IO.File]::WriteAllText($envFile, $text, (New-Object Text.UTF8Encoding($false)))
  Say "  .env 를 만들었습니다." Green
} else { Say "  .env : 이미 있음(그대로 씁니다)" Green }

# ── 4. 앱 만들기 ──
Step "4. 앱 받기(GitHub 이 만들어 둔 것을 받습니다. 받지 못하면 이 PC 에서 직접 만들어 5~10분)"
if ($global:UiStatus) { $global:UiStatus.detail = "앱을 받는 중입니다(보통 1~2분. 받지 못하면 이 PC 에서 직접 만들어 5~10분)."; Write-UiStatus }
try { Get-Runtime (Get-CodeCommit) } catch { Stop-Install $_.Exception.Message }

# ── 5. 자료 파일이 없어졌을 때(쓰던 PC): 빈 시간표로 새로 시작하지 않고 백업에서 되살린다 ──
$restoredFrom = $null
if (-not (Test-Path $DbFile) -and (Get-KnownDbFile)) {
  Step "5. 자료 파일 되살리기"
  Set-UiStep 4 "되살릴 백업을 찾는 중입니다."
  Say "  이 PC 에서 쓰던 자료 파일(DB)이 없습니다: $DbFile" Red
  Say "  (지난번에는 $(Get-KnownDbFile) 를 썼습니다. 자료 폴더 이름이나 드라이브가 바뀌었다면 이 창을 닫고 먼저 제자리로 돌려 두세요)" Yellow
  # 되살릴 후보: 자료 폴더의 가장 최근 백업, 그리고 꽂혀 있는 USB 의 '바꿀랑 백업' 폴더
  # 망가진 백업(도중에 끊긴 것 등)은 검사해서 건너뛰고 가장 최근의 온전한 것을 고른다(AE13)
  $cands = @(Get-ChildItem $BackupDir -Filter "*.db" -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(baggulrang|timetable)-' })
  foreach ($d in [IO.DriveInfo]::GetDrives()) {
    if (-not $d.IsReady) { continue }
    $f = Join-Path $d.RootDirectory.FullName "바꿀랑 백업"
    $cands += @(Get-ChildItem $f -Filter "baggulrang-*.db" -ErrorAction SilentlyContinue)
  }
  $pick = Find-GoodBackup @($cands | Sort-Object LastWriteTime -Descending)
  $known = "지난번에는 $(Get-KnownDbFile) 를 썼습니다. 자료 폴더 이름이나 드라이브가 바뀌었다면 멈추고 먼저 제자리로 돌려 두세요."
  if ($pick) {
    Say "  가장 최근 백업: $($pick.FullName)  ($($pick.LastWriteTime))"
    $r = Ask-Ui @{ title = "이 PC 에서 쓰던 자료 파일이 없습니다."; body = "찾은 백업 가운데 가장 최근의 온전한 것으로 되살릴 수 있습니다.`n$known"
      info = @(@("백업 파일", $pick.Name), @("만든 때", "$($pick.LastWriteTime)"), @("있는 곳", $pick.DirectoryName))
      buttons = @(@{ id = "stop"; label = "멈추기" }, @{ id = "new"; label = "빈 시간표로 새로 시작" }, @{ id = "restore"; label = "이 백업으로 되살리기"; primary = $true }) }
    $a = if ($r) { @{ restore = "예"; new = "새로" }[$r.button] } else { Read-Host "  이 백업으로 되살릴까요? (예 = 되살리기 / 새로 = 빈 시간표로 새로 시작 / 그 밖 = 멈춤)" }
  } else {
    Say "  백업 파일을 찾지 못했습니다($BackupDir, USB 의 '바꿀랑 백업' 폴더)." Yellow
    $r = Ask-Ui @{ title = "이 PC 에서 쓰던 자료 파일이 없고, 백업도 찾지 못했습니다."; body = "$BackupDir 와 USB 의 '바꿀랑 백업' 폴더를 찾아봤습니다. USB 를 꽂고 설치.cmd 를 다시 실행해도 됩니다.`n$known"
      buttons = @(@{ id = "new"; label = "빈 시간표로 새로 시작" }, @{ id = "stop"; label = "멈추기"; primary = $true }) }
    $a = if ($r) { @{ new = "새로" }[$r.button] } else { Read-Host "  빈 시간표로 새로 시작할까요? (새로 = 새로 시작 / 그 밖 = 멈춤. USB 를 꽂고 다시 실행해도 됩니다)" }
  }
  if ($pick -and $a -eq "예") {
    Stop-AppServer
    Remove-Item "$DbFile-wal", "$DbFile-shm" -ErrorAction SilentlyContinue
    Copy-Item -LiteralPath $pick.FullName "$DbFile.tmp" -Force
    Move-Item "$DbFile.tmp" $DbFile -Force
    $restoredFrom = $pick.FullName
    Say "  되살렸습니다: $($pick.Name)" Green
  } elseif ($a -eq "새로") {
    Set-KnownDbFile ""
    Say "  빈 시간표로 새로 시작합니다." Yellow
  } else {
    Stop-Install "멈췄습니다. 아무것도 바뀌지 않았습니다. 자료 폴더를 확인하거나 USB 를 꽂은 뒤 설치.cmd 를 다시 실행하세요."
  }
}

# ── 5. 예전 Docker 판 데이터 ──
$docker = $null
if (-not (Test-Path $DbFile) -and -not (Get-KnownDbFile)) { $docker = Find-DockerApp }
if ($docker -and $docker.NotRunning) {
  Step "5. 예전 Docker 판 데이터"
  Set-UiStep 4 "예전 Docker 판 데이터를 찾는 중입니다."
  Say "  Docker 가 깔려 있지만 켜지지 않아 예전 데이터가 있는지 볼 수 없습니다." Yellow
  $r = Ask-Ui @{ title = "Docker 가 꺼져 있어 예전 데이터를 볼 수 없습니다."; body = "예전 Docker 판 데이터를 옮기려면 멈추고 Docker Desktop 을 켠 뒤(작업 표시줄 고래 아이콘) 설치.cmd 를 다시 실행하세요."
    buttons = @(@{ id = "new"; label = "예전 데이터 없이 새로 시작" }, @{ id = "stop"; label = "멈추기"; primary = $true }) }
  $a = if ($r) { @{ new = "예" }[$r.button] } else { Read-Host "  예전 Docker 판 데이터 없이 새로 시작할까요? (예 = 새로 시작 / 아니요 = 멈추고 Docker 를 켠 뒤 다시 실행)" }
  if ($a -ne "예") { Stop-Install "Docker Desktop 을 켠 뒤(작업 표시줄 고래 아이콘) 설치.cmd 를 다시 실행하세요. 예전 데이터를 옮깁니다." }
  $docker = $null
}
if ($docker) {
  Step "5. 예전 Docker 판 데이터 옮기기"
  Set-UiStep 4 "예전 Docker 판 데이터를 찾았습니다."
  Say "  이 PC 에서 쓰던 Docker 판 시간표 데이터를 새 방식(SQLite 파일 $DbFile)으로 옮깁니다."
  Say "  옮기는 동안(1분 안팎) 예전 앱은 멈춥니다. 예전 데이터는 지우지 않습니다."
  $r = Ask-Ui @{ title = "예전 Docker 판 데이터를 옮길까요?"; body = "이 PC 에서 쓰던 Docker 판 시간표 데이터를 새 방식으로 옮깁니다. 옮기는 동안(1분 안팎) 예전 앱은 멈춥니다. 예전 데이터는 지우지 않습니다."
    info = @(, @("옮길 곳", $DbFile))
    buttons = @(@{ id = "no"; label = "옮기지 않기" }, @{ id = "yes"; label = "옮기기"; primary = $true }) }
  $a = if ($r) { @{ yes = "예" }[$r.button] } else { Read-Host "  옮길까요? (예 / 아니요)" }
  if ($a -eq "예") { try { Move-DockerData $docker } catch { Stop-Install $_.Exception.Message } }
  else { Say "  옮기지 않았습니다. 빈 DB 로 시작합니다(나중에 옮기려면 DB 파일을 지우고 설치.cmd 를 다시 실행)." Yellow }
}

# 되살리기 · Docker 옮기기가 없었으면 '자료 준비'는 필요 없음
if ($global:UiStatus -and $global:UiStatus.steps[3].state -eq "wait") { Set-UiStepState 4 "skip" "필요 없음" }

# ── 6. 서버 등록·켜기 ──
Step "6. 서버 켜기(PC 를 켜면 저절로 켜지게)"
Set-UiStep 5 "서버를 켜는 중입니다(보통 1분 안팎)."
Stop-AppServer
try { Switch-Runtime } catch {
  # 실행 폴더를 지난번 것으로 맞추고 서버를 다시 켠 뒤 멈춘다(꺼진 채 끝나지 않게)
  try { $null = Repair-Runtime; Start-AppServer } catch { }
  Stop-Install "새로 만든 앱으로 바꿔 끼우지 못했습니다: $($_.Exception.Message)`n열어 둔 탐색기 창을 닫고 설치.cmd 를 다시 실행하세요."
}
& (Join-Path $PSScriptRoot "server-task.ps1")
Start-AppServer
Say "  앱이 준비되기를 기다리는 중…"
if (-not (Wait-AppReady 180)) { Show-ServerLog; Stop-Install "앱이 열리지 않습니다. 위의 기록을 관리하는 분께 보여 주세요." }
Say "  앱 : 열림 ($Url)" Green

# ── 7. 관리자 계정 ──
Step "7. 관리자 계정"
Set-UiStep 6
# 진행 창: 아이디 · 비밀번호 칸. 틀리면 칸 아래에 알리고 다시 묻는다
$adminHandled = $false
if ($global:UiStatus) {
  $err = ""; $idValue = "admin"
  while ($true) {
    $r = Ask-Ui @{ title = "관리자 계정을 정하세요."; body = "관리 화면에 들어갈 아이디와 비밀번호입니다. 이미 만들었으면 '건너뛰기'를 누르세요."
      fields = @(@{ id = "id"; label = "관리자 아이디"; value = $idValue }, @{ id = "pw1"; label = "비밀번호"; type = "password" }, @{ id = "pw2"; label = "한 번 더"; type = "password" })
      error = $err; foot = "비밀번호는 8자 이상"
      buttons = @(@{ id = "skip"; label = "건너뛰기" }, @{ id = "ok"; label = "계정 만들기"; primary = $true }) }
    if (-not $r) { break }
    if ($r.button -eq "__close") { Stop-Install "창을 닫아 관리자 계정을 만들기 전에 멈췄습니다. 앱은 이미 켜져 있습니다.`n설치.cmd 를 다시 실행하면 이어서 계정을 만듭니다." }
    if ($r.button -ne "ok") { Say "  건너뜀"; $adminHandled = $true; break }
    $idValue = "$($r.fields["id"])".Trim()
    $p1 = "$($r.fields["pw1"])"; $p2 = "$($r.fields["pw2"])"
    if (-not $idValue) { $err = "관리자 아이디를 적으세요."; continue }
    if ($p1.Length -lt 8) { $err = "비밀번호는 8자 이상으로 정하세요."; $p1 = $null; $p2 = $null; continue }
    if ($p1 -ne $p2) { $err = "두 번 적은 비밀번호가 다릅니다."; $p1 = $null; $p2 = $null; continue }
    if ($global:UiStatus) { $global:UiStatus.detail = "관리자 계정을 만드는 중입니다."; Write-UiStatus }
    $code = Invoke-DbScript "setup" @($idValue, $p1)
    $p1 = $null; $p2 = $null; $r = $null
    if ($code -ne 0) { Stop-Install "관리자 계정을 만들지 못했습니다." }
    Say "  관리자 계정을 만들었습니다: $idValue" Green
    $adminHandled = $true
    break
  }
}
if (-not $adminHandled) {
Say "  관리 화면에 들어갈 관리자 아이디와 비밀번호를 정합니다. (이미 만들었으면 아이디 칸에서 Enter 만 누르세요)"
$adminId = Read-Host "  관리자 아이디(예: admin)"
if ($adminId) {
  while ($true) {
    $s1 = Read-Host "  비밀번호(8자 이상)" -AsSecureString
    $s2 = Read-Host "  비밀번호 한 번 더" -AsSecureString
    $p1 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s1))
    $p2 = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s2))
    if ($p1.Length -lt 8) { Say "  8자 이상으로 정하세요." Yellow; continue }
    if ($p1 -ne $p2) { Say "  두 번 적은 비밀번호가 다릅니다." Yellow; continue }
    break
  }
  $code = Invoke-DbScript "setup" @($adminId, $p1)
  $p1 = $null; $p2 = $null
  if ($code -ne 0) { Stop-Install "관리자 계정을 만들지 못했습니다." }
} else { Say "  건너뜀" }
}

# ── 8. 방화벽·절전·자동 백업 ──
Step "8. 방화벽 · 절전 · 자동 백업"
Set-UiStep 7 "방화벽 · 절전 · 자동 백업을 맞추는 중입니다."
if (-not (Get-NetFirewallRule -DisplayName $HttpFirewallRule -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $HttpFirewallRule -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private,Public | Out-Null
}
Say "  방화벽: 교내 PC 에서 $Port 번으로 들어오게 열었습니다" Green
powercfg /change standby-timeout-ac 0 | Out-Null
powercfg /change hibernate-timeout-ac 0 | Out-Null
Say "  절전: 꺼지지 않게(화면만 꺼짐)" Green
& (Join-Path $PSScriptRoot "backup-task.ps1")
Say "  자동 백업을 등록했습니다: 매일 9시~19시 매시 정각(그 시간에 PC 가 꺼져 있었으면 다음에 켤 때) → $BackupDir" Green

# ── 9. 업데이트 받을 준비(git) ──
Step "9. 업데이트 받을 준비"
if (Has "git") {
  # 관리자 권한으로 실행하면 git 이 '다른 사람 폴더'로 보고 거부할 수 있어 이 폴더를 믿을 곳으로 적어 둔다
  cmd /c "git config --global --add safe.directory `"$($Root.Replace('\', '/'))`" >nul 2>&1"
  if (-not (Test-Path (Join-Path $Root ".git"))) {
    Say "  이 폴더를 업데이트 받을 수 있게 연결합니다(GitHub 계정은 필요 없습니다)."
    git init -q
    cmd /c "git remote add origin $RepoUrl >nul 2>&1"
    git fetch -q origin master
    if ($LASTEXITCODE -eq 0) {
      git checkout -q -f -B master origin/master
      Say "  연결했습니다. 앞으로 바탕화면 '바꿀랑 업데이트'로 새 버전을 받습니다." Green
    } else {
      Remove-Item -Recurse -Force (Join-Path $Root ".git")
      Say "  연결하지 못했습니다(인터넷 연결 등). 앱은 그대로 쓸 수 있습니다." Yellow
      Say "  업데이트는 새 버전 ZIP 파일을 '다운로드' 폴더에 넣고 바탕화면 '바꿀랑 업데이트'를 누르면 됩니다(GitHub 계정 없이)." Yellow
    }
  } else {
    # 예전 저장소(이름 바꾸기 전)에 연결된 폴더도 지금 저장소에서 받게 한다(기록이 이어지지 않아도 update.ps1 이 새 버전으로 맞춤)
    cmd /c "git remote set-url origin $RepoUrl >nul 2>&1"
    if ($LASTEXITCODE -ne 0) { cmd /c "git remote add origin $RepoUrl >nul 2>&1" }
    Say "  이미 연결됨" Green
  }
} else { Say "  Git 이 없어 ZIP 파일로 업데이트합니다." Yellow }

# ── 10. 바탕화면 바로가기 ──
Step "10. 바탕화면 바로가기"
Write-DesktopShortcuts
Say "  '바꿀랑 (관리자)' · '바꿀랑 (교사)' · '바꿀랑 업데이트' 를 만들었습니다" Green
Say "  (관리자 아이디는 '바꿀랑 (관리자)', 선생님 본인 교사 아이디는 '바꿀랑 (교사)' 로 열면 둘 다 로그인된 채 함께 쓸 수 있습니다)" Gray

# ── 11. 안내할 주소 ──
$ips = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq "Up" } | ForEach-Object { $_.IPv4Address.IPAddress }
$lines = @("설치를 마쳤습니다. ($(Get-Date -Format 'yyyy-MM-dd HH:mm'))", "", "이 PC 에서: 바탕화면 '바꿀랑 (관리자)'(관리자 아이디) · '바꿀랑 (교사)'(본인 교사 아이디)", "")
if ($ips) {
  $lines += "선생님들께 안내할 주소(교내 PC 브라우저 즐겨찾기):"
  foreach ($ip in $ips) { $lines += "  http://${ip}:$Port" }
  $lines += ""
  $lines += "※ 이 주소가 바뀌지 않도록 정보부에서 고정 IP 를 받아 두세요."
}
$lines += "※ PC 를 켜면 앱이 저절로 켜집니다(Windows 로그인 없이도). 꺼지지 않게만 해 두세요."
$lines += "※ 데이터: $DataDir"
$lines += "※ 백업: $BackupDir  (9~19시 매시·업데이트 직전에 저절로. 최근 2일 모두 · 30일은 하루 하나 · 그 전은 달마다 하나)"
$lines += "※ USB 백업: 관리 화면 맨 아래 'USB 백업'에서 USB 를 한 번 골라 두면, 그 USB 가 꽂혀 있을 때마다 저절로 복사합니다(일주일에 한 번은 꽂아 두세요)."
if ($restoredFrom) { $lines += "※ 자료 파일을 이 백업으로 되살렸습니다: $restoredFrom" }
$lines += "※ 처음 할 일: 관리자로 로그인 → 설정 › 학교 설정 → 시간표 양식 가져오기 → 교사 · 계정"
$lines += "※ 프로그램 폴더: $Root"
if ($From -and (Test-Path -LiteralPath $From)) { $lines += "※ 받은 폴더($From)와 내려받은 ZIP 은 이제 지워도 됩니다." }
# 예전 Docker 판에서 HTTPS 를 쓰던 PC: .env 에 주소·토큰이 남아 있으면 새 방식으로 켜라고 알린다
$envNow = Read-DotEnv $envFile
if ($envNow["DOMAIN"] -and $envNow["CF_API_TOKEN"] -and -not (Test-HttpsTask)) {
  $lines += ""
  $lines += "※ HTTPS(https://$($envNow["DOMAIN"]))를 쓰던 PC 입니다. 프로젝트 폴더에서 아래를 실행해 HTTPS 를 다시 켜세요(그 전에는 로그인이 안 될 수 있음):"
  $lines += "    powershell -ExecutionPolicy Bypass -File scripts\https.ps1"
}
$resultFile = Join-Path $Root "설치 결과.txt"
[IO.File]::WriteAllLines($resultFile, $lines, (New-Object Text.UTF8Encoding($true)))

# 진행 창: 선생님들께 안내할 주소를 크게, 꼭 알아야 할 것만 아래에(전체는 '설치 결과 보기')
if ($global:UiStatus) {
  $teacherUrl = if ($ips) { "http://$(@($ips)[0]):$Port" } else { try { Get-TeacherUrl } catch { $null } }
  $todo = @()
  if (@($ips).Count -gt 1) { $todo += "· 다른 주소: $((@($ips) | Select-Object -Skip 1 | ForEach-Object { "http://${_}:$Port" }) -join ', ')" }
  if ($ips) { $todo += "· 이 주소가 바뀌지 않게 정보부에서 고정 IP 를 받아 두세요." }
  $todo += "· 처음 할 일: 관리자로 로그인 → 설정 › 학교 설정 → 시간표 양식 가져오기 → 교사 · 계정"
  $todo += "· PC 를 켜면 바꿀랑이 저절로 켜집니다. 꺼지지 않게만 해 두세요."
  if ($restoredFrom) { $todo += "· 자료 파일을 이 백업으로 되살렸습니다: $restoredFrom" }
  if ($From -and (Test-Path -LiteralPath $From)) { $todo += "· 받은 폴더($From)와 내려받은 ZIP 은 이제 지워도 됩니다." }
  if ($envNow["DOMAIN"] -and $envNow["CF_API_TOKEN"] -and -not (Test-HttpsTask)) { $todo += "· HTTPS 를 쓰던 PC 입니다. 프로젝트 폴더에서 scripts\https.ps1 을 실행해 HTTPS 를 다시 켜세요." }
  $global:UiStatus["bigUrl"] = [bool]$teacherUrl
  $global:UiStatus["todo"] = $todo
  $global:UiStatus["resultFile"] = $resultFile
  if (Complete-ProgressWindow "done" "모두 끝났습니다." "설치를 마쳤습니다." "" "$teacherUrl" "$Url/") { exit 0 }
}

Say ""
Say "==============================================" Green
foreach ($l in $lines) { Say $l Green }
Say "==============================================" Green
Say "(이 내용은 프로젝트 폴더의 '설치 결과.txt'에도 저장했습니다)"
Start-Process "$Url/"
Read-Host "`nEnter를 누르면 창이 닫힙니다" | Out-Null
