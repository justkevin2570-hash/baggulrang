# 바꿀랑 PC 알림 설치: 내 계정 폴더(%APPDATA%\TimetableNotify)에 복사하고 시작 프로그램에 등록한 뒤 실행한다.
# 관리자 권한이 필요 없고, 이 PC의 다른 설정은 바꾸지 않는다.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$Src = $PSScriptRoot
$Dir = Join-Path $env:APPDATA 'TimetableNotify'
$Title = '바꿀랑 알림'

try {
  foreach ($f in 'notify.ps1', 'config.json') {
    if (-not (Test-Path (Join-Path $Src $f))) { throw "압축을 먼저 푼 뒤 install.cmd 를 실행해 주세요($f 이 없습니다)." }
  }
  # 이미 실행 중인 알림 프로그램은 끈다(새 연결 코드로 다시 시작)
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*TimetableNotify*notify.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Milliseconds 500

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
  $lnk.Description = '바꿀랑 교체 알림(작업 표시줄 트레이)'
  if (Test-Path "$Dir\tray-on.ico") { $lnk.IconLocation = "$Dir\tray-on.ico,0" }
  $lnk.Save()

  Start-Process -FilePath $ps -ArgumentList $argLine -WindowStyle Hidden
  [System.Windows.Forms.MessageBox]::Show("설치했습니다.`n`n작업 표시줄 오른쪽(시계 옆)에 코랄색 바꿀랑 아이콘(화살표 세 개가 도는 모양)이 생깁니다. 안 보이면 ^ 단추를 눌러 보세요.`n새 교체 신청·승인 소식이 오면 화면 오른쪽 아래에 알림 상자가 뜹니다(누를 때까지 남습니다).`n`n다음부터는 컴퓨터를 켜면 저절로 실행됩니다. 지금 내려받은 파일은 지워도 됩니다.", $Title, 'OK', 'Information') | Out-Null
} catch {
  [System.Windows.Forms.MessageBox]::Show("설치하지 못했습니다.`n`n$($_.Exception.Message)", $Title, 'OK', 'Warning') | Out-Null
}
