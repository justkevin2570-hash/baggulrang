# 자동 백업을 Windows 작업 스케줄러에 등록한다(설치·업데이트 때 부름. 다시 불러도 같은 작업을 새로 등록할 뿐).
#  - 9시부터 19시까지 매시 정각(하루 11번, 퇴근 무렵 바꾼 것까지): 사고가 나도 잃는 것은 최대 1시간. 한 번에 1초 안팎·수백 KB 라 부담 없음
#  - 그 시간에 PC 가 꺼져 있었으면 다음에 켰을 때 따라잡는다(StartWhenAvailable)
#  - Windows 에 로그인하지 않아도(SYSTEM 계정, 창 없음), 노트북이 배터리로 돌 때도 한다
# 관리자 권한이 필요하다.
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
$backup = Join-Path $PSScriptRoot "backup.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$backup`" -Auto" -WorkingDirectory $Root
$triggers = @(9..19 | ForEach-Object { New-ScheduledTaskTrigger -Daily -At ("{0:00}:00" -f $_) })
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $BackupTask -Action $action -Trigger $triggers -Settings $settings -Principal $principal -Description "시간표 DB 자동 백업($BackupDir). 9~19시 매시, 놓치면 다음에 켤 때. USB 백업 폴더가 있으면 복사" -Force | Out-Null
