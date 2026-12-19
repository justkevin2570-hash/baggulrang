# HTTPS 켜기(휴대폰 '앱 설치'·알림에 필요). 관리자 권한이 필요하다(창이 뜨면 '예').
# 실행: 프로젝트 폴더에서  powershell -ExecutionPolicy Bypass -File scripts\https.ps1
#       끄기(다시 내부망 http 로):  ... scripts\https.ps1 -Off
#       caddy.exe 를 새로 받기:      ... scripts\https.ps1 -NewCaddy
#       (update.ps1 이 부름) -Refresh: HTTPS 가 켜져 있으면 새 Caddyfile 을 검사해 적용하고 작업을 다시 등록. 묻지 않음, 실패하면 throw(예전 설정으로 계속 켜 둠)
#
# 하는 일
#   1. .env 의 DOMAIN·CF_API_TOKEN 확인(없으면 물어서 적음). 미리 할 일(도메인·Cloudflare 토큰)은 docs\school-install.md 6번
#   2. caddyserver.com 공식 내려받기에서 Cloudflare DNS 모듈이 든 caddy.exe 를 C:\BaggulrangData\caddy\ 에 받음(처음 한 번)
#   3. Caddyfile 을 C:\BaggulrangData\caddy\ 로 옮겨 적고 caddy validate 로 검사
#   4. 방화벽 80·443 열기, 작업 스케줄러 'baggulrang https'(SYSTEM, PC 켤 때, 멈추면 다시) 등록·켜기
#   5. .env 의 INSECURE_COOKIES 를 비우고(보안 쿠키) 앱 서버 다시 켜기, 인증서 받기를 기다려 결과 알림
# 다시 실행해도 된다(토큰·주소를 바꿨을 때도 이것만 다시 실행).

# 진행 · 묻기는 작은 창(scripts\progress-window.ps1)이 한다(-Refresh 는 창 없음). 진행 창을 열지 못하거나 -NoWindow 면 검은 창에서 묻는다.

param([switch]$Off, [switch]$NewCaddy, [switch]$Refresh, [switch]$NoWindow)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "common.ps1")
$fwd = @()
if ($Off) { $fwd += "-Off" }
if ($NewCaddy) { $fwd += "-NewCaddy" }
if ($NoWindow) { $fwd += "-NoWindow" }
$wantWindow = -not $Refresh -and -not $NoWindow -and -not $env:CI -and [Environment]::UserInteractive
$global:RestartMinimized = $wantWindow
# 관리자 창을 남기지 않는다: 끝의 'Enter를 누르면 창이 닫힙니다'에서 실제로 닫힌다
$global:AutoCloseWindow = $true
# 예상하지 못한 오류도 창이 바로 닫히지 않게 문구를 보여 주고 기다린다(-Refresh 는 update.ps1 이 받아 처리하도록 그대로 넘김)
trap { if ($Refresh) { break }; Close-Failed "HTTPS 설정 중 문제가 생겼습니다: $($_.Exception.Message)" }
Restart-AsAdmin $PSCommandPath $fwd
Set-Location $Root
$envFile = Join-Path $Root ".env"
$FirewallRule = $HttpsFirewallRule

# ── 업데이트 때: 켜져 있을 때만, 새 설정이 검사를 통과하면 바꿔 끼운다 ──
if ($Refresh) {
  if (-not (Test-HttpsTask)) { return }
  if (-not (Test-CaddyExe)) { throw "caddy.exe 가 없거나 Cloudflare 모듈이 없습니다($CaddyExe). scripts\https.ps1 -NewCaddy 로 다시 받으세요." }
  $cfg = Read-DotEnv $envFile
  $next = "$CaddyConfig.new"
  Write-CaddyConfig $cfg $next
  try { Test-CaddyConfig $cfg $next } catch { Remove-Item $next -ErrorAction SilentlyContinue; throw }
  Stop-HttpsProxy
  Move-Item $next $CaddyConfig -Force
  Register-HttpsTask
  Start-HttpsProxy
  return
}

$global:UiFailSub = if ($Off) { "HTTPS 를 끄지 못했습니다." } else { "HTTPS 를 켜지 못했습니다." }
function Fail([string]$msg) { Close-Failed $msg }
if ($wantWindow) {
  $hsteps = if ($Off) { @(@("HTTPS 끄기", ""), @("앱을 http 용으로 다시 켜기", "")) }
            else { @(@("주소 · Cloudflare 토큰", ""), @("HTTPS 프로그램(Caddy) 받기", ""), @("설정 검사", ""), @("방화벽 · 자동 실행 등록", ""), @("앱을 HTTPS 용으로 다시 켜기", ""), @("인증서 받기", "Let's Encrypt, 1~3분")) }
  $ui = Start-ProgressWindow "https" $(if ($Off) { "바꿀랑 HTTPS 끄기" } else { "바꿀랑 HTTPS 켜기" }) "설정하는 중입니다." $hsteps
  if ($global:UiStatus) {
    $global:UiStatus.closeNote = "이 창을 닫아도 설정은 계속됩니다."
    $global:UiStatus.stuckNote = "'기록 열기'로 어디까지 했는지 확인하세요. 이 스크립트를 다시 실행하면 처음부터 다시 맞춥니다."
  }
}
function Step([string]$msg) { Say ""; Say "▶ $msg" Cyan }

function Restart-App {
  Say "  앱 서버를 다시 켜는 중…"
  Stop-AppServer
  Start-AppServer
  if (Wait-AppReady 120) { Say "  앱 : 열림" Green } else { Show-ServerLog; Say "  앱이 열리지 않습니다. 위의 기록을 관리하는 분께 보여 주세요." Red }
}


if (-not (Test-Path $envFile)) { Fail "설정 파일(.env)이 없습니다. 먼저 '설치.cmd' 로 설치하세요." }
if (-not (@($ServerTask, $OldServerTask) | Where-Object { Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue })) { Fail "앱 서버가 등록돼 있지 않습니다. 먼저 '설치.cmd' 로 설치하세요." }

# ── 끄기 ──
if ($Off) {
  Step "HTTPS 끄기(내부망 http 로 되돌리기)"
  Set-UiStep 1 "HTTPS 를 끄는 중입니다."
  Stop-HttpsProxy
  foreach ($t in @($HttpsTask, $OldHttpsTask)) { Unregister-ScheduledTask -TaskName $t -Confirm:$false -ErrorAction SilentlyContinue }
  foreach ($r in @($FirewallRule, $OldHttpsFirewallRule)) { Get-NetFirewallRule -DisplayName $r -ErrorAction SilentlyContinue | Remove-NetFirewallRule }
  Set-DotEnvValue $envFile "INSECURE_COOKIES" "1"
  Set-UiStep 2 "앱 서버를 다시 켜는 중입니다."
  Restart-App
  Write-UrlShortcuts  # 바탕화면 '바꿀랑 (교사)' 주소를 맞춤(관리자는 늘 localhost)
  Say ""
  Say "HTTPS 를 껐습니다. 다시 http://(이 PC 주소):$Port 로 접속합니다. (받아 둔 인증서·caddy.exe 는 $CaddyDir 에 그대로 있어, 다시 켜면 바로 씁니다)" Green
  if (Complete-ProgressWindow "done" "모두 끝났습니다." "HTTPS 를 껐습니다." "다시 http://(이 PC 주소):$Port 로 접속합니다. 받아 둔 인증서 · caddy.exe 는 $CaddyDir 에 그대로 있어, 다시 켜면 바로 씁니다." $(try { Get-TeacherUrl } catch { "" })) { exit 0 }
  Read-Host "Enter를 누르면 창이 닫힙니다" | Out-Null
  exit 0
}

# ── 1. 주소·토큰 ──
Step "1. 주소 · Cloudflare 토큰(.env)"
Set-UiStep 1
$cfg = Read-DotEnv $envFile
$domain = $cfg["DOMAIN"]
$token = $cfg["CF_API_TOKEN"]
$asked = $false
if ($global:UiStatus) {
  # 진행 창: 주소 칸 · 토큰 칸(토큰은 가려 보이고, 이 Windows 계정에서만 풀리게 넘김). 틀리면 칸 아래에 알리고 다시 묻는다
  $err = ""; $dv = $domain
  while ($true) {
    $tokenLabel = if ($token) { "새 토큰(바꿀 때만)" } else { "Cloudflare 토큰" }
    $r = Ask-Ui @{ title = "HTTPS 주소와 Cloudflare 토큰을 적으세요."
      body = "선생님들이 접속할 주소입니다('https://' 는 빼고. 예: baggulrang.ourtt.kr). 토큰은 Cloudflare › 내 프로필 › API 토큰 에서 만든 'DNS 편집' 토큰을 붙여 넣습니다.$(if ($token) { "`n지금 토큰을 그대로 쓰려면 토큰 칸을 비워 두세요." })"
      fields = @(@{ id = "domain"; label = "HTTPS 주소"; value = $dv }, @{ id = "token"; label = $tokenLabel; type = "password" })
      error = $err
      buttons = @(@{ id = "no"; label = "그만두기" }, @{ id = "ok"; label = "다음"; primary = $true }) }
    if (-not $r) { break }
    if ($r.button -ne "ok") { Close-Done 3 "HTTPS 를 켜지 않았습니다." "아무것도 바뀌지 않았습니다." "멈췄습니다." }
    $dv = "$($r.fields["domain"])".Trim().ToLower() -replace '^https?://', '' -replace '/.*$', ''
    $nt = "$($r.fields["token"])".Trim()
    if ($dv -notmatch '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$') { $err = "주소 모양이 이상합니다: '$dv' (예: baggulrang.ourtt.kr)"; continue }
    if (-not $nt -and -not $token) { $err = "토큰을 붙여 넣으세요."; continue }
    $domain = $dv
    if ($nt) { $token = $nt }
    $asked = $true
    break
  }
}
if (-not $asked) {
if ($domain) {
  $a = Read-Host "  HTTPS 주소: $domain  (그대로면 Enter, 바꾸려면 새 주소)"
  if ($a) { $domain = $a }
} else {
  Say "  선생님들이 접속할 주소를 적습니다(예: baggulrang.ourtt.kr). 'https://' 는 빼고 적습니다."
  $domain = Read-Host "  HTTPS 주소"
}
$domain = $domain.Trim().ToLower() -replace '^https?://', '' -replace '/.*$', ''
if ($domain -notmatch '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$') { Fail "주소 모양이 이상합니다: '$domain' (예: baggulrang.ourtt.kr)" }

$token = $cfg["CF_API_TOKEN"]
if ($token) {
  $shown = $token.Substring(0, [Math]::Min(4, $token.Length)) + "…"
  $a = Read-Host "  Cloudflare 토큰: $shown  (그대로면 Enter, 바꾸려면 새 토큰 붙여 넣기)"
  if ($a) { $token = $a }
} else {
  Say "  Cloudflare › 내 프로필 › API 토큰 에서 만든 'DNS 편집' 토큰을 붙여 넣습니다(마우스 오른쪽 클릭)."
  $token = Read-Host "  Cloudflare 토큰"
}
$token = $token.Trim()
}
if (-not $token) { Fail "토큰이 비어 있습니다." }
Set-DotEnvValue $envFile "DOMAIN" $domain
Set-DotEnvValue $envFile "CF_API_TOKEN" $token
$cfg = Read-DotEnv $envFile
Say "  .env 에 적었습니다: DOMAIN=$domain" Green
if ($cfg["ACME_OVERRIDE_DOMAIN"]) { Say "  학교 도메인 방식: 확인 기록은 $($cfg["ACME_OVERRIDE_DOMAIN"]) 쪽에서 합니다" Green }

# ── 2. caddy.exe ──
Step "2. HTTPS 프로그램(Caddy) 받기"
Set-UiStep 2 "HTTPS 프로그램(Caddy)을 확인하는 중입니다."
New-Item -ItemType Directory -Force $CaddyDir | Out-Null
if ((-not $NewCaddy) -and (Test-CaddyExe)) {
  Say "  이미 있음: $CaddyExe ($((& $CaddyExe version) -split ' ' | Select-Object -First 1))" Green
} else {
  $tmp = Join-Path $CaddyDir "caddy-new.exe"
  Say "  caddyserver.com 에서 받는 중…(약 50MB, 1~3분)"
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = "SilentlyContinue"
    Invoke-WebRequest -Uri $CaddyDownloadUrl -OutFile $tmp -UseBasicParsing -TimeoutSec 600
  } catch { Remove-Item $tmp -ErrorAction SilentlyContinue; Fail "Caddy 를 받지 못했습니다: $($_.Exception.Message)`n인터넷 연결(caddyserver.com)을 확인하세요." }
  if (-not (Test-CaddyExe $tmp)) { Remove-Item $tmp -ErrorAction SilentlyContinue; Fail "받은 파일이 Cloudflare 모듈이 든 Caddy 가 아닙니다. 잠시 뒤 다시 실행하세요." }
  Stop-HttpsProxy
  Move-Item $tmp $CaddyExe -Force
  Say "  받았습니다: $CaddyExe ($((& $CaddyExe version) -split ' ' | Select-Object -First 1))" Green
}

# ── 3. 설정 검사 ──
Step "3. 설정 검사(caddy validate)"
Set-UiStep 3 "설정을 검사하는 중입니다."
Write-CaddyConfig $cfg
try { Test-CaddyConfig $cfg } catch { Fail "$($_.Exception.Message)`n토큰을 정확히 붙여 넣었는지 확인하세요(앞뒤 따옴표·빈칸 없이)." }
Say "  설정이 올바릅니다: $CaddyConfig" Green

# ── 4. 방화벽·작업 등록 ──
Step "4. 방화벽 · 자동 실행 등록"
Set-UiStep 4 "방화벽을 열고 자동 실행을 등록하는 중입니다."
Stop-HttpsProxy
$busy = Get-NetTCPConnection -LocalPort 80, 443 -State Listen -ErrorAction SilentlyContinue
if ($busy) {
  $names = $busy | ForEach-Object { $p = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue; "$($_.LocalPort)번: $(if ($p) { $p.ProcessName } else { "PID $($_.OwningProcess)" })" } | Sort-Object -Unique
  $hint = if ($names -match "docker|wslrelay|vpnkit") { "예전 Docker 판의 caddy 컨테이너일 수 있습니다: docker update --restart=no (이름); docker stop (이름)  (이름은 docker ps 로 확인)" } else { "그 프로그램(IIS·다른 웹 서버 등)을 끄고 다시 실행하세요." }
  Fail "80·443 번을 이미 다른 프로그램이 쓰고 있습니다($($names -join ', ')).`n$hint"
}
if (-not (Get-NetFirewallRule -DisplayName $FirewallRule -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName $FirewallRule -Direction Inbound -Protocol TCP -LocalPort 80, 443 -Action Allow -Profile Domain, Private, Public | Out-Null
}
Say "  방화벽: 80·443 번을 열었습니다" Green
Register-HttpsTask
Start-HttpsProxy
Say "  작업 스케줄러 '$HttpsTask' 를 등록하고 켰습니다(PC 를 켜면 저절로 켜짐)" Green

# ── 5. 보안 쿠키·앱 다시 켜기 ──
Step "5. 앱을 HTTPS 용으로 다시 켜기"
Set-UiStep 5 "앱을 HTTPS 용으로 다시 켜는 중입니다."
Set-DotEnvValue $envFile "INSECURE_COOKIES" ""
Say "  .env 의 INSECURE_COOKIES 를 비웠습니다(로그인 쿠키는 https 에서만)" Green
Restart-App
Write-UrlShortcuts  # 바탕화면 '바꿀랑 (교사)' 주소를 맞춤(관리자는 늘 localhost)

# ── 6. 인증서 기다리기 ──
Step "6. 인증서 받기(Let's Encrypt, 1~3분)"
Set-UiStep 6 "인증서를 받는 중입니다(1~3분)."
$caddyLog = Join-Path $LogDir "caddy.log"
$certDir = Join-Path $CaddyDir "data\caddy\certificates"
$result = $null
for ($i = 0; $i -lt 180; $i += 3) {
  Start-Sleep -Seconds 3
  if (Get-ChildItem $certDir -Recurse -Filter "$domain.crt" -ErrorAction SilentlyContinue) { $result = "ok"; break }
  if ((Test-Path $caddyLog) -and (Select-String -Path $caddyLog -Pattern "certificate obtained successfully" -SimpleMatch -Quiet)) { $result = "ok"; break }
}
Say ""
if ($global:UiStatus) {
  if ($result -eq "ok") {
    $global:UiStatus["bigUrl"] = $true
    $global:UiStatus["todo"] = @("· 선생님들께 이 주소를 안내하세요(휴대폰은 교사 와이파이에서).", "· 예전 http://(IP):$Port 주소로 들어오면 새 주소 안내만 보입니다. PC 알림 프로그램은 새 주소에서 다시 내려받아야 합니다.", "· 인증서는 3개월마다 저절로 갱신됩니다.")
    if (Complete-ProgressWindow "done" "모두 끝났습니다." "HTTPS 를 켰습니다." "" "https://$domain" "https://$domain/") { exit 0 }
  } else {
    $tail = if (Test-Path $caddyLog) { (Get-Content $caddyLog -Tail 15 -Encoding UTF8 | Where-Object { $_ -match 'error|warn' } | Select-Object -Last 3) -join "`n" } else { "" }
    $msg = "아직 인증서를 받지 못했습니다(Caddy 는 계속 다시 시도합니다).`n'API token' · '403' · 'Authentication' 이 보이면 토큰 권한('영역 › DNS › 편집', 그 도메인)을 확인하세요.`n토큰 · 주소를 고쳤으면 이 스크립트를 다시 실행하면 됩니다. 자세한 내용: docs\school-install.md 6번"
    if ($tail) { $msg += "`n기록 끝부분:`n$tail" }
    if (Complete-UiFailure $msg "인증서를 아직 받지 못했습니다." "기다리는 중") { exit 1 }
  }
}
if ($result -eq "ok") {
  Say "==============================================" Green
  Say "HTTPS 를 켰습니다: https://$domain" Green
  Say "· 선생님들께 이 주소를 안내하세요(휴대폰은 교사 와이파이에서). 예전 http://(IP):$Port 주소로 들어오면 새 주소 안내만 보입니다. PC 알림 프로그램은 새 주소에서 다시 내려받아야 합니다." Green
  Say "· 인증서는 3개월마다 저절로 갱신됩니다. 기록: $caddyLog" Green
  Say "==============================================" Green
} else {
  Say "아직 인증서를 받지 못했습니다(Caddy 는 계속 다시 시도합니다). 기록 끝부분:" Yellow
  if (Test-Path $caddyLog) { Get-Content $caddyLog -Tail 15 -Encoding UTF8 | Where-Object { $_ -match 'error|warn' } | Select-Object -Last 6 | Out-Host }
  Say "· 'API token' · '403' · 'Authentication' 이 보이면 토큰 권한('영역 › DNS › 편집', 그 도메인)을 확인하세요." Yellow
  Say "· 토큰·주소를 고쳤으면 이 스크립트를 다시 실행하면 됩니다. 자세한 내용: docs\school-install.md 6번" Yellow
}
Read-Host "Enter를 누르면 창이 닫힙니다" | Out-Null
