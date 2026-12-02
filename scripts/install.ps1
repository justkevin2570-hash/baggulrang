# 학교 PC 원클릭 설치(Docker 없이): 점검 → Node.js·Git 설치 → 앱 만들기 → (예전 Docker 판이면 데이터 옮기기)
#   → 서버 등록(PC 를 켜면 저절로) → 관리자 계정 → 방화벽·절전·자동 백업·바탕화면 바로가기 → 선생님들께 안내할 주소
# 실행: 프로젝트 폴더의 '설치.cmd' 더블클릭(관리자 권한을 묻습니다)
# 점검만: '점검.cmd' 더블클릭(아무것도 설치하지 않고 이 PC 에서 돌아갈 수 있는지만 봅니다)
# 여러 번 실행해도 됩니다. 이미 된 단계는 건너뜁니다.
#
# 자리: 프로그램은 이 폴더, 데이터(DB·백업·기록)는 C:\TimetableData(동기화 폴더 밖 고정 자리)

param([switch]$CheckOnly)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
Set-Location $Root
$RepoUrl = "https://github.com/justkevin2570-hash/timetable-app.git"

function Step([string]$msg) { Write-Host ""; Write-Host "▶ $msg" -ForegroundColor Cyan }
function Stop-Install([string]$msg) {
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

# ── 관리자 권한으로 다시 실행 ──
if (-not (Test-IsAdmin) -and -not $CheckOnly) {
  Start-Process powershell.exe -Verb RunAs -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
  exit 0
}

Clear-Host
Say "==============================================" Cyan
Say "  바꿀랑 (시간표 · 수업교체)  학교 PC 설치" Cyan
if ($CheckOnly) { Say "  (점검만 합니다. 아무것도 설치하지 않습니다)" Cyan }
Say "==============================================" Cyan

# ── 1. 이 PC 에서 돌아갈 수 있는지 ──
Step "1. 이 PC 점검"
$problems = @()
$build = [int](Get-CimInstance Win32_OperatingSystem).BuildNumber
if ($build -lt 17763) { $problems += "Windows 버전이 낮습니다(빌드 $build). Windows 10 1809 이상이나 Windows 11 이 필요합니다." }
else { Say "  Windows 빌드 $build : 통과" Green }
if (-not [Environment]::Is64BitOperatingSystem) { $problems += "64비트 Windows 가 필요합니다." }

$cs = Get-CimInstance Win32_ComputerSystem
$ramGB = [math]::Round($cs.TotalPhysicalMemory / 1GB)
if ($ramGB -lt 2) { $problems += "메모리가 ${ramGB}GB 입니다. 2GB 이상(4GB 권장)이 필요합니다." }
else { Say "  메모리 ${ramGB}GB : 통과" Green }

$drive = Get-PSDrive -Name ($Root.Substring(0, 1))
$freeGB = [math]::Round($drive.Free / 1GB, 1)
$cFreeGB = [math]::Round((Get-PSDrive -Name C).Free / 1GB, 1)
if ($freeGB -lt 3) { $problems += "$($drive.Name): 드라이브 남은 공간이 ${freeGB}GB 입니다. 3GB 이상 필요합니다(앱 만들 때 쓰는 부품)." }
else { Say "  남은 공간 ($($drive.Name):) ${freeGB}GB : 통과" Green }
if ($cFreeGB -lt 1) { $problems += "C: 드라이브 남은 공간이 ${cFreeGB}GB 뿐입니다. 1GB 이상 비워 주세요(데이터는 $DataDir 에 둡니다)." }

if (Test-SyncedPath $Root) { Say "  이 폴더는 OneDrive 같은 동기화 폴더 안에 있습니다. 프로그램은 괜찮지만, 데이터는 동기화되지 않는 $DataDir 에 둡니다." Yellow }

$nodeMajor = Node-Major
if (-not (Has "winget") -and ($nodeMajor -lt 20 -or -not (Has "git"))) { $problems += "프로그램 자동 설치 도구(winget)가 없습니다. Microsoft Store 에서 '앱 설치 관리자(App Installer)'를 설치한 뒤 다시 실행하세요." }
else { Say "  자동 설치 도구 : 통과" Green }

try {
  $null = Invoke-WebRequest -Uri "https://registry.npmjs.org" -UseBasicParsing -TimeoutSec 10 -Method Head
  Say "  인터넷 연결 : 통과" Green
} catch { $problems += "인터넷(registry.npmjs.org)에 연결되지 않습니다. 인터넷망 PC 인지 확인하세요(앱을 만들 때 부품을 받습니다. 데이터는 밖으로 보내지 않습니다)." }

if ($problems.Count) {
  Say ""
  Say "이 PC 에서는 아직 설치할 수 없습니다:" Red
  foreach ($p in $problems) { Say "  · $p" Red }
  Read-Host "`nEnter를 누르면 창이 닫힙니다" | Out-Null
  exit 1
}
if ($CheckOnly) {
  Say ""
  Say "이 PC 에서 설치할 수 있습니다. 설치하려면 '설치.cmd'를 더블클릭하세요." Green
  Read-Host "`nEnter를 누르면 창이 닫힙니다" | Out-Null
  exit 0
}

# ── 2. Node.js·Git 설치 ──
Step "2. 필요한 프로그램 설치"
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
try { Initialize-DataDir } catch { Stop-Install $_.Exception.Message }
Say "  데이터 폴더: $DataDir (DB·백업·기록)" Green
$envFile = Join-Path $Root ".env"
if (-not (Test-Path $envFile)) {
  $text = (Get-Content (Join-Path $Root ".env.example") -Raw -Encoding UTF8) -replace "(?m)^INSECURE_COOKIES=.*$", "INSECURE_COOKIES=1"
  [IO.File]::WriteAllText($envFile, $text, (New-Object Text.UTF8Encoding($false)))
  Say "  .env 를 만들었습니다." Green
} else { Say "  .env : 이미 있음(그대로 씁니다)" Green }

# ── 4. 앱 만들기 ──
Step "4. 앱 만들기(처음에는 5~10분 걸립니다)"
try { Build-Runtime } catch { Stop-Install $_.Exception.Message }

# ── 5. 예전 Docker 판 데이터 ──
$docker = $null
if (-not (Test-Path $DbFile)) { $docker = Find-DockerApp }
if ($docker -and $docker.NotRunning) {
  Step "5. 예전 Docker 판 데이터"
  Say "  Docker 가 깔려 있지만 켜지지 않아 예전 데이터가 있는지 볼 수 없습니다." Yellow
  $a = Read-Host "  예전 Docker 판 데이터 없이 새로 시작할까요? (예 = 새로 시작 / 아니요 = 멈추고 Docker 를 켠 뒤 다시 실행)"
  if ($a -ne "예") { Stop-Install "Docker Desktop 을 켠 뒤(작업 표시줄 고래 아이콘) 설치.cmd 를 다시 실행하세요. 예전 데이터를 옮깁니다." }
  $docker = $null
}
if ($docker) {
  Step "5. 예전 Docker 판 데이터 옮기기"
  Say "  이 PC 에서 쓰던 Docker 판 시간표 데이터를 새 방식(SQLite 파일 $DbFile)으로 옮깁니다."
  Say "  옮기는 동안(1분 안팎) 예전 앱은 멈춥니다. 예전 데이터는 지우지 않습니다."
  $a = Read-Host "  옮길까요? (예 / 아니요)"
  if ($a -eq "예") { try { Move-DockerData $docker } catch { Stop-Install $_.Exception.Message } }
  else { Say "  옮기지 않았습니다. 빈 DB 로 시작합니다(나중에 옮기려면 DB 파일을 지우고 설치.cmd 를 다시 실행)." Yellow }
}

# ── 6. 서버 등록·켜기 ──
Step "6. 서버 켜기(PC 를 켜면 저절로 켜지게)"
Stop-AppServer
Switch-Runtime
& (Join-Path $PSScriptRoot "server-task.ps1")
Start-AppServer
Say "  앱이 준비되기를 기다리는 중…"
if (-not (Wait-AppReady 180)) { Show-ServerLog; Stop-Install "앱이 열리지 않습니다. 위의 기록을 관리하는 분께 보여 주세요." }
Say "  앱 : 열림 ($Url)" Green

# ── 7. 관리자 계정 ──
Step "7. 관리자 계정"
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

# ── 8. 방화벽·절전·자동 백업 ──
Step "8. 방화벽 · 절전 · 자동 백업"
if (-not (Get-NetFirewallRule -DisplayName "timetable http" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "timetable http" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private,Public | Out-Null
}
Say "  방화벽: 교내 PC 에서 $Port 번으로 들어오게 열었습니다" Green
powercfg /change standby-timeout-ac 0 | Out-Null
powercfg /change hibernate-timeout-ac 0 | Out-Null
Say "  절전: 꺼지지 않게(화면만 꺼짐)" Green
& (Join-Path $PSScriptRoot "backup-task.ps1")
Say "  자동 백업을 등록했습니다: 매일 9시~17시 매시 정각(그 시간에 PC 가 꺼져 있었으면 다음에 켤 때) → $BackupDir" Green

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
  } else { Say "  이미 연결됨" Green }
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
$lines += "※ 백업: $BackupDir  (9~17시 매시·업데이트 직전에 저절로, 30일 보관. USB 등에도 가끔 복사해 두세요)"
$lines += "※ 처음 할 일: 관리자로 로그인 → 설정 › 학교 설정 → 시간표 양식 가져오기 → 교사 · 계정"
# 예전 Docker 판에서 HTTPS 를 쓰던 PC: .env 에 주소·토큰이 남아 있으면 새 방식으로 켜라고 알린다
$envNow = Read-DotEnv $envFile
if ($envNow["DOMAIN"] -and $envNow["CF_API_TOKEN"] -and -not (Test-HttpsTask)) {
  $lines += ""
  $lines += "※ HTTPS(https://$($envNow["DOMAIN"]))를 쓰던 PC 입니다. 프로젝트 폴더에서 아래를 실행해 HTTPS 를 다시 켜세요(그 전에는 로그인이 안 될 수 있음):"
  $lines += "    powershell -ExecutionPolicy Bypass -File scripts\https.ps1"
}
[IO.File]::WriteAllLines((Join-Path $Root "설치 결과.txt"), $lines, (New-Object Text.UTF8Encoding($true)))

Say ""
Say "==============================================" Green
foreach ($l in $lines) { Say $l Green }
Say "==============================================" Green
Say "(이 내용은 프로젝트 폴더의 '설치 결과.txt'에도 저장했습니다)"
Start-Process "$Url/"
Read-Host "`nEnter를 누르면 창이 닫힙니다" | Out-Null
