# 바꿀랑 PC 알림 설치: C:\Baggulrang\알림\(Windows 계정 이름)에 복사하고 시작 프로그램에 등록한 뒤 실행한다.
# 계정마다 폴더를 따로 두어 한 PC 를 여러 선생님이 써도 연결 코드가 섞이지 않는다.
# 그 폴더에 쓸 수 없는 PC(학교 보안 설정 등)는 내 계정 폴더(%APPDATA%\BaggulrangNotify)에 둔다.
# 관리자 권한이 필요 없고, 이 PC의 다른 설정은 바꾸지 않는다.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$Src = $PSScriptRoot
$UserDir = Join-Path $env:APPDATA 'BaggulrangNotify'
# 예전 판이 깔리던 자리(옮길 때 지운다)
$OldDirs = @((Join-Path $env:APPDATA 'TimetableNotify'), $UserDir)
$Title = '바꿀랑 알림'

# 설치할 자리: C:\Baggulrang\알림\(계정 이름). 만들거나 쓸 수 없으면 %APPDATA%\BaggulrangNotify
function Get-InstallDir {
  $d = Join-Path (Join-Path "$env:SystemDrive\Baggulrang" '알림') $env:USERNAME
  try {
    New-Item -ItemType Directory -Force -Path $d | Out-Null
    $probe = Join-Path $d '.write-test'
    [IO.File]::WriteAllText($probe, 'ok')
    Remove-Item -LiteralPath $probe -Force
    return $d
  } catch { return $UserDir }
}

try {
  foreach ($f in 'notify.ps1', 'config.json') {
    if (-not (Test-Path (Join-Path $Src $f))) { throw "압축을 먼저 푼 뒤 install.cmd 를 실행해 주세요($f 이 없습니다)." }
  }
  # 이미 실행 중인 알림 프로그램은 끈다(새 연결 코드로 다시 시작. 예전 자리에 깔린 것 포함)
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*TimetableNotify*notify.ps1*' -or $_.CommandLine -like '*baggulrang*notify.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500

  $Dir = Get-InstallDir
  # 예전 자리(%APPDATA%\TimetableNotify 등)에 깔린 것은 지운다(새 자리로 옮김)
  foreach ($o in $OldDirs) { if ($o -ne $Dir) { Remove-Item -LiteralPath $o -Recurse -Force -ErrorAction SilentlyContinue } }
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  Copy-Item (Join-Path $Src 'notify.ps1') $Dir -Force
  Copy-Item (Join-Path $Src 'config.json') $Dir -Force
  foreach ($f in 'tray-on.ico', 'tray-off.ico') { if (Test-Path (Join-Path $Src $f)) { Copy-Item (Join-Path $Src $f) $Dir -Force } }
  Remove-Item (Join-Path $Dir 'state.json') -Force -ErrorAction SilentlyContinue
  Get-ChildItem $Dir | Unblock-File -ErrorAction SilentlyContinue

  # 시작 프로그램(내 계정만)
  $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $argLine = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$Dir\notify.ps1`""
  $startup = [Environment]::GetFolderPath('Startup')
  # 이름을 바꾸기 전('시간표 알림')에 만든 바로가기는 지운다(두 번 등록되지 않게)
  Remove-Item -LiteralPath (Join-Path $startup '시간표 알림.lnk') -Force -ErrorAction SilentlyContinue
  $link = Join-Path $startup '바꿀랑 알림.lnk'
  $ws = New-Object -ComObject WScript.Shell
  $lnk = $ws.CreateShortcut($link)
  $lnk.TargetPath = $ps
  $lnk.Arguments = $argLine
  $lnk.WindowStyle = 7
  $lnk.WorkingDirectory = $Dir
  $lnk.Description = '바꿀랑 교체 알림(작업 표시줄 트레이)'
  if (Test-Path "$Dir\tray-on.ico") { $lnk.IconLocation = "$Dir\tray-on.ico,0" }
  $lnk.Save()

  # 작업 폴더를 설치한 자리로 둔다(내려받아 푼 폴더가 '사용 중'으로 잡혀 지워지지 않는 일이 없게)
  Start-Process -FilePath $ps -ArgumentList $argLine -WindowStyle Hidden -WorkingDirectory $Dir
  [System.Windows.Forms.MessageBox]::Show("설치했습니다.`n`n작업 표시줄 오른쪽(시계 옆)에 코랄색 바꿀랑 아이콘(화살표 세 개가 도는 모양)이 생깁니다. 안 보이면 ^ 단추를 눌러 보세요.`n새 교체 신청·승인 소식이 오면 화면 오른쪽 아래에 알림 상자가 뜹니다(누를 때까지 남습니다).`n`n다음부터는 컴퓨터를 켜면 저절로 실행됩니다. 지금 내려받은 파일은 지워도 됩니다.`n`n설치한 곳: $Dir", $Title, 'OK', 'Information') | Out-Null
} catch {
  [System.Windows.Forms.MessageBox]::Show("설치하지 못했습니다.`n`n$($_.Exception.Message)", $Title, 'OK', 'Warning') | Out-Null
}
