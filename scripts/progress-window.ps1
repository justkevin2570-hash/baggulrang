# 진행 창: 업데이트(나중에는 설치)가 하는 일을 단계 목록 · 진행 막대로 보여 주는 작은 창(Windows 에 들어 있는 WPF).
#   일은 부르는 스크립트(update.ps1)가 하고, 이 창은 그 스크립트가 적는 상태 파일(JSON)만 0.3초마다 읽어 그린다.
#   그래서 이 창이 열리지 않거나 닫혀도 업데이트는 그대로 계속된다(부르는 쪽이 검은 창으로 알림).
#   상태 파일: common.ps1 의 New-UiStatus · Set-UiStep · Complete-ProgressWindow 가 쓴다.
#     title, sub, phase(running/done/failed), steps[{label, note, state(wait/now/done/skip/fail), right}],
#     detail(지금 하는 일 한 줄), message · body(끝났을 때 상자), url(선생님 주소), openUrl('바꿀랑 열기'), autoClose(초)
#   -Owner : 부른 스크립트의 PID. 끝을 알리지 않고 없어지면 '중간에 멈춤'으로 보여 준다
#   -Shot  : 창을 띄우지 않고 지금 상태를 PNG(2배 해상도)로만 그린다(CI 점검 · 시안)
param([string]$Status, [string]$Log, [int]$Owner = 0, [string]$Shot)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
$AppRoot = Split-Path -Parent $PSScriptRoot
$IconPng = Join-Path $AppRoot "public\icon-192.png"
$IconIco = Join-Path $PSScriptRoot "baggulrang.ico"

# XAML 속성값에 넣을 글자(따옴표 · < · & 와 줄바꿈)
function X([string]$s) {
  if (-not $s) { return "" }
  return ([Security.SecurityElement]::Escape($s)) -replace "`r?`n", "&#10;"
}

function Read-Status {
  try { return (Get-Content -LiteralPath $Status -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
}

function Step-Row($st, [int]$n) {
  $right = X $st.right
  switch ("$($st.state)") {
    "done" { $circle = "<Ellipse Width='26' Height='26' Fill='#111111'/><Path Data='M7.5,13.5 L11.5,17.5 L18.5,9.5' Stroke='White' StrokeThickness='2.4' StrokeStartLineCap='Round' StrokeEndLineCap='Round' StrokeLineJoin='Round'/>"; $tc = "#111111"; $fw = "Normal"; $rc = "#8a8a83" }
    "now"  { $circle = "<Ellipse Width='26' Height='26' Fill='#ff6a3d'/><TextBlock Text='$n' Foreground='White' FontWeight='Bold' FontSize='13' HorizontalAlignment='Center' VerticalAlignment='Center'/>"; $tc = "#111111"; $fw = "Bold"; $rc = "#ff6a3d" }
    "fail" { $circle = "<Ellipse Width='26' Height='26' Fill='#d92d20'/><Path Data='M9,9 L17,17 M17,9 L9,17' Stroke='White' StrokeThickness='2.4' StrokeStartLineCap='Round' StrokeEndLineCap='Round'/>"; $tc = "#b42318"; $fw = "Bold"; $rc = "#b42318" }
    "skip" { $circle = "<Ellipse Width='26' Height='26' Stroke='#cfcfc7' StrokeThickness='1.5'/><Path Data='M9,13 L17,13' Stroke='#a3a39b' StrokeThickness='2' StrokeStartLineCap='Round' StrokeEndLineCap='Round'/>"; $tc = "#8a8a83"; $fw = "Normal"; $rc = "#8a8a83" }
    default { $circle = "<Ellipse Width='26' Height='26' Stroke='#cfcfc7' StrokeThickness='1.5'/><TextBlock Text='$n' Foreground='#8a8a83' FontSize='13' HorizontalAlignment='Center' VerticalAlignment='Center'/>"; $tc = "#8a8a83"; $fw = "Normal"; $rc = "#8a8a83" }
  }
  $note = if ($st.note) { "<Run Text='  $(X $st.note)' FontSize='12.5' FontWeight='Normal' Foreground='#8a8a83'/>" } else { "" }
  # 지금 하는 단계의 오른쪽 글자는 창이 0.3초마다 '하는 중… 0:42' 로 바꾼다
  $name = if ("$($st.state)" -eq "now") { "Name='nowRight'" } else { "" }
  return @"
<Grid Margin='0,0,0,14'>
  <Grid.ColumnDefinitions><ColumnDefinition Width='40'/><ColumnDefinition Width='*'/><ColumnDefinition Width='Auto'/></Grid.ColumnDefinitions>
  <Grid Width='26' Height='26' HorizontalAlignment='Left'>$circle</Grid>
  <TextBlock Grid.Column='1' VerticalAlignment='Center' FontSize='15' FontWeight='$fw' Foreground='$tc' TextWrapping='Wrap'><Run Text='$(X $st.label)'/>$note</TextBlock>
  <TextBlock $name Grid.Column='2' VerticalAlignment='Center' FontSize='12.5' Foreground='$rc' Text='$right' Margin='12,0,0,0'/>
</Grid>
"@
}

function Btn([string]$name, [string]$text, [bool]$primary) {
  $style = if ($primary) { "Primary" } else { "Plain" }
  return "<Button Name='$name' Style='{StaticResource $style}' Content='$(X $text)'/>"
}

# 상태 하나를 창 내용(XAML)으로
function Build-Content($s) {
  $steps = @($s.steps)
  $rows = for ($i = 0; $i -lt $steps.Count; $i++) { Step-Row $steps[$i] ($i + 1) }
  $phase = "$($s.phase)"
  $middle = ""; $foot = ""; $buttons = ""
  if ($phase -eq "running") {
    $finished = @($steps | Where-Object { "$($_.state)" -in @("done", "skip") }).Count
    $doneW = [Math]::Max(1, [int](($finished + 0.5) * 100)); $restW = [Math]::Max(1, $steps.Count * 100 - $doneW)
    $middle = @"
<Grid Margin='0,6,0,0' Height='6'>
  <Grid.ColumnDefinitions><ColumnDefinition Width='$doneW*'/><ColumnDefinition Width='$restW*'/></Grid.ColumnDefinitions>
  <Border Grid.ColumnSpan='2' CornerRadius='3' Background='#e2e2dc'/>
  <Border CornerRadius='3' Background='#ff6a3d'/>
</Grid>
<TextBlock Text='$(X $s.detail)' FontSize='12.5' Foreground='#55554f' Margin='0,8,0,0' TextWrapping='Wrap' MinHeight='17'/>
"@
    $foot = "창을 닫지 마세요. 다 되면 저절로 닫힙니다."
    $buttons = Btn "btnLog" "자세한 기록" $false
  } elseif ($phase -eq "done") {
    $urlLine = if ($s.url) { "<TextBlock FontSize='13' Foreground='#55554f' Margin='0,6,0,0'><Run Text='선생님 주소  '/><Run Text='$(X $s.url)' FontFamily='Consolas' Foreground='#111111'/></TextBlock>" } else { "" }
    $bodyLine = if ($s.body) { "<TextBlock FontSize='13' Foreground='#55554f' Margin='0,6,0,0' TextWrapping='Wrap' Text='$(X $s.body)'/>" } else { "" }
    $middle = @"
<Border CornerRadius='10' Background='#f5f5f1' Padding='18,14' Margin='0,4,0,0'>
  <StackPanel>
    <TextBlock FontSize='16' FontWeight='Bold' Foreground='#111111' TextWrapping='Wrap' Text='$(X $s.message)'/>
    $bodyLine
    $urlLine
  </StackPanel>
</Border>
"@
    $buttons = if ($s.openUrl) { (Btn "btnClose" "닫기" $false) + (Btn "btnOpen" "바꿀랑 열기" $true) } else { Btn "btnClose" "닫기" $true }
  } else {
    $bodyLine = if ($s.body) { "<TextBlock FontSize='13' Foreground='#55554f' Margin='0,6,0,0' TextWrapping='Wrap' Text='$(X $s.body)'/>" } else { "" }
    $middle = @"
<Border CornerRadius='10' Background='#fff4ef' BorderBrush='#fecaca' BorderThickness='1' Padding='18,14' Margin='0,4,0,0'>
  <StackPanel>
    <TextBlock FontSize='15' FontWeight='Bold' Foreground='#b42318' TextWrapping='Wrap' Text='$(X $s.message)'/>
    $bodyLine
  </StackPanel>
</Border>
"@
    $buttons = (Btn "btnLog" "기록 열기" $false) + (Btn "btnClose" "닫기" $true)
  }
  $icon = if (Test-Path -LiteralPath $IconPng) { "<Image Source='$(X $IconPng)' Width='44' Height='44' Margin='0,0,14,0' VerticalAlignment='Center'/>" } else { "" }
  return @"
<Border xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'
        Background='#f5f5f1' UseLayoutRounding='True' SnapsToDevicePixels='True'
        TextOptions.TextFormattingMode='Display' TextElement.FontFamily='Malgun Gothic, Segoe UI'>
  <Border.Resources>
    <Style x:Key='Base' TargetType='Button'>
      <Setter Property='Cursor' Value='Hand'/>
      <Setter Property='FontSize' Value='14'/>
      <Setter Property='Foreground' Value='#111111'/>
      <Setter Property='Margin' Value='8,0,0,0'/>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='Button'>
            <Border x:Name='b' CornerRadius='8' Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='{TemplateBinding BorderThickness}' Padding='{TemplateBinding Padding}'>
              <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property='IsMouseOver' Value='True'><Setter TargetName='b' Property='Opacity' Value='0.85'/></Trigger>
              <Trigger Property='IsKeyboardFocused' Value='True'><Setter TargetName='b' Property='BorderBrush' Value='#111111'/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key='Plain' TargetType='Button' BasedOn='{StaticResource Base}'>
      <Setter Property='Background' Value='White'/>
      <Setter Property='BorderBrush' Value='#cfcfc7'/>
      <Setter Property='BorderThickness' Value='1'/>
      <Setter Property='Padding' Value='16,8'/>
    </Style>
    <Style x:Key='Primary' TargetType='Button' BasedOn='{StaticResource Base}'>
      <Setter Property='Background' Value='#ff6a3d'/>
      <Setter Property='BorderBrush' Value='#ff6a3d'/>
      <Setter Property='BorderThickness' Value='1'/>
      <Setter Property='Padding' Value='18,8'/>
      <Setter Property='FontWeight' Value='Bold'/>
    </Style>
  </Border.Resources>
  <Border Margin='18' Background='White' CornerRadius='12' BorderBrush='#e2e2dc' BorderThickness='1' Padding='28,24,28,22'>
    <StackPanel>
      <StackPanel Orientation='Horizontal' Margin='0,0,0,4'>
        $icon
        <StackPanel VerticalAlignment='Center'>
          <TextBlock Text='$(X $s.title)' FontSize='22' FontWeight='Bold' Foreground='#111111'/>
          <TextBlock Text='$(X $s.sub)' FontSize='13.5' Foreground='#55554f' Margin='0,3,0,0'/>
        </StackPanel>
      </StackPanel>
      <Border Height='1' Background='#e2e2dc' Margin='0,18,0,20'/>
      $($rows -join "`n")
      $middle
      <Grid Margin='0,18,0,0'>
        <Grid.ColumnDefinitions><ColumnDefinition Width='*'/><ColumnDefinition Width='Auto'/></Grid.ColumnDefinitions>
        <TextBlock Name='footLeft' Text='$(X $foot)' FontSize='12.5' Foreground='#8a8a83' VerticalAlignment='Center' TextWrapping='Wrap' Margin='0,0,12,0'/>
        <StackPanel Grid.Column='1' Orientation='Horizontal'>$buttons</StackPanel>
      </Grid>
    </StackPanel>
  </Border>
</Border>
"@
}

function Format-Elapsed([TimeSpan]$t) { "{0}:{1:00}" -f [int][Math]::Floor($t.TotalMinutes), $t.Seconds }

# --- PNG 로만 그리기(CI · 시안) ---
if ($Shot) {
  $s = Read-Status
  if (-not $s) { throw "상태 파일을 읽지 못했습니다: $Status" }
  $el = [Windows.Markup.XamlReader]::Parse((Build-Content $s))
  $now = $el.FindName("nowRight"); if ($now) { $now.Text = "하는 중… 0:42" }
  if ("$($s.phase)" -eq "done" -and [int]$s.autoClose -gt 0) { $el.FindName("footLeft").Text = "$([int]$s.autoClose)초 뒤 저절로 닫힙니다." }
  $el.Measure([Windows.Size]::new(600, [double]::PositiveInfinity))
  $h = [Math]::Ceiling($el.DesiredSize.Height)
  $el.Arrange([Windows.Rect]::new(0, 0, 600, $h)); $el.UpdateLayout()
  $rtb = [Windows.Media.Imaging.RenderTargetBitmap]::new(1200, [int]($h * 2), 192, 192, [Windows.Media.PixelFormats]::Pbgra32)
  $rtb.Render($el)
  $enc = [Windows.Media.Imaging.PngBitmapEncoder]::new()
  $enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($rtb))
  $fs = [IO.File]::Create($Shot); try { $enc.Save($fs) } finally { $fs.Close() }
  exit 0
}

# --- 창 ---
$script:cur = $null          # 지금 그린 상태
$script:stamp = $null        # 상태 파일을 마지막으로 읽은 시각(바뀌었을 때만 다시 그림)
$script:stepKey = ""         # 지금 단계(바뀌면 걸린 시간을 0 부터)
$script:stepAt = Get-Date
$script:doneAt = $null
$script:ownerGoneAt = $null
$script:forceClose = $false

$win = New-Object Windows.Window
$win.Title = "바꿀랑"
$win.Width = 600
$win.SizeToContent = "Height"
$win.ResizeMode = "CanMinimize"
$win.WindowStartupLocation = "CenterScreen"
$win.Background = [Windows.Media.BrushConverter]::new().ConvertFromString("#f5f5f1")
try { $win.Icon = [Windows.Media.Imaging.BitmapFrame]::Create([Uri]$IconIco) } catch { }

function Open-Log { if ($Log -and (Test-Path -LiteralPath $Log)) { Start-Process notepad.exe -ArgumentList "`"$Log`"" } }

function Show-State($s) {
  $script:cur = $s
  $win.Title = "$($s.title)"
  $el = [Windows.Markup.XamlReader]::Parse((Build-Content $s))
  $b = $el.FindName("btnLog"); if ($b) { $b.Add_Click({ Open-Log }) }
  $b = $el.FindName("btnClose"); if ($b) { $b.Add_Click({ $script:forceClose = $true; $win.Close() }) }
  $b = $el.FindName("btnOpen"); if ($b) { $b.Add_Click({ try { Start-Process "$($script:cur.openUrl)" } catch { }; $script:forceClose = $true; $win.Close() }) }
  $win.Content = $el
  $key = "$(@($s.steps | ForEach-Object { $_.state }) -join ',')"
  $nowIdx = [array]::IndexOf(@($s.steps | ForEach-Object { "$($_.state)" }), "now")
  if ("$nowIdx" -ne $script:stepKey) { $script:stepKey = "$nowIdx"; $script:stepAt = Get-Date }
  if ("$($s.phase)" -ne "running" -and -not $script:doneAt) {
    $script:doneAt = Get-Date
    $win.Activate() | Out-Null
    $f = $el.FindName("btnClose"); if ($f) { $f.Focus() | Out-Null }
  }
  Update-Live
}

# 0.3초마다: 걸린 시간 · 닫히기까지 남은 시간
function Update-Live {
  if (-not $win.Content) { return }
  $now = $win.Content.FindName("nowRight")
  if ($now -and "$($script:cur.phase)" -eq "running") { $now.Text = "하는 중… " + (Format-Elapsed ((Get-Date) - $script:stepAt)) }
  if ("$($script:cur.phase)" -eq "done" -and [int]$script:cur.autoClose -gt 0 -and $script:doneAt) {
    $left = [int]$script:cur.autoClose - [int][Math]::Floor(((Get-Date) - $script:doneAt).TotalSeconds)
    if ($left -le 0) { $script:forceClose = $true; $win.Close(); return }
    $win.Content.FindName("footLeft").Text = "${left}초 뒤 저절로 닫힙니다."
  }
}

function Poll {
  try {
    $t = (Get-Item -LiteralPath $Status -ErrorAction Stop).LastWriteTimeUtc
    if ($t -ne $script:stamp) {
      $s = Read-Status
      if ($s) { $script:stamp = $t; Show-State $s }
    }
  } catch { }
  # 부른 스크립트가 끝을 알리지 않고 없어졌으면(강제로 닫힘 등) 그렇다고 보여 준다(파일을 마지막으로 한 번 더 읽고 2초 뒤)
  if ($Owner -and $script:cur -and "$($script:cur.phase)" -eq "running" -and -not (Get-Process -Id $Owner -ErrorAction SilentlyContinue)) {
    if (-not $script:ownerGoneAt) { $script:ownerGoneAt = Get-Date }
    elseif (((Get-Date) - $script:ownerGoneAt).TotalSeconds -ge 2) {
      $s = $script:cur
      foreach ($st in @($s.steps)) { if ("$($st.state)" -eq "now") { $st.state = "fail"; $st.right = "멈춤" } }
      $s.phase = "failed"; $s.sub = "중간에 멈췄습니다."
      $s.message = "업데이트가 끝을 알리지 않고 멈췄습니다."
      $s.body = "'기록 열기'로 어디까지 했는지 확인하세요. 바꿀랑이 열리지 않으면 바탕화면 '바꿀랑 업데이트'를 다시 실행하세요."
      Show-State $s
    }
  }
  Update-Live
}

$win.Add_Closing({
  param($sender, $e)
  if (-not $script:forceClose -and $script:cur -and "$($script:cur.phase)" -eq "running") {
    $r = [Windows.MessageBox]::Show($win, "업데이트는 이 창을 닫아도 계속됩니다.`n그래도 창을 닫을까요?", "바꿀랑", "YesNo", "Question")
    if ($r -ne "Yes") { $e.Cancel = $true }
  }
})
$win.Add_ContentRendered({ $win.Topmost = $false; $win.Activate() | Out-Null })

Poll
if (-not $script:cur) { Show-State ([pscustomobject]@{ title = "바꿀랑"; sub = "준비하는 중입니다."; phase = "running"; steps = @(); detail = "" }) }
$timer = New-Object Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(300)
$timer.Add_Tick({ Poll })
$timer.Start()
$win.Topmost = $true
$app = New-Object Windows.Application
$app.ShutdownMode = "OnMainWindowClose"
[void]$app.Run($win)
