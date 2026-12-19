# 제거: 이 PC 에 설치한 바꿀랑을 지운다. '제거.cmd' 더블클릭(관리자 권한 창에서 '예').
#   또는  powershell -ExecutionPolicy Bypass -File scripts\uninstall.ps1
#
# 지우는 것
#   · 작업 스케줄러: baggulrang server(서버) · baggulrang backup(자동 백업) · baggulrang https(HTTPS 를 켰을 때)
#   · 방화벽 규칙: baggulrang http(3000) · baggulrang https(80·443)
#     (예전 이름 'timetable …' 으로 남아 있는 것도 함께)
#   · 바탕화면 바로가기: 바꿀랑 (관리자) · 바꿀랑 (교사) · 바꿀랑 업데이트(예전 이름 포함)
#   · 설치 폴더: 서버 작업이 가리키는 폴더와 이 폴더(이름이 달라도, 예: 예전 C:\timetable-app)
#   · 자료 폴더(C:\BaggulrangData, 예전 이름 C:\TimetableData: DB·백업·기록): 묻는다. 기본은 남김, '삭제' 를 입력해야만 지우고,
#     지우기 전에 바탕화면에 마지막 자료(DB) 복사본을 남긴다
# 남기는 것: Node.js · Git(다른 프로그램도 쓸 수 있음), 절전 설정, 선생님 PC 의 'PC 알림 프로그램'(각 PC 에서 따로 지움)
#
# 새로 받은 ZIP 을 아무 데나 풀어 그 안의 제거.cmd 를 실행해도, 이미 설치된 폴더를 찾아 함께 지운다.
# 진행 · 묻기는 작은 창(scripts\progress-window.ps1)이 한다. 진행 창을 열지 못하거나 -NoWindow 면 검은 창에서 묻는다.

param([switch]$NoWindow)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
# 관리자 창을 남기지 않는다: 끝의 'Enter를 누르면 창이 닫힙니다'에서 실제로 닫힌다
$global:AutoCloseWindow = $true
trap { Close-Failed "제거 중 문제가 생겼습니다: $($_.Exception.Message)`n다시 '제거.cmd' 를 실행하면 남은 것만 이어서 지웁니다." }
$wantWindow = -not $NoWindow -and -not $env:CI -and [Environment]::UserInteractive
$global:RestartMinimized = $wantWindow
$global:UiFailSub = "제거를 멈췄습니다."
Restart-AsAdmin $PSCommandPath $(if ($NoWindow) { @("-NoWindow") } else { @() })
# 지울 폴더 안에 머물지 않게
Set-Location $env:TEMP
if ($wantWindow) {
  $ui = Start-ProgressWindow "uninstall" "바꿀랑 제거" "지울 것을 찾는 중입니다." @(@("서버 멈추기", ""), @("작업 · 방화벽 · 바로가기 지우기", ""), @("자료 폴더", ""), @("설치 폴더 지우기", ""))
  if ($global:UiStatus) {
    $global:UiStatus.closeNote = "제거는 이 창을 닫아도 계속됩니다."
    $global:UiStatus.stuckNote = "'기록 열기'로 어디까지 했는지 확인하세요. 제거.cmd 를 다시 실행하면 남은 것만 이어서 지웁니다."
  }
}

$FirewallRules = @($HttpFirewallRule, $HttpsFirewallRule, $OldHttpFirewallRule, $OldHttpsFirewallRule)
$Tasks = @($ServerTask, $BackupTask, $HttpsTask, $OldServerTask, $OldBackupTask, $OldHttpsTask)

# 지울 설치 폴더 모으기(같은 폴더는 한 번만).
# 이 폴더는 설치에 쓴 흔적(runtime · node_modules · .env)이 있을 때만 지운다: 새로 받아 풀기만 한 폴더는 다시 설치할 때 쓰도록 남긴다
$rootUsed = @("runtime", "node_modules", ".env") | Where-Object { Test-Path -LiteralPath (Join-Path $Root $_) }
$folders = @()
foreach ($d in @((Get-TaskFolder $ServerTask), (Get-TaskFolder $BackupTask), $(if ($rootUsed) { $Root }))) {
  if (-not (Test-AppFolder $d)) { continue }
  $full = [IO.Path]::GetFullPath($d).TrimEnd('\')
  if (-not ($folders | Where-Object { $_ -ieq $full })) { $folders += $full }
}
$tasksFound = @($Tasks | Where-Object { Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue })
$rulesFound = @($FirewallRules | Where-Object { Get-NetFirewallRule -DisplayName $_ -ErrorAction SilentlyContinue })
$desktops = @([Environment]::GetFolderPath("Desktop"), [Environment]::GetFolderPath("CommonDesktopDirectory")) | Where-Object { $_ } | Select-Object -Unique
$shortcutNames = @($AdminShortcutName, $TeacherShortcutName, "바꿀랑 업데이트.lnk") + $OldShortcutNames
$shortcutsFound = @(foreach ($desk in $desktops) { foreach ($n in $shortcutNames) { $p = Join-Path $desk $n; if (Test-Path -LiteralPath $p) { $p } } })
# 자료 폴더(아직 옮기지 않은 예전 자리 C:\TimetableData 가 함께 남아 있으면 그것도)
$dataDirs = @(@($DataDir, $NewDataDir, $OldDataDir) | Where-Object { Test-Path -LiteralPath $_ } | ForEach-Object { [IO.Path]::GetFullPath($_).TrimEnd('\') } | Select-Object -Unique)
$dataFound = [bool]$dataDirs

Clear-Host
Say "==============================================" Cyan
Say "  바꿀랑 (시간표 · 수업교체)  제거" Cyan
Say "==============================================" Cyan
Say ""
Say "지울 것:"
if ($folders) { foreach ($f in $folders) { Say "  · 설치 폴더  $f" } }
if ($tasksFound) { Say "  · 작업 스케줄러  $($tasksFound -join ', ')" }
if ($rulesFound) { Say "  · 방화벽 규칙  $($rulesFound -join ', ')" }
if ($shortcutsFound) { Say "  · 바탕화면 바로가기 $($shortcutsFound.Count)개" }
if (-not ($folders -or $tasksFound -or $rulesFound -or $shortcutsFound -or $dataFound)) {
  Say "이 PC 에서 설치된 바꿀랑을 찾지 못했습니다. 지울 것이 없습니다." Yellow
  if (Complete-ProgressWindow "done" "지울 것이 없습니다." "이 PC 에서 설치된 바꿀랑을 찾지 못했습니다." "지울 것이 없습니다.") { exit 0 }
  Close-Failed ""
}
if ($dataFound) { Say "자료 폴더  $($dataDirs -join ', ')  (시간표 · 선생님 · 복무 자료와 백업): 다음에 남길지 묻습니다." }
Say "남기는 것: Node.js · Git, 절전 설정, 선생님 PC 의 'PC 알림 프로그램'" Gray
if (-not ($folders | Where-Object { $_ -ieq $Root.TrimEnd('\') })) { Say "이 폴더($Root)는 설치에 쓰이지 않아 남깁니다(다시 설치할 때 여기의 설치.cmd 를 쓰면 됩니다)." Gray }
Say ""
# 진행 창: 지울 것을 보여 주고 묻는다
$info = @()
foreach ($f in $folders) { $info += , @("설치 폴더", $f) }
if ($tasksFound) { $info += , @("작업 스케줄러", ($tasksFound -join ", ")) }
if ($rulesFound) { $info += , @("방화벽 규칙", ($rulesFound -join ", ")) }
if ($shortcutsFound) { $info += , @("바탕화면 바로가기", "$($shortcutsFound.Count)개") }
$keepNote = "남기는 것: Node.js · Git, 절전 설정, 선생님 PC 의 'PC 알림 프로그램'"
if ($dataFound) { $keepNote = "자료 폴더($($dataDirs -join ', '))는 다음에 남길지 묻습니다.`n" + $keepNote }
$r = Ask-Ui @{ title = "바꿀랑을 이 PC 에서 지울까요?"; body = $keepNote; info = $info
  buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "yes"; label = "제거하기"; primary = $true }) }
$answer = if ($r) { @{ yes = "예" }[$r.button] } else { Read-Host "제거하려면 예 를 입력하세요" }
if ($answer -ne "예") { Say "멈췄습니다. 아무것도 지우지 않았습니다."; Close-Done 3 "제거하지 않았습니다." "아무것도 지우지 않았습니다." "멈췄습니다." }

$deleteData = $false
if ($dataFound) {
  $r = Ask-Ui @{ title = "자료 폴더도 지울까요?"; body = "자료 폴더에는 시간표 · 선생님 · 복무 자료와 백업이 들어 있습니다. 남겨 두면 나중에 다시 설치할 때 그대로 이어서 씁니다."
    info = @(, @("자료 폴더", ($dataDirs -join ", ")))
    buttons = @(@{ id = "delete"; label = "자료까지 지우기" }, @{ id = "keep"; label = "자료는 남기기"; primary = $true }) }
  if ($r) {
    if ($r.button -eq "delete") {
      # 한 번 더 묻는다(되돌릴 수 없음)
      $r = Ask-Ui @{ title = "정말 자료까지 모두 지울까요?"; body = "되돌릴 수 없습니다. 지우기 전에 바탕화면에 마지막 자료(DB) 복사본을 하나 남깁니다."
        info = @(, @("지울 자료 폴더", ($dataDirs -join ", ")))
        buttons = @(@{ id = "delete"; label = "모두 지우기" }, @{ id = "keep"; label = "자료는 남기기"; primary = $true }) }
      $deleteData = [bool]($r -and $r.button -eq "delete")
    }
    if ($r -and $r.button -eq "__close") { Close-Done 3 "제거하지 않았습니다." "창을 닫아 멈췄습니다. 아무것도 지우지 않았습니다." "멈췄습니다." }
  } else {
    Say ""
    Say "자료 폴더($($dataDirs -join ', '))도 지울까요?" Yellow
    Say "  · 그냥 Enter : 자료는 남깁니다(나중에 다시 설치하면 그대로 이어서 씁니다)."
    Say "  · 삭제 입력  : 시간표 · 선생님 · 복무 자료와 백업까지 모두 지웁니다(바탕화면에 마지막 자료 복사본을 하나 남김)."
    $deleteData = ((Read-Host "선택") -eq "삭제")
  }
}
if ($global:UiStatus) { $global:UiStatus.sub = "지우는 중입니다." }

Say ""
Say "▶ 서버 멈추기" Cyan
Set-UiStep 1 "서버를 멈추는 중입니다."
foreach ($t in $tasksFound) { Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue }
$procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
  $cl = $_.CommandLine
  ($_.Name -eq "powershell.exe" -and $cl -and ($cl -like "*run-server.ps1*" -or $cl -like "*run-caddy.ps1*" -or $cl -like "*backup.ps1*")) -or
  ($_.Name -eq "caddy.exe" -and $_.ExecutablePath -and $_.ExecutablePath -like "$CaddyDir*") -or
  ($_.Name -eq "node.exe" -and $cl -and ($folders | Where-Object { $cl -like "*$_*" })) -or
  # 설치 폴더 안(알림\계정 이름)에 깐 바꿀랑 알림도 폴더와 함께 지워지므로 끈다
  ($_.Name -eq "powershell.exe" -and $cl -and $cl -like "*notify.ps1*" -and ($folders | Where-Object { $cl -like "*$_\알림\*" }))
}
foreach ($p in $procs) { if ($p.ProcessId -ne $PID) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }
for ($i = 0; $i -lt 20; $i++) {
  if (-not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 500
}
Say "  멈췄습니다." Green

Say "▶ 작업 스케줄러 · 방화벽 · 바로가기 지우기" Cyan
Set-UiStep 2 "작업 스케줄러 · 방화벽 규칙 · 바로가기를 지우는 중입니다."
foreach ($t in $tasksFound) { Unregister-ScheduledTask -TaskName $t -Confirm:$false -ErrorAction SilentlyContinue }
foreach ($r in $rulesFound) { Get-NetFirewallRule -DisplayName $r -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue }
foreach ($s in $shortcutsFound) { Remove-Item -LiteralPath $s -Force -ErrorAction SilentlyContinue }
# 설치 폴더 안의 바꿀랑 알림을 가리키는 시작 프로그램 바로가기(계정마다)도 지운다
$wsh = New-Object -ComObject WScript.Shell
foreach ($u in @(Get-ChildItem "$env:SystemDrive\Users" -Directory -Force -ErrorAction SilentlyContinue)) {
  $l = Join-Path $u.FullName "AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\바꿀랑 알림.lnk"
  if (-not (Test-Path -LiteralPath $l)) { continue }
  try { $a = $wsh.CreateShortcut($l).Arguments } catch { continue }
  if ($folders | Where-Object { $a -like "*$_\알림\*" }) { Remove-Item -LiteralPath $l -Force -ErrorAction SilentlyContinue }
}
# 설치할 때 git 에 '믿을 폴더'로 적어 둔 줄도 지운다
if (Get-Command git -ErrorAction SilentlyContinue) {
  foreach ($f in $folders) { cmd /c "git config --global --unset-all safe.directory `"^$([regex]::Escape($f.Replace('\', '/')))$`" >nul 2>&1" | Out-Null }
}
Say "  지웠습니다." Green

# 폴더를 통째로 지운다(긴 경로의 node_modules 도 지워지게 \\?\ 로). 다 지웠으면 $true
function Remove-Folder([string]$dir) {
  cmd /c "rd /s /q `"\\?\$dir`" >nul 2>&1" | Out-Null
  if (Test-Path -LiteralPath $dir) { Start-Sleep -Seconds 2; cmd /c "rd /s /q `"\\?\$dir`" >nul 2>&1" | Out-Null }
  return -not (Test-Path -LiteralPath $dir)
}

$left = @()
if ($deleteData) {
  Say "▶ 자료 폴더 지우기" Cyan
  Set-UiStep 3 "자료 폴더를 지우는 중입니다."
  foreach ($full in $dataDirs) { if ($full.Length -le 3) { Close-Failed "자료 폴더 자리($full)가 이상해서 지우지 않았습니다. 손으로 확인하세요." } }
  # 지우기 전에 마지막 자료(DB) 를 바탕화면에 남긴다. 못 남기면 자료는 지우지 않는다
  $dbFiles = @(foreach ($full in $dataDirs) { Get-ChildItem -LiteralPath $full -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(baggulrang|timetable)\.db' } })
  if ($dbFiles) {
    $keep = Join-Path ([Environment]::GetFolderPath("Desktop")) ("바꿀랑 마지막 자료 " + (Get-Date -Format "yyyy-MM-dd HHmm"))
    try {
      New-Item -ItemType Directory -Force $keep | Out-Null
      foreach ($f in $dbFiles) { Copy-Item -LiteralPath $f.FullName -Destination $keep -Force }
      Say "  마지막 자료를 바탕화면에 남겼습니다: $keep" Green
    } catch {
      Close-Failed "마지막 자료를 바탕화면에 복사하지 못해 자료 폴더는 지우지 않았습니다: $($_.Exception.Message)"
    }
  }
  foreach ($full in $dataDirs) { if (Remove-Folder $full) { Say "  지웠습니다: $full" Green } else { $left += $full } }
} elseif ($dataFound) {
  Say "  자료 폴더는 남겼습니다: $($dataDirs -join ', ')" Gray
  Set-UiStepState 3 "skip" "남김"
} else {
  Set-UiStepState 3 "skip" "없음"
}

Say "▶ 설치 폴더 지우기" Cyan
Set-UiStep 4 "설치 폴더를 지우는 중입니다."
# 이 제거 프로그램이 들어 있는 폴더는 창이 닫힌 뒤에 지운다
$later = @()
foreach ($f in $folders) {
  if ($f -ieq $Root.TrimEnd('\')) { $later += $f; continue }
  if (Remove-Folder $f) { Say "  지웠습니다: $f" Green } else { $left += $f }
}
foreach ($f in $later) { Say "  창을 닫으면 지웁니다: $f" }

Say ""
if ($left) {
  Say "다 지우지 못한 폴더가 있습니다(쓰는 중인 파일이 있어서). PC 를 다시 켠 뒤 손으로 지우세요:" Yellow
  foreach ($f in $left) { Say "  $f" Yellow }
} else {
  Say "바꿀랑을 지웠습니다." Green
}
if (-not $deleteData -and $dataFound) { Say "다시 설치하면 남겨 둔 자료($($dataDirs -join ', '))를 그대로 씁니다." Gray }
$shown = $false
if ($global:UiStatus) {
  $body = @()
  if ($left) { $body += "다 지우지 못한 폴더가 있습니다(쓰는 중인 파일이 있어서). PC 를 다시 켠 뒤 손으로 지우세요:"; $body += @($left | ForEach-Object { "  $_" }) }
  foreach ($f in $later) { $body += "창을 닫으면 지웁니다: $f" }
  if ($deleteData -and $keep) { $body += "마지막 자료를 바탕화면에 남겼습니다: $keep" }
  if (-not $deleteData -and $dataFound) { $body += "다시 설치하면 남겨 둔 자료($($dataDirs -join ', '))를 그대로 씁니다." }
  $proc = $global:UiProcess
  if (Complete-ProgressWindow "done" $(if ($left) { "거의 다 지웠습니다." } else { "모두 끝났습니다." }) $(if ($left) { "다 지우지 못한 폴더가 있습니다." } else { "바꿀랑을 지웠습니다." }) ($body -join "`n")) {
    # 창을 닫을 때까지 기다린다(이 프로그램이 든 폴더는 창이 닫힌 뒤에 지움)
    $shown = $true
    while (-not $proc.HasExited) { Start-Sleep -Milliseconds 500 }
  }
}
if (-not $shown) { Read-Host "Enter를 누르면 창이 닫힙니다" | Out-Null }

if ($later) {
  # 이 창(과 제거.cmd)이 끝난 뒤 몇 초 기다렸다가 지운다
  $cmds = ($later | ForEach-Object { "rd /s /q `"\\?\$_`"" }) -join " & "
  Start-Process cmd.exe -ArgumentList "/c ping -n 4 127.0.0.1 >nul & $cmds" -WindowStyle Hidden -WorkingDirectory $env:TEMP
}
exit 0
