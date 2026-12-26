# GitHub 의 Windows 컴퓨터에서 도는 시험: 실행 폴더를 git 으로 바뀐 파일만 받는 길(common.ps1 의 Get-GitManifest · Install-GitRuntime).
#   올리는 쪽(publish-runtime.sh)과 받는 쪽을 이 컴퓨터 안의 저장소로 이어 본다. 진짜 저장소에는 아무것도 올리지 않는다.
#   1) 처음에는 전체를 받고, 내용이 원래 실행 폴더와 하나도 다르지 않다
#   2) 다음 버전은 바뀐 것만 받는다(지워진 파일도 없어진다)
#   3) 받아 둔 저장소가 망가져 있어도 새로 받는다
#   4) 다른 코드로 만든 것, 올린 것이 없는 곳이면 쓰지 않는다(ZIP 으로 넘어간다)
# 실행(.github/workflows/release-zip.yml):  powershell -File scripts\ci-runtime-git-check.ps1   (runtime.new 를 만든 뒤)

$ErrorActionPreference = "Stop"
$work = Join-Path $(if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { [IO.Path]::GetTempPath() }) ("git-check-" + (Get-Date -Format "HHmmss"))
New-Item -ItemType Directory -Force $work | Out-Null
$env:BAGGULRANG_DATA = Join-Path $work "data"
. (Join-Path $PSScriptRoot "common.ps1")
$bash = @("C:\Program Files\Git\bin\bash.exe", "/bin/bash") | Where-Object { Test-Path $_ } | Select-Object -First 1
$built = Join-Path $Root "runtime.new"
$publish = (Join-Path $PSScriptRoot "publish-runtime.sh").Replace("\", "/")
# 여기부터는 시험용 자리를 쓴다(common.ps1 의 함수가 이 값을 읽는다)
$Root = Join-Path $work "app"
$RuntimeStore = Join-Path $Root "runtime.git"
New-Item -ItemType Directory -Force $Root | Out-Null
$server = (Join-Path $work "server.git").Replace("\", "/")
$RuntimeGitUrl = "file:///$($server.TrimStart('/'))"
function Step([string]$m) { Write-Host "== $m" -ForegroundColor Cyan }
function Check([bool]$ok, [string]$what) { if (-not $ok) { throw "시험 실패: $what" } else { Write-Host "  ok  $what" } }
function Get-Tree([string]$dir) {
  $dir = (Get-Item $dir).FullName
  (Get-ChildItem $dir -Recurse -File -Force | ForEach-Object { "$($_.FullName.Substring($dir.Length)) $((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash)" } | Sort-Object) -join "`n"
}
function Get-StoreSize { [long](Get-ChildItem (Join-Path $RuntimeStore "objects") -Recurse -File -Force | Measure-Object Length -Sum).Sum }
Add-Type -AssemblyName System.IO.Compression.FileSystem
# $dir 를 $commit 으로 만든 버전으로 올린다
function Publish-Version([string]$dir, [string]$commit) {
  Set-Content -Path (Join-Path $dir "BUILD.txt") -Value "commit: $commit" -Encoding ASCII
  $zip = Join-Path $work "$commit.zip"; $json = Join-Path $work "$commit.json"
  Push-Location $dir
  try { & tar -a -c -f $zip * .next; if ($LASTEXITCODE -ne 0) { throw "tar 실패" } } finally { Pop-Location }
  $text = [ordered]@{ commit = $commit; sha256 = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower(); size = (Get-Item $zip).Length } | ConvertTo-Json
  [IO.File]::WriteAllText($json, $text)
  & $bash $publish $zip.Replace("\", "/") $json.Replace("\", "/") $RuntimeGitUrl | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "올리지 못했습니다" }
}

cmd /c "git init -q --bare `"$server`""
$a = "a" * 40; $b = "b" * 40; $c = "c" * 40
$src = Join-Path $work "src"
Copy-Item $built $src -Recurse
$new = Join-Path $Root "runtime.new"

Step "1) 처음: 전체 받기"
Publish-Version $src $a
$m = Get-GitManifest
Check ([bool]$m -and $m.commit -eq $a) "새 버전 정보를 git 으로 읽는다"
$t = Measure-Command { $script:ok = Install-GitRuntime $m $a }
Check $script:ok "받아서 푼다($([math]::Round($t.TotalSeconds, 1))초)"
Check ((Get-Tree $new) -eq (Get-Tree $src)) "내용이 원래 실행 폴더와 똑같다"
$size1 = Get-StoreSize

Step "2) 다음 버전: 바뀐 것만 받기"
[IO.File]::WriteAllText((Join-Path $src "server.js"), "// next`r`nconsole.log(1);`n")
[IO.File]::WriteAllText((Join-Path $src "새 파일.txt"), "new")
Remove-Item (Get-ChildItem (Join-Path $src "public") -File | Select-Object -First 1).FullName
Publish-Version $src $b
$m = Get-GitManifest
$t = Measure-Command { $script:ok = Install-GitRuntime $m $b }
Check $script:ok "받아서 푼다($([math]::Round($t.TotalSeconds, 1))초)"
Check ((Get-Tree $new) -eq (Get-Tree $src)) "바뀐 · 새로 생긴 · 지워진 파일까지 똑같다"
$added = (Get-StoreSize) - $size1
Check ($added -lt 200KB) "바뀐 것만 받았다($([math]::Round($added / 1KB))KB, 처음은 $([math]::Round($size1 / 1MB))MB)"

Step "3) 받아 둔 저장소가 망가졌을 때"
Get-ChildItem (Join-Path $RuntimeStore "objects") -Recurse -File -Force | ForEach-Object { $_.IsReadOnly = $false; [IO.File]::WriteAllText($_.FullName, "x") }
$m = Get-GitManifest
Check ([bool]$m) "비우고 새 버전 정보를 다시 읽는다"
Check (Install-GitRuntime $m $b) "전체를 다시 받는다"
Check ((Get-Tree $new) -eq (Get-Tree $src)) "내용이 똑같다"

Step "4) 쓰지 않아야 할 때"
Check (-not (Install-GitRuntime $m $c)) "다른 코드로 만든 것은 쓰지 않는다"
Check (-not (Test-Path $new)) "받다 만 폴더를 남기지 않는다"
$RuntimeGitUrl = "file:///$((Join-Path $work 'none.git').Replace('\', '/').TrimStart('/'))"
Check ($null -eq (Get-GitManifest)) "받을 곳이 없으면 없다고 알린다"
Write-Host "바뀐 파일만 받기 시험을 통과했습니다." -ForegroundColor Green
