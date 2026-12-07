# DB 백업: C:\BaggulrangData\backups 에 날짜·시각이 붙은 .db 파일(DB 를 통째로 복사한 것)을 만든다.
#   오래된 백업은 세대별로 정리한다(가장 최근 백업 기준: 최근 2일 모두 · 30일은 하루 하나 · 그 전은 달마다 하나, 20개 이하면 지우지 않음)
#   '바꿀랑 백업' 폴더가 있는 USB 가 꽂혀 있으면 그 날 백업을 USB 에도 복사한다(관리 화면 맨 아래 'USB 백업'에서 처음 한 번 고름)
# 실행: 작업 스케줄러(9~19시 매시)·update.ps1 이 부른다. 손으로는 프로젝트 폴더에서  powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
# 서버가 켜져 있어도 된다(그 순간의 상태를 그대로 복사). 9~19시 매시 자동 백업은 backup-task.ps1 이 등록한다.
# 백업 파일은 USB·NAS 등 다른 곳에도 복사해 두어야 PC 가 고장 나도 살릴 수 있다(C:\BaggulrangData\backups, 관리 화면 맨 아래에도 나옴).
# 되살리기는 scripts\restore.ps1

# -Auto: 작업 스케줄러가 부를 때. DB 가 잠시 바쁘면 1분씩 세 번까지 기다렸다 다시 한다
# -Manual: 손으로 열 때(예전 바탕화면 '바꿀랑 백업'). 다 되면 3초 뒤 창을 닫고, 실패하면 Enter 를 기다린다
param([switch]$Auto, [switch]$Manual)

function Stop-Backup([int]$code) {
  if ($Manual) {
    if ($code -eq 0) { Say "3초 뒤 이 창은 저절로 닫힙니다." Gray; Start-Sleep -Seconds 3 }
    else { Read-Host "Enter를 누르면 창이 닫힙니다" | Out-Null }
  }
  exit $code
}

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")

if (-not (Test-Path $DbFile)) { Say "DB 파일이 없습니다: $DbFile (아직 설치하지 않았으면 설치.cmd 를 먼저 실행하세요)" Red; Stop-Backup 1 }
if (-not (Test-Path (Join-Path $RuntimeDir "scripts\backup.cjs"))) { Say "실행 폴더가 없습니다: $RuntimeDir (설치.cmd 를 다시 실행하세요)" Red; Stop-Backup 1 }
# 업데이트가 실행 폴더를 바꿔 끼우는 중이면 자동 백업은 이번 회차를 건너뛴다(업데이트가 직접 백업한다).
# 백업이 실행 폴더의 파일을 잡고 있으면 업데이트가 폴더 이름을 바꾸지 못한다
if ($Auto -and (Test-UpdateRunning)) { Say "업데이트 중이라 이번 자동 백업은 건너뜁니다." Gray; Stop-Backup 0 }
New-Item -ItemType Directory -Force $BackupDir | Out-Null
# 이름에 초까지 붙여 같은 분에 두 번 해도 덮어쓰지 않게. 같은 초의 백업이 이미 있으면 다음 초를 기다린다(실패했을 때 그 백업을 지우지 않게)
do {
  $file = Join-Path $BackupDir ("baggulrang-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".db")
  $taken = Test-Path -LiteralPath $file
  if ($taken) { Start-Sleep -Milliseconds 300 }
} while ($taken)

$tries = if ($Auto) { 4 } else { 1 }
for ($i = 1; $i -le $tries; $i++) {
  # 다시 하려고 기다리는 사이 업데이트가 시작됐으면 그만둔다
  if ($Auto -and $i -gt 1 -and (Test-UpdateRunning)) { Say "업데이트 중이라 이번 자동 백업은 건너뜁니다." Gray; Stop-Backup 0 }
  $code = Invoke-DbScript "backup" @($file, "--prune", "--usb")
  if ($code -eq 0 -and (Test-Path $file) -and (Get-Item $file).Length -ge 4096) { break }
  Remove-Item $file -ErrorAction SilentlyContinue
  if ($i -eq $tries) {
    Say "백업에 실패했습니다. 위의 문구를 관리하는 분께 보여 주세요." Red
    Stop-Backup 1
  }
  Start-Sleep -Seconds 60
}
# 오래된 백업 정리와 USB 복사는 backup.cjs 가 한다(--prune --usb). 예전 실행 폴더의 backup.cjs 는 이 둘을 모르고 넘어간다(다음 백업 때 함)
Stop-Backup 0
