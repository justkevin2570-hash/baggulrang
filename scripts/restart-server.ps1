# 앱 서버 다시 켜기(화면이 안 열리거나 이상할 때). 관리자 권한이 필요하다(창이 뜨면 '예').
# 실행: 프로젝트 폴더에서  powershell -ExecutionPolicy Bypass -File scripts\restart-server.ps1
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
# 다 되면 창을 저절로 닫는다(실패하면 Enter 를 기다린다)
$global:AutoCloseWindow = $true
trap { Close-Failed "서버를 다시 켜는 중 문제가 생겼습니다: $($_.Exception.Message)" }
Restart-AsAdmin $PSCommandPath
Say "서버를 멈추는 중…"
Stop-AppServer
Say "서버를 켜는 중…"
Start-AppServer
if (Wait-AppReady 120) { Say "다시 켰습니다: $Url" Green; Close-Done 5 }
else { Show-ServerLog; Close-Failed "앱이 열리지 않습니다. 위의 기록을 관리하는 분께 보여 주세요." }
