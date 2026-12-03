# HTTPS 문지기(Caddy) 지킴이: .env 의 DOMAIN·CF_API_TOKEN 을 넘겨 caddy run. 멈추면 10초 뒤 다시 켠다.
# Windows 작업 스케줄러 'baggulrang https' 가 PC 를 켤 때(로그인하지 않아도) SYSTEM 계정으로 실행한다. 켜고 끄기는 scripts\https.ps1.
# 기록: C:\BaggulrangData\logs\ (caddy.log Caddy 출력, run-caddy.log 켜고 멈춘 때)

$ErrorActionPreference = "Continue"
. (Join-Path $PSScriptRoot "common.ps1")

New-Item -ItemType Directory -Force $LogDir | Out-Null
$runLog = Join-Path $LogDir "run-caddy.log"
function Log([string]$m) { Add-Content -Path $runLog -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" -Encoding UTF8 }

while ($true) {
  if ((Test-Path $runLog) -and (Get-Item $runLog).Length -gt 1MB) { Move-Item $runLog "$runLog.1" -Force }
  # .env 는 매번 다시 읽는다(토큰을 바꾼 뒤 작업만 다시 켜면 되게)
  $cfg = Read-DotEnv (Join-Path $Root ".env")
  if (-not $cfg["DOMAIN"] -or -not $cfg["CF_API_TOKEN"]) { Log ".env 에 DOMAIN 또는 CF_API_TOKEN 이 없습니다. scripts\https.ps1 을 다시 실행하세요. 5분 뒤 다시 봅니다."; Start-Sleep -Seconds 300; continue }
  if (-not (Test-Path $CaddyExe)) { Log "caddy.exe 가 없습니다: $CaddyExe (scripts\https.ps1 을 다시 실행하세요). 5분 뒤 다시 봅니다."; Start-Sleep -Seconds 300; continue }
  if (-not (Test-Path $CaddyConfig)) { Write-CaddyConfig $cfg }
  Set-CaddyEnv $cfg

  $out = Join-Path $LogDir "caddy.log"
  $err = Join-Path $LogDir "caddy-out.log"
  foreach ($p in @($out, $err)) { if (Test-Path $p) { Move-Item $p "$p.1" -Force -ErrorAction SilentlyContinue } }
  Log "Caddy 켬: https://$($cfg["DOMAIN"]) → localhost:$Port"
  # Caddy 는 기록을 stderr 로 낸다 → caddy.log. stdout(거의 없음) → caddy-out.log
  $c = Start-Process -FilePath $CaddyExe -ArgumentList "run --config `"$CaddyConfig`" --adapter caddyfile" -WorkingDirectory $CaddyDir `
    -NoNewWindow -Wait -PassThru -RedirectStandardOutput $err -RedirectStandardError $out
  Log "Caddy 가 멈췄습니다(코드 $($c.ExitCode)). caddy.log 를 보세요. 10초 뒤 다시 켭니다."
  Start-Sleep -Seconds 10
}
