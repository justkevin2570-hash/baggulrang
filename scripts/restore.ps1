# 되살리기: 백업 파일(.db)로 DB 를 되돌린다(지금 데이터는 백업 내용으로 바뀐다).
# 실행: 프로젝트 폴더에서  powershell -ExecutionPolicy Bypass -File scripts\restore.ps1
#   파일을 정하려면:      ... -File scripts\restore.ps1 C:\BaggulrangData\backups\baggulrang-20270302-0800.db
# 순서: 되살리기 직전 상태를 한 번 더 백업 → 서버 멈춤 → DB 파일 바꿔 끼움 → 서버 다시 켬
# 관리자 권한이 필요하다(창이 뜨면 '예').

param([string]$File)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
# 다 되면 창을 저절로 닫는다(실패하면 Enter 를 기다린다)
$global:AutoCloseWindow = $true
trap { Close-Failed "되살리는 중 문제가 생겼습니다: $($_.Exception.Message)" }
Restart-AsAdmin $PSCommandPath $(if ($File) { @("`"$File`"") } else { @() })

if (-not $File) {
  # 정하지 않으면 가장 최근의 온전한 백업(망가진 것은 건너뜀)
  $latest = Get-LatestBackup
  if (-not $latest) { Close-Failed "$BackupDir 에 온전한 백업 파일이 없습니다." }
  $File = $latest.FullName
}
if (-not (Test-Path $File)) { Close-Failed "파일을 찾을 수 없습니다: $File" }
$File = (Resolve-Path $File).Path
if ($File -like "*.sql") {
  Say "예전(Docker·PostgreSQL) 방식 백업(.sql)이라 그대로 되살릴 수 없습니다. 관리하는 분께 문의하세요." Red
  Say "(Docker 판 데이터를 옮기는 것은 설치.cmd 가 처음 한 번 저절로 합니다)" Yellow
  Close-Failed
}
# SQLite 파일인지(맨 앞 16바이트 'SQLite format 3')
$head = New-Object byte[] 16
$fs = [IO.File]::OpenRead($File); try { $null = $fs.Read($head, 0, 16) } finally { $fs.Close() }
if ([Text.Encoding]::ASCII.GetString($head, 0, 15) -ne "SQLite format 3") { Close-Failed "시간표 백업 파일이 아닙니다: $File" }
# 되살리기 전에 백업 파일이 온전한지 검사한다(도중에 끊긴 백업 등, AE13)
if (-not (Find-GoodBackup @(Get-Item $File))) { Close-Failed "이 백업 파일은 망가져 있어 되살릴 수 없습니다: $File`n그 앞의 백업 파일을 골라 다시 실행하세요." }

$info = Get-Item $File
Say "이 백업으로 되살립니다: $($info.Name)  ($($info.LastWriteTime))"
Say "지금 데이터(그 뒤에 바뀐 시간표·교체·신청)는 이 백업 내용으로 바뀝니다." Yellow
$answer = Read-Host "계속하려면 예 를 입력하세요"
if ($answer -ne "예") { Say "멈췄습니다. 아무것도 바뀌지 않았습니다."; Close-Done 3 }

# 혹시 몰라 지금 상태도 백업해 둔다
if (Test-Path $DbFile) {
  & (Join-Path $PSScriptRoot "backup.ps1")
  if ($LASTEXITCODE -ne 0) { Close-Failed "지금 상태를 백업하지 못해 멈췄습니다." }
}

Say "서버를 멈추는 중…"
Stop-AppServer
# 서버가 쓰던 임시 파일(-wal, -shm)까지 지우고 백업 파일로 바꿔 끼운다
Remove-Item "$DbFile-wal", "$DbFile-shm" -ErrorAction SilentlyContinue
Copy-Item $File $DbFile -Force
Say "서버를 다시 켜는 중…"
Start-AppServer
if (-not (Wait-AppReady 120)) {
  Show-ServerLog
  Close-Failed "되살린 뒤 앱이 열리지 않습니다. 방금 만든 백업(가장 최근 파일)으로 다시 되살려 보세요."
}
Say "되살렸습니다. 브라우저에서 $Url 을 확인하세요." Green
Close-Done 5
