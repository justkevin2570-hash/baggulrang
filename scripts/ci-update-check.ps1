# GitHub 의 Windows 컴퓨터에서 도는 시험: 업데이트가 쓰는 백업 · 되돌리기 함수(common.ps1)를 학교 PC 와 같은 Windows PowerShell 5.1 로 돌려 본다.
#   1) 지금 백업 프로그램이 고장 나 있어도 새로 받은 버전의 것으로 백업이 된다(Backup-WithRuntimes)
#   2) 둘 다 고장이면 백업 없음($null)으로 끝난다(업데이트는 이때 아무것도 바꾸지 않는다)
#   3) DB 구조가 바뀌었는지 알아본다(Test-MigrationsDiffer)
#   4) 업데이트 직전 백업으로 DB 를 되돌리고, 되돌리기 전 DB 는 보관한다(Restore-DbBeforeUpdate)
# 실행(.github/workflows/release-zip.yml):  powershell -File scripts\ci-update-check.ps1   (runtime.new 를 만든 뒤)

$ErrorActionPreference = "Stop"
$work = Join-Path $(if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $env:TEMP }) ("up-check-" + (Get-Date -Format "HHmmss"))
New-Item -ItemType Directory -Force $work | Out-Null
# 자료 폴더를 시험용 자리로(common.ps1 이 읽는다)
$env:BAGGULRANG_DATA = Join-Path $work "data"
New-Item -ItemType Directory -Force $env:BAGGULRANG_DATA | Out-Null
. (Join-Path $PSScriptRoot "common.ps1")

$rt = Join-Path $Root "runtime.new"
function Step([string]$m) { Write-Host "== $m" -ForegroundColor Cyan }
function Check([bool]$ok, [string]$what) { if (-not $ok) { throw "시험 실패: $what" } else { Write-Host "  ok  $what" } }

# 선생님 수를 세고 바꾸는 작은 프로그램(프로젝트 폴더에 두어야 @libsql/client 를 찾는다)
$tool = Join-Path $Root "ci-db-tool.tmp.cjs"
Set-Content -Path $tool -Encoding ASCII -Value @'
const { createClient } = require("@libsql/client");
const [file, cmd] = process.argv.slice(2);
const c = createClient({ url: "file:" + file.split("\\").join("/") });
(async () => {
  if (cmd === "mark") await c.execute("update settings set school_name = 'AFTER-UPDATE' where id = 1");
  const r = await c.execute("select (select count(*) from teachers) t, (select school_name from settings where id = 1) s");
  console.log(r.rows[0].t + "|" + r.rows[0].s);
  c.close();
})().catch((e) => { console.error(e); process.exit(1); });
'@
function Db-Tool([string]$file, [string]$cmd = "read") {
  $out = & node $tool $file $cmd
  if ($LASTEXITCODE -ne 0) { throw "DB 를 읽지 못했습니다: $file" }
  return "$out".Trim()
}

try {
  Step "DB 만들기(마이그레이션 -> 데모 학교 자료)"
  $env:DB_FILE = $DbFile
  $env:MIGRATIONS_DIR = Join-Path $rt "drizzle"
  & node (Join-Path $rt "scripts\migrate.cjs") | Out-Host
  Check ($LASTEXITCODE -eq 0) "마이그레이션"
  Push-Location $Root
  try { & npm run -s db:seed | Out-Host; Check ($LASTEXITCODE -eq 0) "데모 자료 넣기" } finally { Pop-Location }
  $before = Db-Tool $DbFile
  Check ([int]($before.Split("|")[0]) -gt 0) "데모 자료에 선생님이 있다($before)"

  # 고장 난 백업 프로그램을 가진 실행 폴더(이번에 학교 PC 에서 있었던 일을 흉내)
  $broken = Join-Path $work "runtime-broken"
  New-Item -ItemType Directory -Force (Join-Path $broken "scripts") | Out-Null
  Set-Content -Path (Join-Path $broken "scripts\backup.cjs") -Encoding ASCII -Value 'console.error("EPERM, Permission denied (test)"); process.exit(1);'

  Step "1) 지금 것이 고장 나 있어도 새 버전의 백업 프로그램으로 백업"
  $b = Backup-WithRuntimes @($broken, $rt)
  Check ([bool]$b) "백업 파일이 만들어졌다"
  Check ((Test-Path -LiteralPath $b) -and (Get-Item -LiteralPath $b).Length -ge 4096) "백업 파일 크기"
  Check ((Db-Tool $b) -eq $before) "백업 내용이 지금 자료와 같다"
  Check (@(Get-ChildItem $BackupDir -Filter "*.partial").Count -eq 0) "임시 파일이 남지 않았다"
  Start-Sleep -Seconds 2 # 백업 이름은 초까지라, 같은 초에 만들면 앞의 것을 덮는다
  $b0 = Backup-WithRuntimes @((Join-Path $work "no-such-folder"), $rt)
  Check ([bool]$b0) "실행 폴더가 없으면 건너뛰고 다음 것으로 백업"

  Step "2) 둘 다 고장이면 백업 없음"
  $names = (@(Get-ChildItem $BackupDir | ForEach-Object { $_.Name }) | Sort-Object) -join ", "
  $none = Backup-WithRuntimes @($broken, $broken)
  Check ($null -eq $none) "백업 없음을 알린다"
  $namesAfter = (@(Get-ChildItem $BackupDir | ForEach-Object { $_.Name }) | Sort-Object) -join ", "
  Check ($namesAfter -eq $names) "실패한 백업은 파일을 남기지 않았다(앞: $names / 뒤: $namesAfter)"

  Step "3) DB 구조가 바뀌었는지"
  Check (-not (Test-MigrationsDiffer $rt $rt)) "같은 실행 폴더끼리는 같다"
  $changed = Join-Path $work "runtime-changed"
  New-Item -ItemType Directory -Force (Join-Path $changed "drizzle\meta") | Out-Null
  $j = Get-Content -LiteralPath (Join-Path $rt "drizzle\meta\_journal.json") -Raw -Encoding UTF8 | ConvertFrom-Json
  $j.entries = @($j.entries | Select-Object -SkipLast 1)
  $j | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $changed "drizzle\meta\_journal.json") -Encoding UTF8
  Check (Test-MigrationsDiffer $changed $rt) "마이그레이션이 하나 늘면 다르다"
  Check (Test-MigrationsDiffer $broken $rt) "읽지 못하면 다르다고 본다"

  Step "4) 업데이트 직전 백업으로 DB 되돌리기(되돌리기 전 것은 보관)"
  $after = Db-Tool $DbFile "mark"
  Check ($after -ne $before) "새 버전이 자료를 바꾼 것을 흉내($after)"
  $aside = Restore-DbBeforeUpdate $b
  Check ((Db-Tool $DbFile) -eq $before) "자료가 업데이트 직전으로 돌아왔다"
  $kept = Join-Path $aside (Split-Path -Leaf $DbFile)
  Check (Test-Path -LiteralPath $kept) "되돌리기 전 자료를 보관했다($aside)"
  Check ((Db-Tool $kept) -eq $after) "보관한 자료에 되돌리기 전 내용이 그대로 있다"
  Check (-not (Test-Path -LiteralPath "$DbFile.restoring")) "임시 파일이 남지 않았다"
  Check (-not (Test-Path -LiteralPath "$DbFile-wal")) "서버가 쓰던 임시 파일(-wal)이 남지 않았다"
  $threw = $false
  try { $null = Restore-DbBeforeUpdate (Join-Path $work "none.db") } catch { $threw = $true }
  Check $threw "백업 파일이 없으면 되돌리지 않고 알린다"
  Check ((Db-Tool $DbFile) -eq $before) "그때 자료는 그대로다"

  Write-Host "업데이트의 백업 · 되돌리기 시험을 통과했습니다." -ForegroundColor Green
} finally {
  Remove-Item -LiteralPath $tool -Force -ErrorAction SilentlyContinue
}
