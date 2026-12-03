# 바꿀랑 PC 알림: 작업 표시줄 트레이에 상주하며 30초마다 교무실 PC에 새 소식을 묻고, 오면 화면 오른쪽 아래에
# 알림 상자를 띄운다(누를 때까지 남는다. 윈도우 알림 설정·방해 금지와 상관없이 뜬다).
# 설치: install.cmd(같은 폴더)를 실행하면 C:\Baggulrang\알림\(Windows 계정 이름) 에 복사되고 시작 프로그램에 등록된다
#       (그 폴더에 쓸 수 없는 PC 는 %APPDATA%\BaggulrangNotify. 예전 판은 %APPDATA%\TimetableNotify 에 깔렸다).
# 이 프로그램은 config.json 의 교무실 PC 주소하고만 통신하고, 알림 읽기 말고는 아무것도 하지 않는다.

$ErrorActionPreference = 'Stop'
# https 주소(scripts\https.ps1)로 접속할 때: 윈도우 PowerShell 5.1 은 설정에 따라 옛 TLS 1.0 만 써서 연결에 실패하므로 TLS 1.2 를 켠다
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$Version = 3
# 설치된 자리(이 파일이 있는 폴더): C:\Baggulrang\알림\(계정 이름), 또는 쓸 수 없는 PC 는 %APPDATA%\BaggulrangNotify
$Dir = $PSScriptRoot
# 작업 폴더를 설치한 자리로: 내려받아 푼 폴더에서 실행되면 그 폴더가 '사용 중'으로 잡혀 지울 수 없다
[Environment]::CurrentDirectory = $Dir
Set-Location -LiteralPath $Dir
$cfg = Get-Content -Raw -Encoding UTF8 (Join-Path $Dir 'config.json') | ConvertFrom-Json
$Server = ([string]$cfg.server).TrimEnd('/')
$StartPage = if ($cfg.home) { [string]$cfg.home } else { '/requests' }
$StateFile = Join-Path $Dir 'state.json'
$LogFile = Join-Path $Dir 'log.txt'
$StartupLink = Join-Path ([Environment]::GetFolderPath('Startup')) '바꿀랑 알림.lnk'
$OldStartupLink = Join-Path ([Environment]::GetFolderPath('Startup')) '시간표 알림.lnk' # 이름 바꾸기 전 바로가기

# 하나만 실행
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\BaggulrangNotify', [ref]$created)
if (-not $created) { exit }

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
# 화면 배율(125%·150%)에서 글자가 흐려지지 않게: 배율을 직접 알고 그린다
Add-Type -Namespace BkrNative -Name User32 -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
try { [void][BkrNative.User32]::SetProcessDPIAware() } catch {}
[System.Windows.Forms.Application]::EnableVisualStyles()
# 알림 상자 창: 일하던 창의 포커스를 빼앗지 않고, 항상 위에, 작업 표시줄에는 나오지 않게
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -WarningAction SilentlyContinue -TypeDefinition @"
using System.Windows.Forms;
public class BkrNotifyBox : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get { CreateParams p = base.CreateParams; p.ExStyle |= 0x00000008 | 0x00000080; return p; }
  }
}
"@

function Write-Log([string]$m) {
  try {
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m"
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 200KB) { Set-Content -Path $LogFile -Value $line -Encoding UTF8 }
    else { Add-Content -Path $LogFile -Value $line -Encoding UTF8 }
  } catch {}
}

# 트레이 아이콘: 바꿀랑 아이콘(연결됨 = 색, 연결 안 됨 = 회색). 파일이 없으면(옛 설치) 동그라미를 그린다
function New-DrawnIcon([string]$hex) {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($hex))
  $g.FillEllipse($brush, 1, 1, 30, 30)
  $g.Dispose()
  return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
function Get-TrayIcon([string]$file, [string]$hex) {
  $p = Join-Path $Dir $file
  try { if (Test-Path $p) { return New-Object System.Drawing.Icon($p, [System.Windows.Forms.SystemInformation]::SmallIconSize) } } catch {}
  return New-DrawnIcon $hex
}
$IconOn = Get-TrayIcon 'tray-on.ico' '#FF6F61'
$IconOff = Get-TrayIcon 'tray-off.ico' '#9a9a93'

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $IconOn
$tray.Text = '바꿀랑 알림'
$tray.Visible = $true

# 상태: since = 이미 보여 준 마지막 소식 번호(-1 이면 처음)
$script:since = -1
$script:muted = $false
$script:lastUrl = $StartPage
$script:online = $null
$script:dead = $false
$script:toldUpdate = $false
try {
  if (Test-Path $StateFile) {
    $st = Get-Content -Raw -Encoding UTF8 $StateFile | ConvertFrom-Json
    if ($null -ne $st.since) { $script:since = [int]$st.since }
  }
} catch {}

function Save-State {
  try { @{ since = $script:since } | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8 } catch {}
}

function Set-Tip([string]$t) {
  if ($t.Length -gt 63) { $t = $t.Substring(0, 63) }
  $tray.Text = $t
}

# 우리 사이트 안의 화면만 연다
function Open-Page([string]$path) {
  if (-not $path -or -not $path.StartsWith('/') -or $path.StartsWith('//') -or $path.Contains('\')) { $path = $StartPage }
  try { Start-Process ($Server + $path) } catch { Write-Log "열기 실패: $($_.Exception.Message)" }
}

# ── 알림 상자: 화면 오른쪽 아래(작업 표시줄 위). '열기'·'닫기'·× 를 누르기 전까지 남는다 ──
$script:box = $null
$script:boxCount = 0
$DpiScale = 1.0
try { $g0 = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero); $DpiScale = $g0.DpiX / 96.0; $g0.Dispose() } catch {}
function Px([double]$n) { [int][Math]::Round($n * $DpiScale) }
$FontName = 'Malgun Gothic'
function New-BoxFont([double]$pt, [System.Drawing.FontStyle]$style = [System.Drawing.FontStyle]::Regular) {
  # 배율을 직접 곱하므로 글자는 화소 단위로
  New-Object System.Drawing.Font($FontName, [single](Px ($pt * 96 / 72)), $style, [System.Drawing.GraphicsUnit]::Pixel)
}

# ICO 안의 그림 하나(원하는 크기 이상 중 가장 작은 것)를 꺼낸다.
# 우리 ICO 는 PNG 로 담겨 있어 .NET Framework 의 Icon.ToBitmap() 이 실패하므로 PNG 를 직접 읽는다
function Get-IcoImage([string]$path, [int]$want) {
  try {
    $b = [IO.File]::ReadAllBytes($path)
    $n = [BitConverter]::ToUInt16($b, 4)
    $entries = for ($i = 0; $i -lt $n; $i++) {
      $e = 6 + 16 * $i
      [pscustomobject]@{ w = $(if ($b[$e] -eq 0) { 256 } else { [int]$b[$e] }); size = [BitConverter]::ToInt32($b, $e + 8); off = [BitConverter]::ToInt32($b, $e + 12) }
    }
    $best = @($entries | Where-Object { $_.w -ge $want } | Sort-Object w | Select-Object -First 1)
    if (-not $best) { $best = @($entries | Sort-Object w -Descending | Select-Object -First 1) }
    if (-not $best) { return $null }
    $png = New-Object byte[] $best[0].size
    [Array]::Copy($b, $best[0].off, $png, 0, $best[0].size)
    return [System.Drawing.Image]::FromStream((New-Object IO.MemoryStream(, $png)))
  } catch { return $null }
}

$BoxIcon = Get-IcoImage (Join-Path $Dir 'tray-on.ico') (Px 32)
$Fonts = @{
  head = New-BoxFont 9.5
  badge = New-BoxFont 9 ([System.Drawing.FontStyle]::Bold)
  title = New-BoxFont 12 ([System.Drawing.FontStyle]::Bold)
  cell = New-BoxFont 9.5
  cellB = New-BoxFont 9.5 ([System.Drawing.FontStyle]::Bold)
  small = New-BoxFont 9
  text = New-BoxFont 10
  x = New-BoxFont 15
  btn = New-BoxFont 9.5
}
function Col([string]$hex) { [System.Drawing.ColorTranslator]::FromHtml($hex) }
# 종류별 작은 표시 색(바탕, 글자): 내 수업 바뀜·새 신청·확인·안 됨·알림
$Tones = @{
  change = @('#FAECE7', '#712B13'); request = @('#E6F1FB', '#0C447C'); ask = @('#FAEEDA', '#633806')
  bad = @('#FCEBEB', '#791F1F'); info = @('#F1EFE8', '#444441')
}
$TF = [System.Windows.Forms.TextFormatFlags]
$OneLine = $TF::NoPrefix -bor $TF::SingleLine -bor $TF::VerticalCenter -bor $TF::EndEllipsis -bor $TF::NoPadding
function Measure-W([string]$t, $font) { if (-not $t) { return 0 }; [System.Windows.Forms.TextRenderer]::MeasureText($t, $font, (New-Object System.Drawing.Size(9999, 999)), $OneLine).Width }
# 여러 줄: 띄어쓰기에서만 줄을 바꾼다. 윈도우 줄바꿈은 한글을 글자 사이에서도 끊어('않습/니다') 직접 나눈다.
# 넘치는 줄은 마지막 줄 끝을 … 로
function Split-Lines([string]$t, $font, [int]$w, [int]$maxLines) {
  if (-not $t) { return ,@() }
  $out = New-Object System.Collections.Generic.List[string]
  $cur = ''
  foreach ($word in ($t -split ' ')) {
    $try = if ($cur) { "$cur $word" } else { $word }
    if (-not $cur -or (Measure-W $try $font) -le $w) { $cur = $try } else { $out.Add($cur); $cur = $word }
  }
  if ($cur) { $out.Add($cur) }
  if ($out.Count -gt $maxLines) {
    $last = $out[$maxLines - 1] + ' …'
    $out = $out.GetRange(0, $maxLines)
    $out[$maxLines - 1] = $last
  }
  return ,$out.ToArray()
}
function Get-LineH($font) { $font.Height + (Px 3) }
function Draw-Lines($g, [string[]]$lines, $font, [int]$x, [int]$y, [int]$w, $color) {
  $lh = Get-LineH $font
  for ($i = 0; $i -lt $lines.Count; $i++) {
    [System.Windows.Forms.TextRenderer]::DrawText($g, $lines[$i], $font, (New-Object System.Drawing.Rectangle($x, ($y + $i * $lh), $w, $lh)), $color, $OneLine)
  }
}

function Close-Box {
  # Close 가 창을 정리한다(상자 안 단추를 누르는 중에 Dispose 하면 오류가 나므로 Close 만)
  if ($script:box) { try { $script:box.Close() } catch {} }
  $script:box = $null
  $script:boxCount = 0
}
function Open-FromBox { $u = $script:lastUrl; Close-Box; Open-Page $u }

# 받은 때를 쉬운 말로
function Get-Ago {
  $m = [int][Math]::Floor(((Get-Date) - $script:boxAt).TotalMinutes)
  if ($m -lt 1) { '방금' } elseif ($m -lt 60) { "$m분 전" } else { $script:boxAt.ToString('H:mm') }
}

# 상자 안 자리 계산(크기·줄 너비). 그리기와 크기 맞추기가 함께 쓴다
function Get-BoxLayout {
  $c = $script:card
  $L = @{ left = (Px 20); right = (Px 16) }
  $lines = @($c.lines)
  $L.c1 = 0; $L.c2 = 0; $L.c4 = 0
  foreach ($r in $lines) {
    $L.c1 = [Math]::Max($L.c1, (Measure-W ([string]$r.what) $Fonts.cellB))
    $L.c2 = [Math]::Max($L.c2, (Measure-W ([string]$r.from) $Fonts.cell))
    $L.c4 = [Math]::Max($L.c4, (Measure-W ([string]$r.to) $Fonts.cellB))
  }
  # 과목 이름이 길면 반·과목 칸은 줄임표로(시간은 줄이지 않는다)
  $L.c1 = [Math]::Min($L.c1, (Px 112))
  $L.gap = Px 14
  $L.arrow = (Measure-W '→' $Fonts.cellB) + 2 * (Px 10)
  $L.gridW = if ($lines.Count) { $L.c1 + $L.gap + $L.c2 + $L.arrow + $L.c4 } else { 0 }
  $L.w = [Math]::Min((Px 480), [Math]::Max((Px 384), $L.left + $L.gridW + $L.right))
  $L.inner = $L.w - $L.left - $L.right
  $y = Px 12
  $L.headY = $y; $y += Px 28
  $L.titleY = $y; $y += Px 30
  $L.leadY = $y; $L.lead = Split-Lines ([string]$c.lead) $Fonts.small $L.inner 2; $L.leadH = $L.lead.Count * (Get-LineH $Fonts.small)
  if ($L.leadH) { $y += $L.leadH + (Px 6) }
  $L.rowH = Px 25
  $L.gridY = $y; $y += $lines.Count * $L.rowH
  $tail = @()
  if ([int]$c.more -gt 0) { $tail += "외 $([int]$c.more)개" }
  if ($c.note) { $tail += [string]$c.note }
  $L.tail = $tail -join ' · '
  $L.tailY = $y + $(if ($lines.Count) { Px 5 } else { 0 })
  $L.tailLines = Split-Lines $L.tail $Fonts.small $L.inner 2; $L.tailH = $L.tailLines.Count * (Get-LineH $Fonts.small)
  if ($L.tailH) { $y = $L.tailY + $L.tailH }
  $L.textY = $y; $L.text = Split-Lines ([string]$c.text) $Fonts.text $L.inner 4; $L.textH = $L.text.Count * (Get-LineH $Fonts.text)
  if ($L.textH) { $y += $L.textH }
  $L.btnY = $y + (Px 12)
  $L.h = $L.btnY + (Px 28) + (Px 12)
  return $L
}

function Draw-Box($g, $f) {
  $c = $script:card
  if (-not $c) { return }
  $L = Get-BoxLayout
  $TR = [System.Windows.Forms.TextRenderer]
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  # 테두리(연한 회색)와 왼쪽 코랄 띠
  $pen = New-Object System.Drawing.Pen((Col '#cfcfc7'), 1)
  $g.DrawRectangle($pen, 0, 0, $f.ClientSize.Width - 1, $f.ClientSize.Height - 1)
  $pen.Dispose()
  $g.FillRectangle((New-Object System.Drawing.SolidBrush((Col '#FF6F61'))), 0, 0, (Px 6), $f.ClientSize.Height)
  # 위 줄: 아이콘 · 바꿀랑 알림 · 방금(여러 건이면 새 소식 n건)
  if ($BoxIcon) { $g.DrawImage($BoxIcon, $L.left, $L.headY, (Px 20), (Px 20)) }
  $head = if ($script:boxCount -gt 1) { "바꿀랑 알림 · 새 소식 $($script:boxCount)건" } else { "바꿀랑 알림 · $(Get-Ago)" }
  $TR::DrawText($g, $head, $Fonts.head, (New-Object System.Drawing.Rectangle(($L.left + (Px 26)), $L.headY, (Px 260), (Px 20))), (Col '#6b6b66'), $OneLine)
  # 종류 표시 + 제목
  $tone = $Tones[[string]$c.tone]
  if (-not $tone) { $tone = $Tones.info }
  $bw = (Measure-W ([string]$c.badge) $Fonts.badge) + (Px 14)
  $bh = Px 20
  $by = $L.titleY + (Px 3)
  $r = Px 4
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($L.left, $by, 2 * $r, 2 * $r, 180, 90)
  $path.AddArc($L.left + $bw - 2 * $r, $by, 2 * $r, 2 * $r, 270, 90)
  $path.AddArc($L.left + $bw - 2 * $r, $by + $bh - 2 * $r, 2 * $r, 2 * $r, 0, 90)
  $path.AddArc($L.left, $by + $bh - 2 * $r, 2 * $r, 2 * $r, 90, 90)
  $path.CloseFigure()
  $g.FillPath((New-Object System.Drawing.SolidBrush((Col $tone[0]))), $path)
  $path.Dispose()
  $TR::DrawText($g, [string]$c.badge, $Fonts.badge, (New-Object System.Drawing.Rectangle($L.left, $by, $bw, $bh)), (Col $tone[1]), ($OneLine -bor $TF::HorizontalCenter))
  $tx = $L.left + $bw + (Px 8)
  $TR::DrawText($g, [string]$c.heading, $Fonts.title, (New-Object System.Drawing.Rectangle($tx, $L.titleY, ($f.ClientSize.Width - $tx - $L.right), (Px 26))), (Col '#111111'), $OneLine)
  # 표 위 한 줄(까닭 등)
  if ($L.leadH) { Draw-Lines $g $L.lead $Fonts.small $L.left $L.leadY $L.inner (Col '#555550') }
  # 수업 줄: 반·과목 │ 원래 → 바뀐 뒤
  $line = New-Object System.Drawing.Pen((Col '#ececE6'), 1)
  $i = 0
  foreach ($row in @($c.lines)) {
    $y = $L.gridY + $i * $L.rowH
    $g.DrawLine($line, $L.left, $y, $L.left + $L.gridW, $y)
    $x = $L.left
    $TR::DrawText($g, [string]$row.what, $Fonts.cellB, (New-Object System.Drawing.Rectangle($x, $y, $L.c1, $L.rowH)), (Col '#111111'), $OneLine)
    $x += $L.c1 + $L.gap
    $TR::DrawText($g, [string]$row.from, $Fonts.cell, (New-Object System.Drawing.Rectangle($x, $y, ($L.c2 + (Px 2)), $L.rowH)), (Col '#444441'), $OneLine)
    $x += $L.c2
    $TR::DrawText($g, '→', $Fonts.cellB, (New-Object System.Drawing.Rectangle($x, $y, $L.arrow, $L.rowH)), (Col '#D85A30'), ($OneLine -bor $TF::HorizontalCenter))
    $x += $L.arrow
    $TR::DrawText($g, [string]$row.to, $Fonts.cellB, (New-Object System.Drawing.Rectangle($x, $y, ($L.c4 + (Px 2)), $L.rowH)), (Col '#111111'), $OneLine)
    $i++
  }
  if ($i) { $g.DrawLine($line, $L.left, ($L.gridY + $i * $L.rowH), ($L.left + $L.gridW), ($L.gridY + $i * $L.rowH)) }
  $line.Dispose()
  if ($L.tailH) { Draw-Lines $g $L.tailLines $Fonts.small $L.left $L.tailY $L.inner (Col '#6b6b66') }
  if ($L.textH) { Draw-Lines $g $L.text $Fonts.text $L.left $L.textY $L.inner (Col '#333333') }
}

function New-Box {
  $f = New-Object BkrNotifyBox
  $f.FormBorderStyle = 'None'
  $f.StartPosition = 'Manual'
  $f.ShowInTaskbar = $false
  $f.TopMost = $true
  $f.BackColor = [System.Drawing.Color]::White
  $f.AutoScaleMode = 'None'
  $f.ClientSize = New-Object System.Drawing.Size((Px 384), (Px 156))
  $f.Cursor = [System.Windows.Forms.Cursors]::Hand
  # 글자·표는 직접 그린다(칸을 줄 맞춰 그리려고). 상자 어디를 눌러도 연다
  try { $f.GetType().GetProperty('DoubleBuffered', [Reflection.BindingFlags]'NonPublic,Instance').SetValue($f, $true, $null) } catch {}
  $f.add_Paint({ param($s, $e) try { Draw-Box $e.Graphics $s } catch { Write-Log "그리기 실패: $($_.Exception.Message)" } })
  $f.add_Click({ Open-FromBox })

  # × (닫기만)
  $script:boxX = New-Object System.Windows.Forms.Label
  $script:boxX.Text = '×'
  $script:boxX.TextAlign = 'MiddleCenter'
  $script:boxX.Font = $Fonts.x
  $script:boxX.ForeColor = Col '#8a8a84'
  $script:boxX.BackColor = [System.Drawing.Color]::White
  $script:boxX.add_Click({ Close-Box })
  $f.Controls.Add($script:boxX)

  $btn = { param([bool]$dark)
    $b = New-Object System.Windows.Forms.Button
    $b.FlatStyle = 'Flat'
    $b.Font = $Fonts.btn
    $b.BackColor = if ($dark) { Col '#111111' } else { [System.Drawing.Color]::White }
    $b.ForeColor = if ($dark) { [System.Drawing.Color]::White } else { Col '#333333' }
    $b.FlatAppearance.BorderColor = Col $(if ($dark) { '#111111' } else { '#cfcfc7' })
    $f.Controls.Add($b)
    $b
  }
  $script:boxOpen = & $btn $true
  $script:boxOpen.add_Click({ Open-FromBox })
  $script:boxClose = & $btn $false
  $script:boxClose.Text = '닫기'
  $script:boxClose.add_Click({ Close-Box })
  return $f
}

# 상자 크기·단추 자리를 지금 소식에 맞추고 오른쪽 아래에 둔다
function Set-BoxLayout {
  $f = $script:box
  $L = Get-BoxLayout
  $f.ClientSize = New-Object System.Drawing.Size($L.w, $L.h)
  $script:boxX.SetBounds(($L.w - (Px 40)), (Px 6), (Px 32), (Px 32))
  $u = [string]$script:lastUrl
  $script:boxOpen.Text = if ($script:boxCount -gt 1) { '모두 보기' } elseif ($u.StartsWith('/timetable')) { '시간표에서 보기' } elseif ($u.StartsWith('/requests')) { '신청 내역 보기' } else { '열기' }
  $ow = [Math]::Max((Px 76), ((Measure-W $script:boxOpen.Text $Fonts.btn) + (Px 28)))
  $cw = Px 64
  $script:boxClose.SetBounds(($L.w - $L.right - $cw), $L.btnY, $cw, (Px 28))
  $script:boxOpen.SetBounds(($L.w - $L.right - $cw - (Px 6) - $ow), $L.btnY, $ow, (Px 28))
  $wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $f.Location = New-Object System.Drawing.Point(($wa.Right - $f.Width - (Px 12)), ($wa.Bottom - $f.Height - (Px 12)))
  $f.Invalidate()
}

# 소식을 상자에 띄운다. 상자가 이미 떠 있으면 숫자를 더하고 가장 새 소식으로 바꾼다($count: 이번에 온 소식 수)
# $card: 서버가 정리해 보낸 모양(수업마다 한 줄). 없으면 제목·내용을 글로 보여 준다
function Show-Tip([string]$title, [string]$body, [string]$url, [int]$count = 1, $card = $null, [string]$at = '') {
  if ($body.Length -gt 220) { $body = $body.Substring(0, 220) + '…' }
  if (-not $card) { $card = [pscustomobject]@{ tone = 'info'; badge = '알림'; heading = $title; lead = $null; lines = @(); more = 0; note = $null; text = $body } }
  try {
    if (-not $script:box -or $script:box.IsDisposed) { $script:box = New-Box; $script:boxCount = 0 }
    $script:boxCount += $count
    $script:card = $card
    $script:boxAt = Get-Date
    if ($at) { try { $script:boxAt = [DateTime]::Parse($at).ToLocalTime() } catch {} }
    # 여러 건이면 '소식·할 일' 화면으로, 한 건이면 그 소식의 화면으로
    $script:lastUrl = if ($script:boxCount -gt 1) { $StartPage } else { $url }
    Set-BoxLayout
    if (-not $script:box.Visible) { $script:box.Show() }
    try { [System.Media.SystemSounds]::Asterisk.Play() } catch {}
  } catch {
    # 상자를 못 그리면 윈도우 기본 알림으로라도
    Write-Log "알림 상자 실패: $($_.Exception.Message)"
    $script:lastUrl = $url
    $tray.ShowBalloonTip(15000, $title, $body, [System.Windows.Forms.ToolTipIcon]::Info)
  }
}

function Invoke-Poll {
  if ($script:dead) { return }
  try {
    $r = Invoke-RestMethod -Uri "$Server/api/notify?since=$($script:since)" -Headers @{ Authorization = "Bearer $($cfg.token)" } -TimeoutSec 8 -UseBasicParsing
    if ($script:online -ne $true) {
      $script:online = $true
      $tray.Icon = $IconOn
    }
    $badge = [int]$r.badge
    Set-Tip $(if ($badge -gt 0) { "바꿀랑 알림 · 확인할 것 $badge" } else { '바꿀랑 알림 · 새 소식 없음' })
    if ([int]$r.v -gt $Version -and -not $script:toldUpdate) {
      $script:toldUpdate = $true
      Show-Tip '바꿀랑 알림' '알림 프로그램이 새로 나왔습니다. 바꿀랑 › 내 계정에서 다시 내려받아 설치해 주세요.' '/account'
    }
    if ($script:since -lt 0) {
      # 처음: 지난 소식을 하나씩 띄우지 않고 숫자만 알린다
      $script:since = [int]$r.latest
      Save-State
      if ($badge -gt 0) { Show-Tip '바꿀랑 알림' "확인할 것이 $badge 건 있습니다. 눌러서 보기" $StartPage }
      return
    }
    $items = @($r.items)
    if ($items.Count -gt 0) {
      $script:since = [int]$items[-1].id
      Save-State
      if (-not $script:muted) {
        if ($items.Count -eq 1) { Show-Tip ([string]$items[0].title) ([string]$items[0].body) ([string]$items[0].url) 1 $items[0].card ([string]$items[0].at) }
        # 여러 건이면 위 줄에 '새 소식 n건', 제목·내용은 가장 새 소식
        else { Show-Tip ([string]$items[-1].title) ([string]$items[-1].body) $StartPage $items.Count $items[-1].card ([string]$items[-1].at) }
      }
    } elseif ([int]$r.latest -gt $script:since) {
      # 10분보다 오래된 소식(꺼져 있던 동안 쌓인 것)은 하나씩 띄우지 않고 넘어간다
      $script:since = [int]$r.latest
      Save-State
    }
  } catch {
    $code = $null
    try { $code = [int]$_.Exception.Response.StatusCode } catch {}
    if ($code -eq 401) {
      $script:dead = $true
      $tray.Icon = $IconOff
      Set-Tip '바꿀랑 알림 · 연결 끊김(다시 내려받기)'
      Show-Tip '바꿀랑 알림 연결이 끊겼습니다' '관리자가 비밀번호를 재설정했거나 내 계정에서 연결을 끊었습니다. 바꿀랑 › 내 계정에서 알림 프로그램을 다시 내려받아 주세요.' '/account'
      Write-Log '연결 끊김(401)'
    } elseif ($script:online -ne $false) {
      # 교무실 PC가 꺼져 있을 때: 창을 띄우지 않고 조용히 기다린다
      $script:online = $false
      $tray.Icon = $IconOff
      Set-Tip '바꿀랑 알림 · 교무실 PC에 연결할 수 없음'
      Write-Log "연결 안 됨: $($_.Exception.Message)"
    }
  }
}

# 메뉴
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miHome = $menu.Items.Add('소식·할 일 보기')
$miHome.Font = New-Object System.Drawing.Font($miHome.Font, [System.Drawing.FontStyle]::Bold)
$miHome.add_Click({ Open-Page $StartPage })
$miTable = $menu.Items.Add('바꿀랑 열기')
$miTable.add_Click({ Open-Page '/timetable' })
$miMute = New-Object System.Windows.Forms.ToolStripMenuItem '알림 잠시 끄기'
$miMute.CheckOnClick = $true
$miMute.add_Click({ $script:muted = $miMute.Checked })
[void]$menu.Items.Add($miMute)
[void]$menu.Items.Add('-')
$miRemove = $menu.Items.Add('이 PC에서 알림 프로그램 지우기')
$miRemove.add_Click({
  $ok = [System.Windows.Forms.MessageBox]::Show("이 PC에서 바꿀랑 알림 프로그램을 지울까요?`n(바꿀랑에서 연결을 끊으려면 내 계정 › PC 알림에서 '연결 끊기')", '바꿀랑 알림', 'YesNo', 'Question')
  if ($ok -ne 'Yes') { return }
  try { Remove-Item -LiteralPath $StartupLink, $OldStartupLink -Force -ErrorAction SilentlyContinue } catch {}
  $tray.Visible = $false
  [System.Windows.Forms.Application]::Exit()
  try { Remove-Item -LiteralPath $Dir -Recurse -Force -ErrorAction SilentlyContinue } catch {}
  # C:\Baggulrang\알림 과 C:\Baggulrang 이 비었으면 함께 지운다(선생님 PC: 알림만 깔았던 경우)
  try {
    $up = Split-Path -Parent $Dir
    if ((Split-Path -Leaf $up) -eq '알림' -and -not (Get-ChildItem -LiteralPath $up -Force -ErrorAction SilentlyContinue)) {
      Remove-Item -LiteralPath $up -Force -ErrorAction SilentlyContinue
      $top = Split-Path -Parent $up
      if (-not (Get-ChildItem -LiteralPath $top -Force -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $top -Force -ErrorAction SilentlyContinue }
    }
  } catch {}
})
$miExit = $menu.Items.Add('끄기(다음에 컴퓨터를 켜면 다시 실행)')
$miExit.add_Click({
  $tray.Visible = $false
  [System.Windows.Forms.Application]::Exit()
})
$tray.ContextMenuStrip = $menu
$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Open-Page $StartPage } })
# 상자를 못 그려 윈도우 기본 알림으로 띄웠을 때
$tray.add_BalloonTipClicked({ Open-Page $script:lastUrl })

# 30초마다 확인(처음은 2초 뒤)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({
  $timer.Interval = 30000
  Invoke-Poll
})
$timer.Start()

Write-Log "시작(버전 $Version, $Server)"
try {
  [System.Windows.Forms.Application]::Run((New-Object System.Windows.Forms.ApplicationContext))
} finally {
  $timer.Stop()
  $tray.Visible = $false
  $tray.Dispose()
  $mutex.ReleaseMutex()
}
