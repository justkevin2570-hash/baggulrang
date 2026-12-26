# 설치·업데이트·백업·되살리기가 함께 쓰는 값과 도움 함수.  . (Join-Path $PSScriptRoot "common.ps1") 로 불러 쓴다.
#
# 자리
#   프로젝트 폴더(이 폴더의 위)   : 프로그램 코드, .env(설정), runtime\(실행 폴더)
#   C:\BaggulrangData             : DB(baggulrang.db), backups\, logs\, caddy\  ← OneDrive 같은 동기화 폴더 밖 고정 자리
#     (다른 곳을 쓰려면 시스템 환경 변수 BAGGULRANG_DATA 에 폴더를 적는다. 예전 이름 TIMETABLE_DATA 도 읽는다)
#   예전 이름(timetable)으로 설치된 PC(C:\TimetableData, timetable.db, 작업 'timetable …')는
#   Move-OldNames 가 옮길 때까지 예전 자리를 그대로 쓰고, 설치 · 업데이트 · 서버가 켜질 때 저절로 옮긴다.

$Root = Split-Path -Parent $PSScriptRoot
$RuntimeDir = Join-Path $Root "runtime"
$Port = 3000
$Url = "http://localhost:$Port"
# 프로그램을 두는 기본 자리. 받은 ZIP 을 어디에 풀든 설치.cmd 가 여기로 복사해 설치한다(이미 설치된 PC 는 그 폴더 그대로)
$DefaultRoot = "C:\Baggulrang"

# 작업 스케줄러 · 방화벽 이름(예전 이름은 옮길 때와 지울 때 찾는다)
$ServerTask = "baggulrang server"
$BackupTask = "baggulrang backup"
$HttpsTask = "baggulrang https"
$OldServerTask = "timetable server"
$OldBackupTask = "timetable backup"
$OldHttpsTask = "timetable https"
$HttpFirewallRule = "baggulrang http"
$HttpsFirewallRule = "baggulrang https"
$OldHttpFirewallRule = "timetable http"
$OldHttpsFirewallRule = "timetable https"

# 자료 폴더
$OldDataDir = "C:\TimetableData"
$CustomDataDir = if ($env:BAGGULRANG_DATA) { $env:BAGGULRANG_DATA } elseif ($env:TIMETABLE_DATA) { $env:TIMETABLE_DATA } else { $null }
$NewDataDir = if ($CustomDataDir) { $CustomDataDir } else { "C:\BaggulrangData" }

# 폴더 안의 DB 파일: baggulrang.db (아직 옮기지 않아 예전 이름 timetable.db 만 있으면 그것)
function Get-DbFileIn([string]$dir) {
  $new = Join-Path $dir "baggulrang.db"
  $old = Join-Path $dir "timetable.db"
  if (-not (Test-Path -LiteralPath $new) -and (Test-Path -LiteralPath $old)) { return $old }
  return $new
}

# 자료 폴더 안의 자리들을 정한다(옮긴 뒤 다시 부른다)
function Set-DataPaths([string]$dir) {
  $script:DataDir = $dir
  $script:DbFile = Get-DbFileIn $dir
  $script:BackupDir = Join-Path $dir "backups"
  $script:LogDir = Join-Path $dir "logs"
  # HTTPS(Caddy): caddy.exe · 설정 · 인증서
  $script:CaddyDir = Join-Path $dir "caddy"
  $script:CaddyExe = Join-Path $script:CaddyDir "caddy.exe"
  $script:CaddyConfig = Join-Path $script:CaddyDir "Caddyfile"
}
Set-DataPaths $(if (-not $CustomDataDir -and -not (Test-Path -LiteralPath $NewDataDir) -and (Test-Path -LiteralPath $OldDataDir)) { $OldDataDir } else { $NewDataDir })

# 바꿀랑 프로그램 폴더가 맞는지(엉뚱한 폴더를 덮어쓰거나 지우지 않게): scripts\install.ps1 과 이름이 baggulrang(예전 timetable-app)인 package.json
function Test-AppFolder([string]$dir) {
  if (-not $dir -or -not (Test-Path -LiteralPath $dir -PathType Container)) { return $false }
  $full = [IO.Path]::GetFullPath($dir).TrimEnd('\')
  # 드라이브 맨 위, Windows · Program Files · 사용자 폴더 · 바탕화면 자체는 프로그램 폴더로 보지 않는다
  $never = @($env:SystemRoot, $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:USERPROFILE, [Environment]::GetFolderPath("Desktop")) | Where-Object { $_ } | ForEach-Object { $_.TrimEnd('\') }
  if ($full.Length -le 3 -or ($never -contains $full)) { return $false }
  if (-not (Test-Path -LiteralPath (Join-Path $full "scripts\install.ps1"))) { return $false }
  $pkg = Join-Path $full "package.json"
  if (-not (Test-Path -LiteralPath $pkg)) { return $false }
  return [bool]((Get-Content -LiteralPath $pkg -Raw -Encoding UTF8) -match '"name"\s*:\s*"(baggulrang|timetable-app)"')
}

# 작업 스케줄러 작업이 가리키는 프로그램 폴더(작업 폴더, 없으면 실행하는 스크립트 위치로). 없으면 $null
function Get-TaskFolder([string]$name) {
  $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if (-not $t) { return $null }
  foreach ($a in $t.Actions) {
    if ($a.WorkingDirectory -and (Test-AppFolder $a.WorkingDirectory)) { return [IO.Path]::GetFullPath($a.WorkingDirectory).TrimEnd('\') }
    if ($a.Arguments -match '-File\s+"([^"]+)"') {
      $d = Split-Path -Parent (Split-Path -Parent $Matches[1])
      if (Test-AppFolder $d) { return [IO.Path]::GetFullPath($d).TrimEnd('\') }
    }
  }
  return $null
}

# 이 PC 에 이미 설치된 프로그램 폴더(서버 작업, 없으면 자동 백업 작업이 가리키는 곳). 없으면 $null
function Get-InstalledFolder {
  foreach ($t in @($ServerTask, $OldServerTask, $BackupTask, $OldBackupTask)) {
    $d = Get-TaskFolder $t
    if ($d) { return $d }
  }
  return $null
}

function Say([string]$msg, [string]$color = "White") {
  Write-Host $msg -ForegroundColor $color
  # 진행 창이 열려 있으면 지금 하는 일 한 줄로도 보여 준다(▶ 단계 제목은 창의 단계 목록이 대신함)
  if ($global:UiStatus -and "$msg".Trim() -and -not "$msg".TrimStart().StartsWith("▶")) { $global:UiStatus.detail = "$msg".Trim(); Write-UiStatus }
}

# --- 진행 창(scripts/progress-window.ps1) ---------------------------------------------------------
# 일은 이 스크립트가 하고, 창은 상태 파일만 읽어 그린다. 창을 열지 못하면 지금처럼 검은 창에 보여 준다.
# 자세한 기록(이 창에 나오던 글)은 %TEMP%\baggulrang-ui\<이름>-<시각>.log 에 남긴다(창의 '기록 열기').
# 다른 스크립트(server-task.ps1 등)가 이 파일을 다시 불러도 열려 있는 진행 창과의 연결을 지우지 않게, 처음 한 번만 비운다
if (-not (Test-Path variable:global:UiStatus)) {
  $global:UiStatus = $null
  $global:UiStatusFile = $null
  $global:UiLogFile = $null
  $global:UiProcess = $null
}

# 상태를 새로 만든다. $steps: @(@("단계 이름", "덧붙임"), ...)
function New-UiStatus([string]$title, [string]$sub, [object[]]$steps) {
  $global:UiStatus = [ordered]@{
    title = $title; sub = $sub; phase = "running"; closeNote = ""; stuckNote = ""
    steps = @($steps | ForEach-Object { [ordered]@{ label = "$($_[0])"; note = "$($_[1])"; state = "wait"; right = "" } })
    detail = ""; message = ""; body = ""; url = ""; openUrl = ""; autoClose = 0
  }
}

# 상태 파일 쓰기(임시 파일에 쓴 뒤 바꿔 끼워 창이 반쯤 쓴 파일을 읽지 않게. 창이 읽는 중이면 잠깐 뒤 다시)
function Write-UiStatus {
  if (-not $global:UiStatus -or -not $global:UiStatusFile) { return }
  $tmp = "$global:UiStatusFile.tmp"
  for ($i = 0; $i -lt 10; $i++) {
    try {
      $global:UiStatus | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $tmp -Encoding UTF8
      Move-Item -LiteralPath $tmp -Destination $global:UiStatusFile -Force
      return
    } catch { Start-Sleep -Milliseconds 100 }
  }
}

# 이 스크립트의 검은 창 보이기/숨기기(진행 창이 열리면 숨기고, 진행 창이 없어졌는데 알릴 것이 있으면 다시 보인다)
function Set-ConsoleVisible([bool]$visible) {
  try {
    if (-not ("BgUi.Con" -as [type])) {
      Add-Type -Namespace BgUi -Name Con -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);'
    }
    $h = [BgUi.Con]::GetConsoleWindow()
    if ($h -ne [IntPtr]::Zero) { [void][BgUi.Con]::ShowWindow($h, $(if ($visible) { 9 } else { 0 })) }
  } catch { }
}

function Test-UiAlive { [bool]($global:UiProcess -and -not $global:UiProcess.HasExited) }

# 진행 창을 연다. 열리면 검은 창을 숨기고 $true, 못 열면 검은 창 그대로 $false
function Start-ProgressWindow([string]$name, [string]$title, [string]$sub, [object[]]$steps) {
  # 이미 열려 있으면(설치가 받은 폴더에서 설치 폴더로 옮겨 이어 갈 때) 그 창을 그대로 쓴다
  if ($global:UiStatus -and (Test-UiAlive)) { return $true }
  $dir = Join-Path $env:TEMP "baggulrang-ui"
  New-Item -ItemType Directory -Force $dir | Out-Null
  Get-ChildItem -LiteralPath $dir -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } | Remove-Item -Force -ErrorAction SilentlyContinue
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  $global:UiLogFile = Join-Path $dir "$name-$stamp.log"
  try { Start-Transcript -LiteralPath $global:UiLogFile -Force | Out-Null } catch { }
  $global:UiStatusFile = Join-Path $dir "$name-$stamp.json"
  New-UiStatus $title $sub $steps
  Write-UiStatus
  try {
    # 창 스크립트와 그림은 임시 폴더에 복사해 거기서 연다(지우거나 바꿔 끼우는 프로젝트 폴더를 창이 붙잡지 않게)
    $app = Join-Path $dir "app"
    New-Item -ItemType Directory -Force $app | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "progress-window.ps1") -Destination $app -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "baggulrang.ico") -Destination $app -Force -ErrorAction SilentlyContinue
    Copy-Item -LiteralPath (Join-Path $Root "public\icon-192.png") -Destination $app -Force -ErrorAction SilentlyContinue
    $win = Join-Path $app "progress-window.ps1"
    $a = @("-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", "`"$win`"", "-Status", "`"$global:UiStatusFile`"", "-Log", "`"$global:UiLogFile`"", "-Owner", "$PID")
    $global:UiProcess = Start-Process powershell.exe -WindowStyle Hidden -PassThru -WorkingDirectory $env:TEMP -ArgumentList ($a -join " ")
    Start-Sleep -Milliseconds 1500
    if ($global:UiProcess.HasExited) { throw "창이 바로 닫혔습니다" }
    Set-ConsoleVisible $false
    return $true
  } catch {
    $global:UiStatus = $null; $global:UiProcess = $null
    # 작업 표시줄로 내려 연 검은 창을 다시 보이게
    Set-ConsoleVisible $true
    Say "진행 창을 열지 못해 이 창에 보여 줍니다($($_.Exception.Message))." Yellow
    return $false
  }
}

# 진행 창에서 묻는다. $ask: @{ title; body; info = @(@("이름", "값")…) (한 줄뿐이면 @(, @("이름", "값"))); fields = @(@{ id; label; type = "password"?; value }…);
#   error; foot; buttons = @(@{ id; label; primary = $true }…) }
# 돌려주는 값: @{ button = 누른 버튼 id; fields = @{ id = 값 } } (비밀번호 칸도 풀어서). 창을 닫았으면 button = "__close".
# 창이 없으면(열지 못했거나 사라짐) $null: 부르는 쪽이 검은 창에서 묻는다
function Ask-Ui([hashtable]$ask) {
  if (-not $global:UiStatus -or -not (Test-UiAlive)) { return $null }
  $ansFile = "$global:UiStatusFile.answer"
  Remove-Item -LiteralPath $ansFile -Force -ErrorAction SilentlyContinue
  $id = [guid]::NewGuid().ToString("N")
  $global:UiStatus.phase = "ask"; $global:UiStatus["ask"] = $ask; $global:UiStatus["askId"] = $id
  Write-UiStatus
  $result = $null
  while (-not $result) {
    Start-Sleep -Milliseconds 200
    if (Test-Path -LiteralPath $ansFile) {
      try { $a = Get-Content -LiteralPath $ansFile -Raw -Encoding UTF8 | ConvertFrom-Json } catch { continue }
      Remove-Item -LiteralPath $ansFile -Force -ErrorAction SilentlyContinue
      if ("$($a.askId)" -ne $id) { continue }
      $fields = @{}
      if ($a.fields) { foreach ($p in $a.fields.PSObject.Properties) { $fields[$p.Name] = "$($p.Value)" } }
      if ($a.secret) {
        foreach ($p in $a.secret.PSObject.Properties) {
          try {
            $ss = ConvertTo-SecureString "$($p.Value)"
            $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($ss)
            try { $fields[$p.Name] = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
          } catch { $fields[$p.Name] = "" }
        }
      }
      $result = @{ button = "$($a.button)"; fields = $fields }
    } elseif (-not (Test-UiAlive)) {
      break
    }
  }
  $global:UiStatus.phase = "running"; $global:UiStatus.Remove("ask"); $global:UiStatus.Remove("askId")
  Write-UiStatus
  if (-not $result) { Set-ConsoleVisible $true }
  return $result
}

# 실패를 진행 창에 알린다(첫 줄은 굵게, 나머지는 그 아래. '위의 기록'은 창의 '기록 열기'로).
# 진행 창이 살아 있어 사람이 볼 수 있으면 $true. 아니면 검은 창을 다시 보이게 하고 $false(부르는 쪽이 검은 창에 알림)
function Complete-UiFailure([string]$msg, [string]$sub = "멈췄습니다.", [string]$right = "멈춤") {
  if (-not $global:UiStatus) { return $false }
  Write-Host $msg -ForegroundColor Red
  $lines = @(("$msg" -replace "위의 (기록|문구)", "'기록 열기'의 기록") -split "`n" | Where-Object { $_.Trim() })
  if (-not $lines) { $lines = @($sub) }
  if (Complete-ProgressWindow "failed" $sub $lines[0] (($lines | Select-Object -Skip 1) -join "`n") -failRight $right) { return $true }
  Set-ConsoleVisible $true
  return $false
}

# n 번째 단계(1부터)를 시작한다: 그 앞의 단계는 '완료'(건너뛴 것은 그대로)
function Set-UiStep([int]$n, [string]$detail = "") {
  if (-not $global:UiStatus) { return }
  $steps = $global:UiStatus.steps
  for ($i = 0; $i -lt $steps.Count; $i++) {
    if ($i -lt $n - 1 -and $steps[$i].state -in @("wait", "now")) { $steps[$i].state = "done"; $steps[$i].right = "완료" }
    elseif ($i -eq $n - 1) { $steps[$i].state = "now"; $steps[$i].right = "" }
  }
  $global:UiStatus.detail = $detail
  Write-UiStatus
}

function Set-UiStepState([int]$n, [string]$state, [string]$right = "") {
  if (-not $global:UiStatus) { return }
  $global:UiStatus.steps[$n - 1].state = $state; $global:UiStatus.steps[$n - 1].right = $right
  Write-UiStatus
}

# 끝을 알린다. $phase: done / failed. 진행 창이 살아 있어 사람이 볼 수 있으면 $true(부르는 쪽은 검은 창에서 기다리지 않고 끝냄)
function Complete-ProgressWindow([string]$phase, [string]$sub, [string]$message, [string]$body = "", [string]$url = "", [string]$openUrl = "", [int]$autoClose = 0, [string]$failRight = "멈춤") {
  if (-not $global:UiStatus) { return $false }
  foreach ($st in $global:UiStatus.steps) {
    if ($st.state -eq "now") { if ($phase -eq "done") { $st.state = "done"; $st.right = "완료" } else { $st.state = "fail"; $st.right = $failRight } }
  }
  $global:UiStatus.phase = $phase; $global:UiStatus.sub = $sub
  $global:UiStatus.message = $message; $global:UiStatus.body = $body
  $global:UiStatus.url = $url; $global:UiStatus.openUrl = $openUrl; $global:UiStatus.autoClose = $autoClose
  Write-UiStatus
  try { Stop-Transcript | Out-Null } catch { }
  $alive = Test-UiAlive
  $global:UiStatus = $null
  return $alive
}

# 바로가기에 쓸 아이콘 파일. 윈도우는 아이콘을 파일 경로로 기억해 두므로(아이콘 캐시), 같은 경로의 파일 내용만 바뀌면
# 바탕화면에 예전 그림이 계속 남는다. 그래서 내용 해시를 이름에 붙여 자료 폴더에 복사해 두고 그 경로를 쓴다(아이콘이 바뀌면 경로도 바뀜).
function Get-ShortcutIcon {
  $src = Join-Path $PSScriptRoot "baggulrang.ico"
  if (-not (Test-Path $src)) { return $null }
  try {
    $hash = (Get-FileHash -Path $src -Algorithm SHA256).Hash.Substring(0, 8).ToLower()
    $dir = Join-Path $DataDir "icons"
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $dst = Join-Path $dir "baggulrang-$hash.ico"
    if (-not (Test-Path $dst)) {
      Copy-Item $src $dst -Force
      Get-ChildItem $dir -Filter "baggulrang-*.ico" | Where-Object { $_.FullName -ne $dst } | Remove-Item -Force -ErrorAction SilentlyContinue
    }
    return $dst
  } catch { return $src }
}

# 바탕화면 바로가기는 세 개: '바꿀랑 (관리자)' · '바꿀랑 (교사)' · '바꿀랑 업데이트'.
# 관리자 선생님이 이 PC 에서 관리자 아이디와 본인 교사 아이디를 함께 쓰도록, 두 주소를 다르게 둔다
# (로그인은 주소의 호스트마다 따로 기억되므로 localhost 와 이 PC 의 IP 로 열면 서로 로그아웃되지 않는다).
$AdminShortcutName = "바꿀랑 (관리자).url"
$TeacherShortcutName = "바꿀랑 (교사).url"
# 예전 바로가기(이름 바꾸기 전 '시간표 …' 포함). 설치·업데이트 때 지운다
$OldShortcutNames = @("바꿀랑 열기.url", "바꿀랑 백업.lnk", "바꿀랑 백업 폴더.lnk", "시간표 열기.url", "시간표 업데이트.lnk", "시간표 백업.lnk", "시간표 백업 폴더.lnk")

# 이 PC 의 교내망 IPv4 주소(기본 게이트웨이가 있고 켜져 있는 연결의 첫 주소). 없으면 $null
function Get-LanIp {
  try {
    Get-NetIPConfiguration -ErrorAction Stop |
      Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq "Up" } |
      ForEach-Object { $_.IPv4Address.IPAddress } | Select-Object -First 1
  } catch { $null }
}

# 교사 바로가기 주소: HTTPS 를 켰으면 그 주소(http 로는 로그인 쿠키가 안 붙음), 아니면 http://(이 PC IP):포트
function Get-TeacherUrl {
  $cfg = Read-DotEnv (Join-Path $Root ".env")
  if ($cfg["DOMAIN"] -and $cfg["INSECURE_COOKIES"] -ne "1" -and (Test-HttpsTask)) { return "https://$($cfg["DOMAIN"])/" }
  $ip = Get-LanIp
  if ($ip) { return "http://${ip}:$Port/" }
  return $null
}

# 바탕화면 인터넷 바로가기(.url) 하나를 만든다
function Write-UrlShortcut([string]$name, [string]$url) {
  $lines = @("[InternetShortcut]", "URL=$url")
  $ico = Get-ShortcutIcon
  if ($ico) { $lines += @("IconFile=$ico", "IconIndex=0") }
  # .url 은 ANSI(한국어 Windows 면 CP949)로 읽으므로 Default 로 쓴다(폴더 이름에 한글이 있어도 아이콘을 찾게)
  Set-Content -Path (Join-Path ([Environment]::GetFolderPath("Desktop")) $name) -Value $lines -Encoding Default
}

# '바꿀랑 (관리자)'·'바꿀랑 (교사)' 를 지금 주소로 만든다(설치·업데이트·HTTPS 켜고 끌 때).
# 관리자는 늘 이 PC 의 localhost(HTTPS 를 켜도 localhost 는 브라우저가 안전한 곳으로 보아 로그인된다).
# 이 PC 의 IP 가 바뀌어도 '바꿀랑 업데이트' 를 한 번 누르면 교사 바로가기가 새 주소로 맞춰진다.
function Write-UrlShortcuts {
  Write-UrlShortcut $AdminShortcutName "$Url/"
  $t = Get-TeacherUrl
  if ($t) { Write-UrlShortcut $TeacherShortcutName $t }
  else { Say "  이 PC의 교내망 주소를 찾지 못해 '바꿀랑 (교사)' 바로가기는 만들지 않았습니다(랜선 연결 뒤 '바꿀랑 업데이트')." Yellow }
}

# 바탕화면 바로가기 세 개를 만들고 예전 바로가기는 지운다(설치·업데이트 때).
function Write-DesktopShortcuts {
  $desk = [Environment]::GetFolderPath("Desktop")
  Write-UrlShortcuts
  $ico = Get-ShortcutIcon
  $sh = New-Object -ComObject WScript.Shell
  # 창은 남기지 않는다: 성공하면 몇 초 뒤 저절로 닫히고, 실패하면 Enter 를 누를 때까지 남는다(update.ps1 이 처리)
  $lnk = $sh.CreateShortcut((Join-Path $desk "바꿀랑 업데이트.lnk"))
  $lnk.TargetPath = "powershell.exe"
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $PSScriptRoot "update.ps1")`""
  $lnk.WorkingDirectory = $Root
  # 관리자 권한을 묻기 전 잠깐 뜨는 검은 창은 작업 표시줄로(진행은 진행 창이 보여 줌)
  $lnk.WindowStyle = 7
  if ($ico) { $lnk.IconLocation = "$ico,0" }
  $lnk.Save()
  foreach ($n in $OldShortcutNames) { Remove-Item -LiteralPath (Join-Path $desk $n) -Force -ErrorAction SilentlyContinue }
  # 자료 폴더를 옮긴 뒤 예전 자리에 아이콘만 남았으면(예전 업데이트 프로그램이 다시 만든 것) 지운다
  if ($DataDir -ne $OldDataDir -and (Test-Path -LiteralPath $OldDataDir)) {
    $left = @(Get-ChildItem -LiteralPath $OldDataDir -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne "icons" })
    if (-not $left) { Remove-Item -LiteralPath $OldDataDir -Recurse -Force -ErrorAction SilentlyContinue }
  }
  # 바탕화면 아이콘 다시 그리기
  try { & (Join-Path $env:SystemRoot "System32\ie4uinit.exe") -show } catch {}
}

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}

function Test-IsAdmin {
  ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

# 관리자 권한이 아니면 같은 스크립트를 관리자 권한으로 다시 열고 이 창은 끝낸다.
# 다시 연 창은 기본으로 끝나도 남겨 두고(결과를 읽게), 부르는 쪽이 $AutoCloseWindow = $true 면 남기지 않는다(스크립트가 직접 닫음).
function Restart-AsAdmin([string]$scriptPath, [string[]]$extraArgs = @()) {
  if (Test-IsAdmin) { return }
  # 덧붙일 인수가 없을 때 $(if ...) 가 빈 배열 대신 $null 을 넘겨 Start-Process 가 멈췄다: 빈 값은 빼고 한 줄로 넘긴다
  $noExit = if ($script:AutoCloseWindow -or $global:AutoCloseWindow) { @() } else { @("-NoExit") }
  $a = @("-NoProfile", "-ExecutionPolicy", "Bypass") + $noExit + @("-File", "`"$scriptPath`"") + @($extraArgs | Where-Object { $_ })
  # 진행 창을 쓰는 스크립트($RestartMinimized)는 관리자 창을 작업 표시줄로 열어 진행 창이 뜨기 전에도 검은 창이 가리지 않게 한다
  $style = if ($script:RestartMinimized -or $global:RestartMinimized) { "Minimized" } else { "Normal" }
  Start-Process powershell.exe -Verb RunAs -WindowStyle $style -ArgumentList ($a -join " ")
  # 예전 바로가기(-NoExit)로 열린 창도 닫히게 프로세스를 끝낸다
  [Environment]::Exit(0)
}

# 관리자 창을 남기지 않는 스크립트($AutoCloseWindow)가 끝낼 때: 다 되면 몇 초 뒤 닫고, 실패하면 Enter 를 기다렸다 닫는다
# 진행 창이 열려 있으면 그 창에 알리고 끝낸다($message: 다 됐을 때 창에 크게 보일 말)
function Close-Done([int]$seconds = 5, [string]$message = "", [string]$body = "", [string]$sub = "모두 끝났습니다.", [string]$openUrl = "") {
  if ($global:UiStatus) {
    if (Complete-ProgressWindow "done" $sub $(if ($message) { $message } else { "마쳤습니다." }) $body "" $openUrl -autoClose $seconds) { exit 0 }
    Set-ConsoleVisible $true
  }
  Say "${seconds}초 뒤 이 창은 저절로 닫힙니다." Gray; Start-Sleep -Seconds $seconds; exit 0
}
function Close-Failed([string]$msg) {
  if ($global:UiStatus -and (Complete-UiFailure $msg $(if ($global:UiFailSub) { $global:UiFailSub } else { "멈췄습니다." }))) { exit 1 }
  if ($msg) { Say $msg Red }; Read-Host "Enter를 누르면 창이 닫힙니다" | Out-Null; exit 1
}

# node.exe 위치(없으면 $null)
function Find-Node {
  Refresh-Path
  $c = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($c) { return $c.Source }
  $p = Join-Path $env:ProgramFiles "nodejs\node.exe"
  if (Test-Path $p) { return $p }
  return $null
}

# OneDrive·Dropbox·Google Drive 처럼 인터넷으로 동기화되는 폴더인지
function Test-SyncedPath([string]$path) {
  $full = [IO.Path]::GetFullPath($path)
  foreach ($v in @($env:OneDrive, $env:OneDriveCommercial, $env:OneDriveConsumer)) {
    if ($v -and $full.StartsWith($v, [StringComparison]::OrdinalIgnoreCase)) { return $true }
  }
  return ($full -match '\\(OneDrive|Dropbox|Google Drive|iCloudDrive|NAVER MYBOX|MYBOX)')
}

# .env 의 KEY=VALUE 를 이 창의 환경 변수로(이미 정해져 있으면 그대로)
function Import-DotEnv([string]$file) {
  if (-not (Test-Path $file)) { return }
  foreach ($line in Get-Content $file -Encoding UTF8) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
      $k = $Matches[1]; $v = $Matches[2].Trim('"').Trim("'")
      if (-not [Environment]::GetEnvironmentVariable($k)) { [Environment]::SetEnvironmentVariable($k, $v) }
    }
  }
}

# 앱 서버 멈추기: 작업 스케줄러 작업과, 그 작업이 띄운 node 를 모두 끝낸다
function Stop-AppServer {
  foreach ($t in @($ServerTask, $OldServerTask)) { Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue }
  $mine = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.CommandLine -and (($_.Name -eq "node.exe" -and $_.CommandLine -like "*$RuntimeDir*") -or ($_.Name -eq "powershell.exe" -and $_.CommandLine -like "*run-server.ps1*"))
  }
  foreach ($p in $mine) { if ($p.ProcessId -ne $PID) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }
  for ($i = 0; $i -lt 30; $i++) {
    if (-not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) { return }
    Start-Sleep -Milliseconds 500
  }
}

# 서버 켜기(아직 예전 이름 작업만 있는 PC 는 그것으로)
function Start-AppServer {
  if (Get-ScheduledTask -TaskName $ServerTask -ErrorAction SilentlyContinue) { Start-ScheduledTask -TaskName $ServerTask }
  else { Start-ScheduledTask -TaskName $OldServerTask }
}

# 앱이 열릴 때까지 기다린다(열리면 $true)
function Wait-AppReady([int]$seconds = 120) {
  for ($i = 0; $i -lt $seconds; $i += 2) {
    try { $r = Invoke-WebRequest -Uri "$Url/login" -UseBasicParsing -TimeoutSec 5; if ($r.StatusCode -eq 200) { return $true } } catch { }
    Start-Sleep -Seconds 2
  }
  return $false
}

# 서버 로그 끝부분(문제를 알릴 때)
function Show-ServerLog([int]$lines = 30) {
  foreach ($f in @("server.log", "server-error.log", "run-server.log")) {
    $p = Join-Path $LogDir $f
    if (Test-Path $p) { Say "--- $p ---" Yellow; Get-Content $p -Tail $lines -Encoding UTF8 | Out-Host }
  }
}

# 데이터 폴더 만들기: 서버(SYSTEM)와 지금 사용자가 모두 읽고 쓸 수 있게
function Initialize-DataDir {
  if (Test-SyncedPath $DataDir) { throw "자료 폴더($DataDir)가 OneDrive 같은 동기화 폴더 안에 있습니다. 학생·선생님 자료가 학교 밖으로 나가지 않도록 다른 위치를 지정하세요." }
  foreach ($d in @($DataDir, $BackupDir, $LogDir)) { New-Item -ItemType Directory -Force $d | Out-Null }
  $me = "$env:USERDOMAIN\$env:USERNAME"
  cmd /c "icacls `"$DataDir`" /grant `"${me}:(OI)(CI)M`" /grant `"*S-1-5-18:(OI)(CI)F`" /grant `"*S-1-5-32-544:(OI)(CI)F`" >nul 2>&1" | Out-Null
}

# 이 PC 의 Node.js 가 Windows 에 등록된 인증서를 쓸 수 있는지(22.15 · 23.8 · 24 이상)
# 학교망 보안 장비가 https 를 가로채 검사하면, 그 장비의 인증서는 Windows 에만 등록돼 있어 Node.js 가 연결을 거절한다
function Test-NodeSystemCa {
  cmd /c "node --use-system-ca -e 0 >nul 2>&1"
  return ($LASTEXITCODE -eq 0)
}

# 코드에서 실행 폴더 만들기(npm ci → next build → runtime.new). 서버는 켜진 채로 해도 된다
function Build-Runtime {
  Push-Location $Root
  $oldOptions = $env:NODE_OPTIONS
  try {
    if ("$oldOptions" -notmatch "--use-system-ca" -and (Test-NodeSystemCa)) { $env:NODE_OPTIONS = "$oldOptions --use-system-ca".Trim() }
    Say "  필요한 부품 받는 중…(npm ci, 처음에는 몇 분)"
    cmd /c "npm ci --no-audit --no-fund --loglevel=error"
    if ($LASTEXITCODE -ne 0) { throw "부품을 받지 못했습니다(npm ci). 인터넷 연결을 확인하세요." }
    Say "  앱 만드는 중…(next build, 1~5분)"
    $env:NEXT_TELEMETRY_DISABLED = "1"
    cmd /c "npm run build:runtime"
    if ($LASTEXITCODE -ne 0) { throw "앱을 만들지 못했습니다(npm run build:runtime). 위의 오류 문구를 관리하는 분께 보여 주세요." }
  } finally { $env:NODE_OPTIONS = $oldOptions; Pop-Location }
}

# ── GitHub 이 미리 만들어 둔 실행 폴더 ──
# master 에 바뀐 것이 올라가면 GitHub(Windows)이 실행 폴더를 만들어 Releases '내려받기'에 올린다(.github/workflows/release-zip.yml).
#   runtime.json            : 어느 커밋으로 만들었는지(commit), 확인값(sha256), 크기(size), 만든 때(built)
#   baggulrang-runtime.zip  : 실행 폴더(runtime) 그대로
# 같은 것을 저장소의 runtime · runtime-info 가지로도 올린다(scripts/publish-runtime.sh).
# 업데이트·설치는 ① git 으로 바뀐 파일만 받고(코드를 받는 것과 같은 통로라, Releases 를 막는 학교망에서도 된다)
#   ② 안 되면 Releases 의 ZIP 을 통째로 받고 ③ 그것도 안 되면 이 PC 에서 직접 만든다(Build-Runtime, 몇 분).
#   ① · ② 모두 이 코드와 같은 커밋으로 만든 것일 때만 쓴다.
$RepoSlug = "justkevin2570-hash/baggulrang"
$ReleaseBase = "https://github.com/$RepoSlug/releases/download/download"
$RuntimeZipName = "baggulrang-runtime.zip"
$RuntimeGitUrl = "https://github.com/$RepoSlug.git"
# 받은 실행 폴더를 모아 두는 git 저장소(다음에 바뀐 파일만 받으려고). 지워도 되고, 지우면 다음에 전체를 다시 받는다
$RuntimeStore = Join-Path $Root "runtime.git"

function Enable-Tls12 { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 }

# 파일 하나 받기(진행 막대를 끄지 않으면 PowerShell 5.1 은 몇 배 느려진다)
function Save-Url([string]$url, [string]$file, [int]$timeout = 60) {
  Enable-Tls12
  $old = $ProgressPreference
  $ProgressPreference = "SilentlyContinue"
  try { Invoke-WebRequest -Uri $url -OutFile $file -UseBasicParsing -TimeoutSec $timeout } finally { $ProgressPreference = $old }
}

# 위 저장소에서 git 을 돌린다(PowerShell 5.1 은 git 의 오류 출력을 오류로 바꿔 멈추므로 cmd 로). 결과 번호는 $LASTEXITCODE
#   1분 동안 거의 받지 못하면 그만둔다(학교망이 조용히 막을 때 끝없이 기다리지 않게)
function Invoke-StoreGit([string]$arguments) {
  $env:GIT_TERMINAL_PROMPT = "0"
  cmd /c "git --git-dir=`"$RuntimeStore`" -c safe.directory=* -c core.longpaths=true -c core.autocrlf=false -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 $arguments 2>&1"
}

# 저장소가 없으면 만든다. 조각이 많이 쌓였으면 비우고 새로 시작한다. git 이 없으면 $false
function Initialize-RuntimeStore([switch]$Reset) {
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { return $false }
  $packs = @(Get-ChildItem (Join-Path $RuntimeStore "objects\pack") -Filter "*.pack" -ErrorAction SilentlyContinue).Count
  if ((Test-Path $RuntimeStore) -and ($Reset -or $packs -gt 60 -or -not (Test-Path (Join-Path $RuntimeStore "HEAD")))) { Remove-Item -Recurse -Force $RuntimeStore }
  if (Test-Path $RuntimeStore) { return $true }
  cmd /c "git init -q --bare `"$RuntimeStore`" >nul 2>&1"
  if ($LASTEXITCODE -ne 0) { return $false }
  $null = Invoke-StoreGit "config gc.auto 0"
  # 파일을 만든 그대로 풀게(줄 끝을 바꾸지 않는다)
  New-Item -ItemType Directory -Force (Join-Path $RuntimeStore "info") | Out-Null
  [IO.File]::WriteAllText((Join-Path $RuntimeStore "info\attributes"), "* -text -filter -ident`n")
  return $true
}

# runtime-info 가지의 runtime.json 을 git 으로 읽는다. 안 되면 $null
function Get-GitManifest {
  try {
    if (-not (Initialize-RuntimeStore)) { return $null }
    $fetch = "fetch -q --depth 1 $RuntimeGitUrl +refs/heads/runtime-info:refs/heads/info"
    $out = Invoke-StoreGit $fetch
    if ($LASTEXITCODE -ne 0) {
      # 인터넷은 되는데 받지 못했으면 이 저장소가 망가진 것이다(받는 중에 PC 가 꺼진 경우 등): 비우고 한 번 더
      $null = Invoke-StoreGit "ls-remote --exit-code $RuntimeGitUrl refs/heads/runtime-info"
      if ($LASTEXITCODE -ne 0) { Write-Host "  (git 으로 새 버전 정보를 받지 못했습니다: $("$out".Trim()))"; return $null }
      if (-not (Initialize-RuntimeStore -Reset)) { return $null }
      $null = Invoke-StoreGit $fetch
      if ($LASTEXITCODE -ne 0) { return $null }
    }
    $json = (Invoke-StoreGit "show refs/heads/info:runtime.json") -join "`n"
    if ($LASTEXITCODE -ne 0) { return $null }
    $m = $json | ConvertFrom-Json
    if ("$($m.commit)" -notmatch '^[0-9a-f]{40}$' -or "$($m.runtime)" -notmatch '^[0-9a-f]{40}$' -or "$($m.sha256)" -notmatch '^[0-9a-f]{64}$') { return $null }
    return $m
  } catch { Write-Host "  (git 으로 새 버전 정보를 받지 못했습니다: $($_.Exception.Message))"; return $null }
}

# git 으로 바뀐 파일만 받아 runtime.new 를 만든다. 되면 $true
function Install-GitRuntime($manifest, [string]$commit) {
  if ("$($manifest.runtime)" -notmatch '^[0-9a-f]{40}$') { return $false }
  $new = Join-Path $Root "runtime.new"
  try {
    if (-not (Initialize-RuntimeStore)) { return $false }
    $null = Invoke-StoreGit "rev-parse -q --verify refs/heads/current"
    if ($LASTEXITCODE -eq 0) { Say "  새 버전에서 바뀐 파일만 받는 중…" }
    else { Say "  새 버전 받는 중…(이번에는 전체 약 30MB, 다음부터는 바뀐 파일만)" }
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $out = Invoke-StoreGit "fetch -q --depth 1 $RuntimeGitUrl +$($manifest.runtime):refs/heads/current"
    if ($LASTEXITCODE -ne 0) { throw "$out".Trim() }
    $got = [math]::Round($watch.Elapsed.TotalSeconds)
    if (Test-Path $new) { Remove-Item -Recurse -Force $new }
    New-Item -ItemType Directory -Force $new | Out-Null
    Remove-Item (Join-Path $RuntimeStore "index"), (Join-Path $RuntimeStore "index.lock") -Force -ErrorAction SilentlyContinue
    $out = Invoke-StoreGit "--work-tree=`"$new`" -c checkout.workers=0 read-tree --reset -u refs/heads/current"
    if ($LASTEXITCODE -ne 0) { throw "$out".Trim() }
    # 빠진 파일이 없는지(백신이 지운 경우 등)와 이 코드로 만든 것인지
    $missing = @(Invoke-StoreGit "--work-tree=`"$new`" ls-files --deleted" | Where-Object { "$_".Trim() })
    if ($LASTEXITCODE -ne 0 -or $missing.Count) { throw "빠진 파일이 있습니다($($missing.Count)개)." }
    if (-not (Test-Path (Join-Path $new "server.js")) -or (Get-RuntimeCommit $new) -ne $commit) { throw "받은 새 버전이 온전하지 않습니다." }
    Say "  받았습니다(받기 ${got}초, 풀기 $([math]::Round($watch.Elapsed.TotalSeconds) - $got)초 · 버전 맞음)." Green
    return $true
  } catch {
    Say "  바뀐 파일만 받지 못해 전체를 받습니다: $($_.Exception.Message)" Yellow
    # 저장소가 망가졌을 수 있으니 다음에는 새로 시작한다
    Remove-Item -Recurse -Force $new, $RuntimeStore -ErrorAction SilentlyContinue
    return $false
  }
}

# runtime.json 읽기(git 으로, 안 되면 Releases 에서). 못 읽거나 모양이 이상하면 $null(이유는 $global:ManifestError 에: Get-Runtime 이 화면과 기록에 남긴다)
function Get-RuntimeManifest {
  $m = Get-GitManifest
  if ($m) { $global:ManifestError = $null; return $m }
  $tmp = Join-Path $env:TEMP ("baggulrang-runtime-" + [guid]::NewGuid().ToString("N") + ".json")
  try {
    $global:ManifestError = "받은 내용이 올바르지 않습니다."
    Save-Url "$ReleaseBase/runtime.json" $tmp 30
    $m = Get-Content $tmp -Raw -Encoding UTF8 | ConvertFrom-Json
    if ("$($m.commit)" -notmatch '^[0-9a-f]{40}$' -or "$($m.sha256)" -notmatch '^[0-9a-f]{64}$') { return $null }
    $global:ManifestError = $null
    return $m
  } catch { $global:ManifestError = $_.Exception.Message; return $null } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}

# 실행 폴더 이름표(BUILD.txt)에 적힌 커밋. 없으면 $null(예전 버전이 만든 실행 폴더)
function Get-RuntimeCommit([string]$dir = $RuntimeDir) {
  $f = Join-Path $dir "BUILD.txt"
  if (-not (Test-Path $f)) { return $null }
  if ((Get-Content $f -Raw -Encoding UTF8) -match 'commit:\s*([0-9a-f]{40})') { return $Matches[1] }
  return $null
}

# 프로그램 폴더 코드의 커밋: GitHub 에 연결된 폴더는 git 으로, ZIP 으로 받은 폴더는 scripts\COMMIT.txt 로. 모르면 $null
function Get-CodeCommit {
  if ((Test-Path (Join-Path $Root ".git")) -and (Get-Command git -ErrorAction SilentlyContinue)) {
    $c = "$(cmd /c "git -C `"$Root`" rev-parse HEAD 2>nul")".Trim()
    if ($LASTEXITCODE -eq 0 -and $c -match '^[0-9a-f]{40}$') { return $c }
  }
  $f = Join-Path $PSScriptRoot "COMMIT.txt"
  if (Test-Path $f) { $c = (Get-Content $f -Raw).Trim(); if ($c -match '^[0-9a-f]{40}$') { return $c } }
  return $null
}

# GitHub 이 만들어 둔 실행 폴더를 받아 runtime.new 로 푼다. 이 코드($commit)로 만든 것이고 확인값이 맞을 때만. 되면 $true
function Install-PrebuiltRuntime($manifest, [string]$commit) {
  if (-not $commit -or -not $manifest) { return $false }
  if ($manifest.commit -ne $commit) { Say "  GitHub에 만들어 둔 것은 다른 버전($("$($manifest.commit)".Substring(0, 7)))이라 쓰지 않습니다." Yellow; return $false }
  if ($env:PROCESSOR_ARCHITECTURE -ne "AMD64") { Say "  이 PC($env:PROCESSOR_ARCHITECTURE)에 맞게 미리 만든 것이 없습니다." Yellow; return $false }
  if (Install-GitRuntime $manifest $commit) { return $true }
  $new = Join-Path $Root "runtime.new"
  $tmp = Join-Path $env:TEMP ("baggulrang-runtime-" + [guid]::NewGuid().ToString("N") + ".zip")
  try {
    $mb = [math]::Max(1, [math]::Round([double]$manifest.size / 1MB))
    Say "  GitHub이 만들어 둔 새 버전 받는 중…(${mb}MB)"
    Save-Url "$ReleaseBase/$RuntimeZipName" $tmp 900
    # 받은 파일이 runtime.json 에 적힌 것과 같은지(중간에 끊기거나 바뀐 파일은 쓰지 않는다)
    $hash = (Get-FileHash -Path $tmp -Algorithm SHA256).Hash.ToLower()
    if ($hash -ne $manifest.sha256) { Say "  받은 파일의 확인값이 맞지 않아 쓰지 않습니다." Yellow; return $false }
    if (Test-Path $new) { Remove-Item -Recurse -Force $new }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($tmp, $new)
    if (-not (Test-Path (Join-Path $new "server.js")) -or (Get-RuntimeCommit $new) -ne $commit) {
      Remove-Item -Recurse -Force $new -ErrorAction SilentlyContinue
      Say "  받은 새 버전이 온전하지 않아 쓰지 않습니다." Yellow
      return $false
    }
    Say "  받았습니다(확인값 · 버전 맞음)." Green
    return $true
  } catch {
    Remove-Item -Recurse -Force $new -ErrorAction SilentlyContinue
    Say "  GitHub이 만들어 둔 새 버전을 받지 못했습니다: $($_.Exception.Message)" Yellow
    return $false
  } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}

# 실행 폴더(runtime.new) 준비: GitHub 이 만들어 둔 것을 받고(1분 안팎), 안 되면 이 PC 에서 직접 만든다(몇 분)
function Get-Runtime([string]$commit, $manifest = $null) {
  if ($commit) {
    if (-not $manifest) { $manifest = Get-RuntimeManifest }
    if (Install-PrebuiltRuntime $manifest $commit) { return }
    if (-not $manifest) { Say "  GitHub에 만들어 둔 새 버전 정보를 읽지 못했습니다: $($global:ManifestError)" Yellow }
  }
  Say "  이 PC에서 직접 만듭니다(몇 분 걸립니다)." Yellow
  Build-Runtime
}

# 폴더 지우기·이름 바꾸기를 몇 번 다시 해 본다(백신이 방금 푼 파일을 검사 중이거나, 탐색기가 폴더를 열어 두었거나, node 가 파일을 아직 놓지 않았을 때)
function Invoke-Retry([scriptblock]$action, [string]$what, [int]$tries = 10) {
  for ($i = 1; $i -le $tries; $i++) {
    try { & $action; return } catch {
      if ($i -eq $tries) { throw "$what 못했습니다(다른 프로그램이 그 폴더를 쓰고 있을 수 있습니다. 열어 둔 탐색기 창을 닫아 보세요): $($_.Exception.Message)" }
      Start-Sleep -Seconds 3
    }
  }
}

# runtime.new 를 runtime 으로 바꿔 끼운다(서버는 멈춘 상태에서). 옛 것은 runtime.old 로 남긴다.
# 중간에 실패하면 runtime 을 원래대로 돌려 두고 오류를 낸다(실행 폴더가 사라진 채로 끝나지 않게)
function Switch-Runtime {
  $new = Join-Path $Root "runtime.new"
  $old = Join-Path $Root "runtime.old"
  if (-not (Test-Path (Join-Path $new "server.js"))) { throw "새 실행 폴더(runtime.new)가 없습니다." }
  if (Test-Path $old) { Invoke-Retry { Remove-Item -Recurse -Force $old -ErrorAction Stop } "지난 실행 폴더(runtime.old)를 지우지" }
  if (Test-Path $RuntimeDir) { Invoke-Retry { Rename-Item $RuntimeDir "runtime.old" -ErrorAction Stop } "실행 폴더(runtime) 이름을 바꾸지" }
  try {
    Invoke-Retry { Rename-Item $new "runtime" -ErrorAction Stop } "새 실행 폴더를 끼우지"
  } catch {
    # 옛 것을 제자리로(되돌리기도 실패하면 Repair-Runtime 이 다음에 맞춘다)
    if (-not (Test-Path $RuntimeDir) -and (Test-Path $old)) { try { Invoke-Retry { Rename-Item $old "runtime" -ErrorAction Stop } "실행 폴더를 되돌리지" 5 } catch { } }
    throw
  }
}

# 업데이트가 실패했을 때 옛 실행 폴더로 되돌린다
function Undo-SwitchRuntime {
  $old = Join-Path $Root "runtime.old"
  if (-not (Test-Path (Join-Path $old "server.js"))) { return $false }
  if (Test-Path $RuntimeDir) { Invoke-Retry { Remove-Item -Recurse -Force $RuntimeDir -ErrorAction Stop } "새 실행 폴더를 지우지" }
  Invoke-Retry { Rename-Item $old "runtime" -ErrorAction Stop } "옛 실행 폴더를 되돌리지"
  return $true
}

# 실행 폴더(runtime)가 없거나 망가졌으면 runtime.old(지난번에 쓰던 것) 또는 runtime.new(받아 둔 새 것)로 되살린다. 되살렸으면 $true
# 업데이트가 바꿔 끼우는 도중이면(업데이트 표시 파일이 30분 안) 건드리지 않는다
function Repair-Runtime {
  if (Test-Path (Join-Path $RuntimeDir "server.js")) { return $false }
  if (Test-UpdateRunning) { return $false }
  foreach ($n in @("runtime.old", "runtime.new")) {
    $c = Join-Path $Root $n
    if (Test-Path (Join-Path $c "server.js")) {
      if (Test-Path $RuntimeDir) { Invoke-Retry { Remove-Item -Recurse -Force $RuntimeDir -ErrorAction Stop } "망가진 실행 폴더를 지우지" 5 }
      Invoke-Retry { Rename-Item $c "runtime" -ErrorAction Stop } "실행 폴더를 되살리지" 5
      return $true
    }
  }
  return $false
}

# 업데이트가 서버를 멈추고 바꿔 끼우는 동안 남기는 표시 파일(서버 지킴이가 그사이 실행 폴더를 건드리지 않게)
function Get-UpdateMark { Join-Path $DataDir "updating.txt" }
function Test-UpdateRunning {
  $f = Get-UpdateMark
  return (Test-Path $f) -and ((Get-Item $f).LastWriteTime -gt (Get-Date).AddMinutes(-30))
}

# ── 자료(DB) 파일 위치 기록 ──
# 서버 지킴이가 DB 를 볼 때마다 프로그램 폴더의 data-location.txt 에 그 경로를 적어 둔다.
# 적어 둔 것이 있는데 DB 가 없으면(자료 폴더 이름·드라이브가 바뀜, 백신 격리 등) 빈 시간표로 새로 켜지 않는다.
function Get-DataMarkFile { Join-Path $Root "data-location.txt" }
function Get-KnownDbFile {
  $f = Get-DataMarkFile
  if (-not (Test-Path $f)) { return "" }
  return "$(Get-Content $f -Raw -Encoding UTF8)".Trim()
}
function Set-KnownDbFile([string]$path) {
  if ($path) { [IO.File]::WriteAllText((Get-DataMarkFile), $path, (New-Object Text.UTF8Encoding($false))) }
  else { Remove-Item (Get-DataMarkFile) -ErrorAction SilentlyContinue }
}
# 가장 최근 백업 파일(자료 폴더 backups, 없으면 $null)
function Get-LatestBackup {
  Find-GoodBackup @(Get-ChildItem $BackupDir -Filter "*.db" -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(baggulrang|timetable)-' } | Sort-Object LastWriteTime -Descending)
}

# 백업 파일들(새것부터) 가운데 온전한 첫 파일(검사: runtime\scripts\checkdb.cjs). 망가진 것은 까닭을 보여 주고 건너뛴다(10차 점검 AE13)
# 검사 프로그램이 없는 예전 실행 폴더면 예전처럼 첫 파일. 하나도 온전하지 않으면 $null
function Find-GoodBackup([object[]]$files) {
  # 이 함수 안에서만: node 가 stderr 로 무엇을 찍어도 멈추지 않게
  $ErrorActionPreference = "Continue"
  $files = @($files | Where-Object { $_ })
  if (-not $files.Count) { return $null }
  $node = Find-Node
  $check = Join-Path $RuntimeDir "scripts\checkdb.cjs"
  if (-not $node -or -not (Test-Path $check)) { return $files[0] }
  $out = & $node $check @($files | ForEach-Object { $_.FullName }) 2>$null
  foreach ($line in @($out)) {
    if ("$line" -match '^bad (\d+)$') { Say "  망가진 백업이라 건너뜁니다: $($files[[int]$Matches[1]].FullName)" Yellow }
    elseif ("$line" -match '^good (\d+)$') { return $files[[int]$Matches[1]] }
  }
  return $null
}

# ── 업데이트가 쓰는 백업 · 되돌리기 ──
# 주어진 실행 폴더들의 백업 프로그램(scripts\backup.cjs)을 차례로 써서 백업 파일 하나를 만든다. 만든 파일 경로, 모두 안 되면 $null
#   업데이트는 @(지금 실행 폴더, 새로 받은 실행 폴더)를 넘긴다: 지금 깔린 백업 프로그램이 고장 나 있어도
#   새 버전의 것으로 백업하고 넘어가, 고친 버전을 받지 못하고 막히는 일이 없게.
#   (디스크의 backup.ps1 을 부르지 않는다: 새 코드를 받은 뒤라 지금 실행 폴더와 버전이 다를 수 있다)
function Backup-WithRuntimes([string[]]$runtimeDirs, [string[]]$extraArgs = @()) {
  $node = Find-Node
  if (-not $node) { throw "Node.js를 찾지 못했습니다. 설치.cmd를 다시 실행하세요." }
  New-Item -ItemType Directory -Force $BackupDir | Out-Null
  $env:DB_FILE = $DbFile
  $tried = 0
  foreach ($rt in $runtimeDirs) {
    $cjs = Join-Path $rt "scripts\backup.cjs"
    if (-not (Test-Path -LiteralPath $cjs)) { continue }
    if ($tried -gt 0) { Say "  지금 버전으로는 백업할 수 없어, 새로 받은 버전으로 다시 백업합니다." Yellow; Start-Sleep -Seconds 1 }
    $tried++
    # 이름은 초까지라, 같은 초에 만든 백업이 이미 있으면 다음 초를 기다린다(앞의 백업을 덮거나, 실패했을 때 지우지 않게)
    do {
      $file = Join-Path $BackupDir ("baggulrang-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".db")
      $taken = Test-Path -LiteralPath $file
      if ($taken) { Start-Sleep -Milliseconds 300 }
    } while ($taken)
    & $node $cjs $file @extraArgs | Out-Host
    if ($LASTEXITCODE -eq 0 -and (Test-Path -LiteralPath $file) -and (Get-Item -LiteralPath $file).Length -ge 4096) { return $file }
    Remove-Item -LiteralPath $file -ErrorAction SilentlyContinue
  }
  return $null
}

# 두 실행 폴더의 DB 구조(마이그레이션 목록)가 다른지. 읽지 못해 알 수 없으면 다르다고 본다
function Test-MigrationsDiffer([string]$a, [string]$b) {
  try {
    $tags = @($a, $b) | ForEach-Object {
      $j = Get-Content -LiteralPath (Join-Path $_ "drizzle\meta\_journal.json") -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json
      (@($j.entries | ForEach-Object { "$($_.tag)" }) -join ",")
    }
    return ($tags[0] -ne $tags[1]) -or (-not $tags[0])
  } catch { return $true }
}

# 새 버전이 열리지 않아 옛 버전으로 되돌릴 때: DB 도 업데이트 직전 백업으로 되돌린다(서버를 멈춘 채 부른다).
# 되돌리기 전의 DB(-wal · -shm 까지 그대로)는 지우지 않고 backups\before-rollback-날짜-시각 폴더에 보관한다. 그 폴더를 돌려준다
function Restore-DbBeforeUpdate([string]$backupFile) {
  if (-not $backupFile -or -not (Test-Path -LiteralPath $backupFile)) { throw "업데이트 직전 백업 파일이 없습니다." }
  $aside = Join-Path $BackupDir ("before-rollback-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
  New-Item -ItemType Directory -Force $aside | Out-Null
  foreach ($f in @($DbFile, "$DbFile-wal", "$DbFile-shm")) {
    if (Test-Path -LiteralPath $f) { Copy-Item -LiteralPath $f -Destination $aside -ErrorAction Stop }
  }
  # 백업을 옆에 먼저 복사해 두고, 서버가 쓰던 임시 파일(-wal, -shm)을 지운 뒤 바꿔 끼운다(남은 -wal 이 되돌린 DB 에 덧씌워지지 않게 꼭 지운다)
  $tmp = "$DbFile.restoring"
  Copy-Item -LiteralPath $backupFile -Destination $tmp -Force -ErrorAction Stop
  foreach ($f in @("$DbFile-wal", "$DbFile-shm")) {
    if (Test-Path -LiteralPath $f) { Invoke-Retry { Remove-Item -LiteralPath $f -Force -ErrorAction Stop } "자료의 임시 파일을 지우지" 5 }
  }
  Invoke-Retry { Move-Item -LiteralPath $tmp -Destination $DbFile -Force -ErrorAction Stop } "자료 파일을 되돌리지" 5
  return $aside
}

# 서버 스크립트(runtime\scripts\*.cjs)를 DB 위치를 알려 주고 실행. 종료 코드를 돌려준다
function Invoke-DbScript([string]$name, [string[]]$scriptArgs = @()) {
  $node = Find-Node
  if (-not $node) { throw "Node.js를 찾지 못했습니다. 설치.cmd를 다시 실행하세요." }
  $env:DB_FILE = $DbFile
  $env:MIGRATIONS_DIR = Join-Path $RuntimeDir "drizzle"
  & $node (Join-Path $RuntimeDir "scripts\$name.cjs") @scriptArgs | Out-Host
  return $LASTEXITCODE
}

# ── HTTPS(Caddy) ──
# scripts\https.ps1 이 켠다. caddy.exe·설정·인증서는 데이터 폴더의 caddy\ 에 둔다(프로젝트 폴더를 덮어써도 그대로).
# (작업 이름 $HttpsTask 와 자리 $CaddyDir · $CaddyExe · $CaddyConfig 는 이 파일 맨 위에서 정한다)
$CaddyDownloadUrl = "https://caddyserver.com/api/download?os=windows&arch=amd64&p=github.com%2Fcaddy-dns%2Fcloudflare"

# .env 를 읽어 KEY → 값 표로(창의 환경 변수는 건드리지 않음)
function Read-DotEnv([string]$file) {
  $h = @{}
  if (-not (Test-Path $file)) { return $h }
  foreach ($line in Get-Content $file -Encoding UTF8) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') { $h[$Matches[1]] = $Matches[2].Trim('"').Trim("'") }
  }
  return $h
}

# .env 의 KEY 값을 바꾼다(# 으로 막혀 있는 KEY= 줄이 있으면 그 줄을 살려서, 없으면 맨 끝에 더함)
function Set-DotEnvValue([string]$file, [string]$key, [string]$value) {
  $lines = @()
  if (Test-Path $file) { $lines = @(Get-Content $file -Encoding UTF8) }
  $k = [regex]::Escape($key)
  $i = -1
  for ($j = 0; $j -lt $lines.Count; $j++) { if ($lines[$j] -match "^\s*$k\s*=") { $i = $j; break } }
  if ($i -lt 0) { for ($j = 0; $j -lt $lines.Count; $j++) { if ($lines[$j] -match "^\s*#\s*$k\s*=") { $i = $j; break } } }
  if ($i -ge 0) { $lines[$i] = "$key=$value" } else { $lines += "$key=$value" }
  [IO.File]::WriteAllLines($file, [string[]]$lines, (New-Object Text.UTF8Encoding($false)))
}

# caddy.exe 가 Cloudflare DNS 모듈을 가지고 있는지
function Test-CaddyExe([string]$exe = $CaddyExe) {
  if (-not (Test-Path $exe)) { return $false }
  $ErrorActionPreference = "Continue"
  $mods = & $exe list-modules 2>$null
  return ($LASTEXITCODE -eq 0 -and ($mods -contains "dns.providers.cloudflare"))
}

# 프로젝트의 Caddyfile 을 데이터 폴더로 옮겨 적는다. .env 에 ACME_OVERRIDE_DOMAIN 이 있으면 그 줄을 켠다(학교 도메인용)
function Write-CaddyConfig([hashtable]$envValues, [string]$path = $CaddyConfig) {
  New-Item -ItemType Directory -Force $CaddyDir | Out-Null
  $text = Get-Content (Join-Path $Root "Caddyfile") -Raw -Encoding UTF8
  $o = $envValues["ACME_OVERRIDE_DOMAIN"]
  if ($o) { $text = $text -replace '(?m)^(\s*)#\s*dns_challenge_override_domain\s+\S+', "`${1}dns_challenge_override_domain $o" }
  [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))
}

# Caddy 가 쓰는 환경 변수(주소·토큰, 인증서 보관 자리)를 이 창에 정한다
function Set-CaddyEnv([hashtable]$envValues) {
  $env:DOMAIN = $envValues["DOMAIN"]
  $env:CF_API_TOKEN = $envValues["CF_API_TOKEN"]
  # 인증서·계정은 C:\TimetableData\caddy\data\caddy, 자동 저장 설정은 ...\config\caddy (SYSTEM 프로필 폴더 대신)
  $env:XDG_DATA_HOME = Join-Path $CaddyDir "data"
  $env:XDG_CONFIG_HOME = Join-Path $CaddyDir "config"
}

# caddy validate 로 설정 검사. 실패하면 오류 문구를 담아 throw
function Test-CaddyConfig([hashtable]$envValues, [string]$path = $CaddyConfig) {
  Set-CaddyEnv $envValues
  # caddy 는 기록을 stderr 로 낸다(PowerShell 5.1 에서 Stop 이면 그것을 오류로 여겨 멈추므로)
  $ErrorActionPreference = "Continue"
  $out = & $CaddyExe validate --config $path --adapter caddyfile 2>&1 | ForEach-Object { "$_" }
  if ($LASTEXITCODE -ne 0) {
    $msg = ($out | Where-Object { $_ -match '"level":"error"|Error|error' } | Select-Object -Last 3) -join "`n"
    throw "Caddy 설정 검사에 실패했습니다.`n$msg"
  }
}

# HTTPS 작업을 작업 스케줄러에 등록(서버 작업과 같은 방식: SYSTEM, PC 켤 때, 멈추면 다시)
function Register-HttpsTask {
  $runner = Join-Path $PSScriptRoot "run-caddy.ps1"
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runner`"" -WorkingDirectory $CaddyDir
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -DontStopOnIdleEnd `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew -Priority 5
  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $HttpsTask -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
    -Description "바꿀랑 HTTPS 문지기(Caddy, 80·443 → localhost:$Port). 인증서 자동 갱신. 기록: $LogDir\caddy.log" -Force | Out-Null
}

function Test-HttpsTask { [bool](@($HttpsTask, $OldHttpsTask) | Where-Object { Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue }) }

# HTTPS 문지기 멈추기: 작업과, 그 작업이 띄운 caddy.exe·지킴이 스크립트를 끝낸다
function Stop-HttpsProxy {
  foreach ($t in @($HttpsTask, $OldHttpsTask)) { Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue }
  $dirs = @($CaddyDir, (Join-Path $OldDataDir "caddy"), (Join-Path $NewDataDir "caddy"))
  $mine = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $exe = $_.ExecutablePath
    ($_.Name -eq "caddy.exe" -and $exe -and ($dirs | Where-Object { $exe -like "$_*" })) -or ($_.Name -eq "powershell.exe" -and $_.CommandLine -like "*run-caddy.ps1*")
  }
  foreach ($p in $mine) { if ($p.ProcessId -ne $PID) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }
  Start-Sleep -Seconds 1
}

function Start-HttpsProxy {
  if (Get-ScheduledTask -TaskName $HttpsTask -ErrorAction SilentlyContinue) { Start-ScheduledTask -TaskName $HttpsTask }
  else { Start-ScheduledTask -TaskName $OldHttpsTask }
}

# ── 예전 이름(timetable) → 바꿀랑 ──
# 예전 이름으로 설치된 PC 를 옮긴다. 옮길 것이 없으면 아무것도 하지 않으므로 여러 번 불러도 된다.
#   자료 폴더 C:\TimetableData → C:\BaggulrangData(복사가 아니라 이름만 바꿈), DB timetable.db → baggulrang.db,
#   작업 스케줄러 'timetable …' → 'baggulrang …', 방화벽 규칙 'timetable …' → 'baggulrang …'
# -InServer: 서버 지킴이(run-server.ps1)가 켜질 때 부른다. 그때는 서버 작업을 멈추거나 지우지 않는다
#   (자기 자신이므로. 두 작업이 함께 켜져도 run-server.ps1 은 하나만 돈다. 예전 서버 작업은 다음 설치 · 업데이트 때 지움)
# -Log: 진행 문구를 남기는 방법(기본은 화면)
# 다 옮겼으면 $true. 자료 폴더나 DB 를 쓰는 중이라 못 옮겼으면 $false(그동안은 예전 자리 · 이름을 그대로 쓴다)
function Move-OldNames([switch]$InServer, [scriptblock]$Log = { param($m) Say "  $m" Gray }) {
  $oldTasks = @(@($OldServerTask, $OldBackupTask, $OldHttpsTask) | Where-Object { Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue })
  if ($InServer) { $oldTasks = @($oldTasks | Where-Object { $_ -ne $OldServerTask }) }
  $oldRules = @(@($OldHttpFirewallRule, $OldHttpsFirewallRule) | Where-Object { Get-NetFirewallRule -DisplayName $_ -ErrorAction SilentlyContinue })
  $moveData = (-not $CustomDataDir) -and (Test-Path -LiteralPath $OldDataDir) -and -not (Test-Path -LiteralPath $NewDataDir)
  $oldDb = Join-Path $DataDir "timetable.db"
  $newDb = Join-Path $DataDir "baggulrang.db"
  $renameDb = (Test-Path -LiteralPath $oldDb) -and -not (Test-Path -LiteralPath $newDb)
  if (-not ($oldTasks -or $oldRules -or $moveData -or $renameDb)) { return $true }

  & $Log "예전 이름(timetable)을 바꿀랑 이름으로 바꿉니다."
  $hadHttps = Test-HttpsTask
  $serverWasUp = (-not $InServer) -and [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
  $ok = $true
  if ($moveData -or $renameDb) {
    # 자료 폴더의 파일을 쥐고 있는 것(HTTPS 문지기 · 자동 백업 · 서버)을 멈춘다
    if ($hadHttps) { Stop-HttpsProxy }
    foreach ($t in @($BackupTask, $OldBackupTask)) { Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue }
    if (-not $InServer) { Stop-AppServer }
  }
  if ($moveData) {
    for ($i = 0; $i -lt 5 -and -not (Test-Path -LiteralPath $NewDataDir); $i++) {
      try { Rename-Item -LiteralPath $OldDataDir -NewName (Split-Path -Leaf $NewDataDir) -ErrorAction Stop } catch { Start-Sleep -Seconds 2 }
    }
    if (Test-Path -LiteralPath $NewDataDir) {
      Set-DataPaths $NewDataDir
      & $Log "자료 폴더: $OldDataDir → $NewDataDir"
    } else {
      $ok = $false
      & $Log "자료 폴더를 아직 옮기지 못했습니다(쓰는 중인 파일이 있음). 그동안 ${OldDataDir}를 그대로 쓰고, 다음에 다시 옮깁니다."
    }
  }
  # DB 파일 이름: 서버가 쓰던 임시 파일(-wal · -shm)이 남아 있으면 함께 바꾸고, 하나라도 안 되면 되돌린다
  $oldDb = Join-Path $DataDir "timetable.db"
  $newDb = Join-Path $DataDir "baggulrang.db"
  if ((Test-Path -LiteralPath $oldDb) -and -not (Test-Path -LiteralPath $newDb)) {
    $done = @()
    try {
      foreach ($sfx in @("-wal", "-shm", "")) {
        if (Test-Path -LiteralPath "$oldDb$sfx") { Rename-Item -LiteralPath "$oldDb$sfx" -NewName "baggulrang.db$sfx" -ErrorAction Stop; $done += $sfx }
      }
      & $Log "DB 파일: timetable.db → baggulrang.db"
    } catch {
      foreach ($sfx in $done) { Rename-Item -LiteralPath "$newDb$sfx" -NewName "timetable.db$sfx" -ErrorAction SilentlyContinue }
      $ok = $false
      & $Log "DB 파일 이름을 아직 바꾸지 못했습니다(쓰는 중). 그동안 timetable.db를 그대로 씁니다."
    }
    Set-DataPaths $DataDir
  }
  # 방화벽 규칙: 이름만 바꾼다(이미 새 이름이 있으면 예전 것을 지움)
  foreach ($pair in @(@($OldHttpFirewallRule, $HttpFirewallRule), @($OldHttpsFirewallRule, $HttpsFirewallRule))) {
    $old = Get-NetFirewallRule -DisplayName $pair[0] -ErrorAction SilentlyContinue
    if (-not $old) { continue }
    if (Get-NetFirewallRule -DisplayName $pair[1] -ErrorAction SilentlyContinue) { $old | Remove-NetFirewallRule -ErrorAction SilentlyContinue }
    else { $old | Set-NetFirewallRule -NewDisplayName $pair[1] -ErrorAction SilentlyContinue }
  }
  # 작업 스케줄러: 예전 작업을 지우고 새 이름으로 등록
  foreach ($t in $oldTasks) {
    Stop-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $t -Confirm:$false -ErrorAction SilentlyContinue
  }
  if (-not $InServer -or -not (Get-ScheduledTask -TaskName $ServerTask -ErrorAction SilentlyContinue)) { & (Join-Path $PSScriptRoot "server-task.ps1") }
  & (Join-Path $PSScriptRoot "backup-task.ps1")
  if ($hadHttps) { Register-HttpsTask; Start-HttpsProxy }
  if ($oldTasks -or $oldRules) { & $Log "작업 스케줄러 · 방화벽 규칙을 'baggulrang …' 이름으로 바꿨습니다." }
  if ($serverWasUp) { Start-AppServer }
  return $ok
}
