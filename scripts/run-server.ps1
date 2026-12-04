# 앱 서버 지킴이: DB 마이그레이션 → 서버 실행. 서버가 멈추면 10초 뒤 다시 켠다.
# Windows 작업 스케줄러 'baggulrang server' 가 PC 를 켤 때(로그인하지 않아도) SYSTEM 계정으로 이 스크립트를 실행한다.
# 기록: C:\BaggulrangData\logs\ (server.log 서버 출력, server-error.log 오류, run-server.log 켜고 멈춘 때)
# 예전 이름(timetable)으로 설치된 PC 면 서버를 켜기 전에 자료 폴더 · DB · 작업 이름을 바꿀랑 이름으로 옮긴다(Move-OldNames).
# 하나만 돈다: 예전 작업과 새 작업이 함께 켜져도 두 번째 것은 바로 끝난다.
# 실행 폴더(runtime)가 없으면(업데이트가 바꿔 끼우다 멈춘 경우 등) runtime.old·runtime.new 로 되살린다.
# 자료(DB) 파일이 있던 PC 에서 DB 가 없어지면 빈 시간표로 새로 켜지 않고 기다린다(백업에서 되살리기: 설치.cmd 또는 scripts\restore.ps1).
# 시험용: -TestPort 3005 -TestDataDir D:\시험 -TestRuntime runtime.new

param([int]$TestPort = 0, [string]$TestDataDir = "", [string]$TestRuntime = "")

$ErrorActionPreference = "Continue"
. (Join-Path $PSScriptRoot "common.ps1")
if ($TestPort) { $Port = $TestPort }
if ($TestDataDir) { Set-DataPaths $TestDataDir }
if ($TestRuntime) { $RuntimeDir = Join-Path $Root $TestRuntime }

# 하나만 돌기(시험용으로 다른 포트에서 켤 때는 상관없음)
if (-not $TestPort) {
  $first = $false
  $runMutex = New-Object System.Threading.Mutex($true, "Global\BaggulrangServer", [ref]$first)
  if (-not $first) { exit 0 }
}

function Log([string]$m) {
  New-Item -ItemType Directory -Force $LogDir | Out-Null
  Add-Content -Path (Join-Path $LogDir "run-server.log") -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" -Encoding UTF8
}
# 예전 이름으로 설치된 PC 면 옮긴다(못 옮기면 이번에는 예전 자리 그대로 쓰고 다음에 다시)
if (-not $TestDataDir) {
  try { $null = Move-OldNames -InServer -Log { param($m) Log $m } } catch { Log "예전 이름 옮기기 중 문제: $($_.Exception.Message)" }
}

New-Item -ItemType Directory -Force $LogDir | Out-Null
$runLog = Join-Path $LogDir "run-server.log"

Import-DotEnv (Join-Path $Root ".env")
$env:NODE_ENV = "production"
$env:PORT = "$Port"
$env:HOSTNAME = "0.0.0.0"
$env:DB_FILE = $DbFile
$env:MIGRATIONS_DIR = Join-Path $RuntimeDir "drizzle"
$env:NEXT_TELEMETRY_DISABLED = "1"

while ($true) {
  $node = Find-Node
  if (-not $node) { Log "Node.js 를 찾지 못했습니다. 1분 뒤 다시 봅니다."; Start-Sleep -Seconds 60; continue }
  if (-not (Test-Path (Join-Path $RuntimeDir "server.js"))) {
    # 업데이트가 바꿔 끼우는 중이 아니면 지난번 실행 폴더로 되살린다
    if (-not $TestRuntime) {
      try { if (Repair-Runtime) { Log "실행 폴더가 없어 runtime.old/runtime.new 로 되살렸습니다."; continue } } catch { Log "실행 폴더를 되살리지 못했습니다: $($_.Exception.Message)" }
    }
    Log "실행 폴더가 없습니다: $RuntimeDir (업데이트 중이면 곧 생깁니다)"; Start-Sleep -Seconds 15; continue
  }
  # 자료 파일: 있으면 위치를 적어 두고, 적어 둔 것이 있는데 없어졌으면 빈 시간표로 켜지 않는다
  if (-not $TestDataDir) {
    $known = Get-KnownDbFile
    if (Test-Path $DbFile) {
      if ($known -ne $DbFile) { try { Set-KnownDbFile $DbFile } catch { Log "자료 파일 위치를 적지 못했습니다: $($_.Exception.Message)" } }
    } elseif ($known) {
      Log "자료 파일(DB)이 없습니다: $DbFile (지난번에 쓰던 곳: $known). 빈 시간표로 켜지 않습니다. 자료 폴더가 옮겨졌는지 확인하거나, 설치.cmd 를 실행해 백업에서 되살리세요. 1분 뒤 다시 봅니다."
      Start-Sleep -Seconds 60
      continue
    }
  }
  if ((Test-Path $runLog) -and (Get-Item $runLog).Length -gt 1MB) { Move-Item $runLog "$runLog.1" -Force }
  # 지난번 기록은 .1 로 하나만 남긴다
  foreach ($f in @("server.log", "server-error.log")) {
    $p = Join-Path $LogDir $f
    if (Test-Path $p) { Move-Item $p "$p.1" -Force -ErrorAction SilentlyContinue }
  }
  $out = Join-Path $LogDir "server.log"
  $err = Join-Path $LogDir "server-error.log"

  Log "DB 마이그레이션 확인: $DbFile"
  $m = Start-Process -FilePath $node -ArgumentList "`"$(Join-Path $RuntimeDir 'scripts\migrate.cjs')`"" -WorkingDirectory $RuntimeDir -NoNewWindow -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  if ($m.ExitCode -ne 0) {
    Log "DB 마이그레이션 실패(코드 $($m.ExitCode)). server-error.log 를 보세요. 1분 뒤 다시 합니다."
    Start-Sleep -Seconds 60
    continue
  }
  Log "서버 켬: http://localhost:$Port"
  $s = Start-Process -FilePath $node -ArgumentList "`"$(Join-Path $RuntimeDir 'server.js')`"" -WorkingDirectory $RuntimeDir -NoNewWindow -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  Log "서버가 멈췄습니다(코드 $($s.ExitCode)). 10초 뒤 다시 켭니다."
  Start-Sleep -Seconds 10
}
