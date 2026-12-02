# 앱 서버를 Windows 작업 스케줄러에 등록한다(설치·업데이트 때 부름. 다시 불러도 같은 작업을 새로 등록할 뿐).
#  - PC 를 켜면 Windows 에 로그인하지 않아도 저절로 켜진다(SYSTEM 계정, 창 없음)
#  - 서버가 멈추면 run-server.ps1 이 10초 뒤 다시 켜고, run-server.ps1 자체가 끝나도 작업 스케줄러가 1분 뒤 다시 실행한다
#  - 시간 제한 없음, 배터리로 돌 때도 계속
# 관리자 권한이 필요하다.
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
$runner = Join-Path $PSScriptRoot "run-server.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runner`"" -WorkingDirectory $Root
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -DontStopOnIdleEnd `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -Priority 5
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $ServerTask -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description "바꿀랑(시간표·수업교체) 앱 서버(http://localhost:$Port). PC 를 켜면 저절로 켜지고, 멈추면 다시 켠다. 기록: $LogDir" -Force | Out-Null
