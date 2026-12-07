# GitHub 의 Windows 컴퓨터에서 도는 시험: 학교 PC 처럼 서버가 DB 를 열고 있는 채로 백업하고, 그 백업으로 되살려 다시 켠다.
# Windows 는 열려 있는 파일의 이름을 바꾸거나 지우지 못한다. Linux 시험(vitest)은 이런 문제를 잡지 못해 여기서 한 번 더 본다.
# 실행(.github/workflows/release-zip.yml):  pwsh scripts/ci-backup-check.ps1   (runtime.new 를 만든 뒤)
# 실패하면 이 버전은 Releases 에 올라가지 않아 학교 PC 로 내려가지 않는다.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$rt = Join-Path $root "runtime.new"
$work = Join-Path $(if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $env:TEMP }) ("bk-check-" + (Get-Date -Format "HHmmss"))
$backups = Join-Path $work "backups"
New-Item -ItemType Directory -Force $backups | Out-Null
$db = Join-Path $work "baggulrang.db"
$port = 3998

$env:DB_FILE = $db
$env:MIGRATIONS_DIR = Join-Path $rt "drizzle"
$env:PORT = "$port"
$env:HOSTNAME = "127.0.0.1"

function Step([string]$m) { Write-Host "▶ $m" -ForegroundColor Cyan }
function Node-Run([string[]]$a, [string]$what) {
  & node @a | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "$what 실패(코드 $LASTEXITCODE)" }
}
function Start-Server {
  $env:NODE_ENV = "production"
  $script:server = Start-Process node -ArgumentList "server.js" -WorkingDirectory $rt -PassThru -NoNewWindow
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 2
    try { if ((Invoke-WebRequest "http://127.0.0.1:$port/login" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { return } } catch { }
  }
  throw "서버가 열리지 않습니다"
}
function Stop-Server {
  if ($script:server) { Stop-Process -Id $script:server.Id -Force -ErrorAction SilentlyContinue; $script:server = $null }
  for ($i = 0; $i -lt 30; $i++) {
    if (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)) { return }
    Start-Sleep -Milliseconds 500
  }
}
# 선생님 수(자료가 그대로인지 볼 때)
function Count-Teachers([string]$file) {
  $js = "const{createClient}=require('@libsql/client');const c=createClient({url:'file:'+process.argv[1].split('\\').join('/')});c.execute('select count(*) n from teachers').then(r=>{console.log(String(r.rows[0].n));c.close()})"
  $n = & node -e $js $file
  if ($LASTEXITCODE -ne 0) { throw "선생님 수를 읽지 못했습니다: $file" }
  return [int]"$n".Trim()
}
function Backup-Once([string]$name) {
  $file = Join-Path $backups $name
  Node-Run @((Join-Path $rt "scripts\backup.cjs"), $file, "--prune") "백업($name)"
  if (-not (Test-Path $file)) { throw "백업 파일이 없습니다: $file" }
  if ((Get-Item $file).Length -lt 4096) { throw "백업 파일이 너무 작습니다: $file" }
  $left = @(Get-ChildItem $backups -Filter "*.partial")
  if ($left.Count) { throw "임시 파일이 남았습니다: $($left.Name -join ', ')" }
  return $file
}

try {
  Step "DB 만들기(마이그레이션 → 데모 학교 자료)"
  Node-Run @((Join-Path $rt "scripts\migrate.cjs")) "마이그레이션"
  Push-Location $root
  try { & npm run -s db:seed | Out-Host; if ($LASTEXITCODE -ne 0) { throw "데모 자료 넣기 실패" } } finally { Pop-Location }
  $before = Count-Teachers $db
  if ($before -lt 1) { throw "데모 자료에 선생님이 없습니다" }

  Step "서버 켜기"
  Start-Server

  Step "서버를 켜 둔 채 백업(두 번)"
  $b1 = Backup-Once "baggulrang-20270302-090000.db"
  $b2 = Backup-Once "baggulrang-20270302-100000.db"
  if ((Count-Teachers $b2) -ne $before) { throw "백업의 선생님 수가 다릅니다" }

  Step "백업 검사(checkdb)"
  $out = & node (Join-Path $rt "scripts\checkdb.cjs") $b2 $b1
  if ($LASTEXITCODE -ne 0 -or "$out" -notmatch "good 0") { throw "백업 검사 실패: $out" }

  Step "되살리기(서버 멈춤 → 백업으로 바꿔 끼움 → 다시 켜기)"
  Stop-Server
  Remove-Item "$db-wal", "$db-shm" -ErrorAction SilentlyContinue
  Copy-Item $b2 $db -Force
  Node-Run @((Join-Path $rt "scripts\migrate.cjs")) "되살린 뒤 마이그레이션"
  Start-Server
  if ((Count-Teachers $db) -ne $before) { throw "되살린 뒤 선생님 수가 다릅니다" }

  Step "되살린 뒤 다시 백업"
  $null = Backup-Once "baggulrang-20270302-110000.db"
  Write-Host "백업 · 되살리기 시험을 통과했습니다(선생님 $before 명)." -ForegroundColor Green
} finally {
  Stop-Server
}
