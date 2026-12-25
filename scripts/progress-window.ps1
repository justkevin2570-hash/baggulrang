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
# 그림: 이 스크립트 옆(Start-ProgressWindow 가 임시 폴더에 함께 복사해 둠) → 프로젝트 폴더 순으로 찾는다
#   (임시 폴더에서 열면 지우거나 바꿔 끼우는 프로젝트 폴더의 파일을 창이 붙잡지 않는다)
$IconPng = Join-Path $PSScriptRoot "icon-192.png"
if (-not (Test-Path -LiteralPath $IconPng)) { $IconPng = Join-Path $AppRoot "public\icon-192.png" }
$IconIco = Join-Path $PSScriptRoot "baggulrang.ico"
# 모양: 앱(globals.css) · 설명서와 같은 블록 디자인. 단계마다 블록 하나, 끝나면 초록 · 지금은 주황
#   제목 글꼴은 옆의 window-jua.ttf(주아. SIL OFL 1.1, 허락 글은 public/guide/fonts/OFL-Jua.txt). 없으면 맑은 고딕으로 보인다
$Disp = "Malgun Gothic"
$JuaTtf = Join-Path $PSScriptRoot "window-jua.ttf"
if (Test-Path -LiteralPath $JuaTtf) { $Disp = ([Uri]((Split-Path -Parent $JuaTtf) + "\")).AbsoluteUri + "#Guide Jua, Malgun Gothic" }

# XAML 속성값에 넣을 글자(따옴표 · < · & 와 줄바꿈)
function X([string]$s) {
  if (-not $s) { return "" }
  return ([Security.SecurityElement]::Escape($s)) -replace "`r?`n", "&#10;"
}

function Read-Status {
  try { return (Get-Content -LiteralPath $Status -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
}

# 아래쪽 턱이 있는 블록(바깥이 턱 색, 안쪽이 면 색)
function Block([string]$bg, [string]$lip, [string]$inner, [string]$pad = "18,12", [string]$margin = "0,12,0,0", [int]$radius = 14, [int]$depth = 5) {
  return "<Border CornerRadius='$radius' Background='$lip' Margin='$margin'><Border CornerRadius='$radius' Background='$bg' Padding='$pad' Margin='0,0,0,$depth'>$inner</Border></Border>"
}

# 단계 하나 = 판에 끼운 블록 하나
function Step-Row($st, [int]$n, [bool]$tight) {
  $right = X $st.right
  $check = "<Path Data='M6.5,11.5 L10,15 L16,8' Stroke='White' StrokeThickness='2.4' StrokeStartLineCap='Round' StrokeEndLineCap='Round' StrokeLineJoin='Round'/>"
  $num = "<TextBlock Text='$n' FontFamily='$(X $Disp)' FontSize='14' HorizontalAlignment='Center' VerticalAlignment='Center' Foreground='{0}'/>"
  $dot = "#1d3150"; $fw = "Bold"
  switch ("$($st.state)") {
    "done" { $bg = "#7ceba6"; $lip = "#35b56b"; $tc = "#0f3d24"; $dot = "#14532d"; $mark = $check }
    "now"  { $bg = "#ff6a3d"; $lip = "#c4451b"; $tc = "#2b0e02"; $dot = "#2b0e02"; $mark = $num -f "White" }
    "fail" { $bg = "#d92d20"; $lip = "#8f1a12"; $tc = "#ffffff"; $dot = "#7a1710"; $mark = "<Path Data='M7,7 L15,15 M15,7 L7,15' Stroke='White' StrokeThickness='2.4' StrokeStartLineCap='Round' StrokeEndLineCap='Round'/>" }
    # 아직(또는 할 필요 없는) 단계: 블록이 끼워지지 않은 빈 자리
    "skip" { $bg = "#a3bdcf"; $lip = "#a3bdcf"; $tc = "#33495f"; $dot = "#8fabbf"; $fw = "Normal"; $mark = "<Path Data='M7,11 L15,11' Stroke='#1d3150' StrokeThickness='2' StrokeStartLineCap='Round' StrokeEndLineCap='Round'/>" }
    default { $bg = "#a3bdcf"; $lip = "#a3bdcf"; $tc = "#253a55"; $dot = "#c3d6e2"; $fw = "Normal"; $mark = $num -f "#1d3150" }
  }
  $note = if ($st.note) { "<Run Text='  $(X $st.note)' FontSize='12.5' FontWeight='Normal'/>" } else { "" }
  # 지금 하는 단계의 오른쪽 글자는 창이 0.3초마다 '진행 중 0:42' 로 바꾼다
  $name = if ("$($st.state)" -eq "now") { "Name='nowRight' FontWeight='Bold'" } else { "" }
  $pad = if ($tight) { "9,3,14,3" } else { "11,8,16,8" }
  $inner = @"
<Grid>
  <Grid.ColumnDefinitions><ColumnDefinition Width='33'/><ColumnDefinition Width='*'/><ColumnDefinition Width='Auto'/></Grid.ColumnDefinitions>
  <Grid Width='22' Height='22' HorizontalAlignment='Left'><Ellipse Width='22' Height='22' Fill='$dot'/>$mark</Grid>
  <TextBlock Grid.Column='1' VerticalAlignment='Center' FontSize='14.5' FontWeight='$fw' Foreground='$tc' TextWrapping='Wrap'><Run Text='$(X $st.label)'/>$note</TextBlock>
  <TextBlock $name Grid.Column='2' VerticalAlignment='Center' FontSize='12.5' Foreground='$tc' Text='$right' Margin='12,0,0,0'/>
</Grid>
"@
  $gap = if ($n -gt 1) { "0,5,0,0" } else { "0" }
  return "<Grid Name='step$n' RenderTransformOrigin='0.5,0.5'><Grid.RenderTransform><ScaleTransform/></Grid.RenderTransform>$(Block $bg $lip $inner $pad $gap 9 4)</Grid>"
}

# 흰 블록에 담는 상자(묻기 · 끝 · 실패)의 제목과 본문
function Box-Title([string]$t, [string]$color = "#1d3150") { "<TextBlock FontFamily='$(X $Disp)' TextOptions.TextFormattingMode='Ideal' FontSize='20' Foreground='$color' TextWrapping='Wrap' Text='$(X $t)'/>" }
function Box-Body([string]$t) { if ($t) { "<TextBlock FontSize='13' Foreground='#48607a' Margin='0,6,0,0' TextWrapping='Wrap' LineHeight='20' Text='$(X $t)'/>" } else { "" } }

function Btn([string]$name, [string]$text, [bool]$primary, [bool]$default = $false) {
  $style = if ($primary) { "Primary" } else { "Plain" }
  $d = if ($default) { " IsDefault='True'" } else { "" }
  return "<Button Name='$name' Style='{StaticResource $style}' Content='$(X $text)'$d/>"
}

# 상태 하나를 창 내용(XAML)으로
function Build-Content($s) {
  $steps = @($s.steps)
  # 단계가 많으면(설치 7단계) 블록을 낮춰 작은 화면에서도 버튼까지 보이게
  $tight = $steps.Count -gt 5
  $rows = for ($i = 0; $i -lt $steps.Count; $i++) { Step-Row $steps[$i] ($i + 1) $tight }
  $phase = "$($s.phase)"
  $middle = ""; $foot = ""; $buttons = ""
  if ($phase -eq "running") {
    $finished = @($steps | Where-Object { "$($_.state)" -in @("done", "skip") }).Count
    $doneW = [Math]::Max(1, [int](($finished + 0.5) * 100)); $restW = [Math]::Max(1, $steps.Count * 100 - $doneW)
    $middle = @"
<Grid Margin='2,14,2,0' Height='14'>
  <Grid.ColumnDefinitions><ColumnDefinition Width='$doneW*'/><ColumnDefinition Width='$restW*'/></Grid.ColumnDefinitions>
  <Border Grid.ColumnSpan='2' CornerRadius='7' Background='#a3bdcf'/>
  <Border CornerRadius='7' Background='#dda71c'><Border CornerRadius='7' Background='#ffdc5e' Margin='0,0,0,3'/></Border>
</Grid>
<TextBlock Text='$(X $s.detail)' FontSize='13' Foreground='#1d3150' Margin='4,8,4,0' TextWrapping='Wrap' MinHeight='18'/>
"@
    $foot = "창을 닫지 마세요. 다 되면 저절로 닫힙니다."
    $buttons = Btn "btnLog" "자세한 기록" $false
  } elseif ($phase -eq "done") {
    $urlLine = if ($s.url -and $s.bigUrl) {
      @"
<TextBlock FontSize='13' Foreground='#48607a' Margin='0,12,0,5' Text='선생님들께 안내할 주소'/>
<Grid>
  <Grid.ColumnDefinitions><ColumnDefinition Width='*'/><ColumnDefinition Width='Auto'/></Grid.ColumnDefinitions>
  <Border CornerRadius='9' Background='#fff3b8' BorderBrush='#dda71c' BorderThickness='1' Padding='14,8'>
    <TextBlock Text='$(X $s.url)' FontFamily='Consolas' FontSize='20' FontWeight='Bold' Foreground='#1d3150' VerticalAlignment='Center' TextWrapping='Wrap'/>
  </Border>
  <Button Grid.Column='1' Name='btnCopy' Style='{StaticResource Plain}' Content='주소 복사' VerticalAlignment='Stretch'/>
</Grid>
"@
    } elseif ($s.url) { "<TextBlock FontSize='13' Foreground='#48607a' Margin='0,6,0,0'><Run Text='선생님 접속 주소  '/><Run Text='$(X $s.url)' FontFamily='Consolas' FontWeight='Bold' Foreground='#1d3150'/></TextBlock>" } else { "" }
    $todo = if ($s.todo) { "<TextBlock FontSize='12.5' Foreground='#48607a' Margin='0,10,0,0' TextWrapping='Wrap' Text='$(X ((@($s.todo)) -join "`n"))' LineHeight='19'/>" } else { "" }
    $middle = Block "#ffffff" "#a9c0d1" "<StackPanel>$(Box-Title $s.message "#14532d")$(Box-Body $s.body)$urlLine$todo</StackPanel>"
    $buttons = if ($s.resultFile) { (Btn "btnResult" "설치 결과 보기" $false) + (Btn "btnOpen" "바꿀랑 열기" $true) }
      elseif ($s.openUrl) { (Btn "btnClose" "닫기" $false) + (Btn "btnOpen" "바꿀랑 열기" $true) } else { Btn "btnClose" "닫기" $true }
  } elseif ($phase -eq "ask") {
    # 묻기: 제목 · 설명 · 정보 줄(이름 : 값) · 입력 칸 · 알림, 버튼은 아래 줄에
    $a = $s.ask
    $info = ""
    if ($a.info) {
      $r = 0
      $pairs = @($a.info)
      # 한 줄짜리 정보가 PowerShell 에서 풀려 ["이름", "값"] 으로 왔으면 둘씩 다시 묶는다
      if ($pairs.Count -gt 0 -and $pairs[0] -is [string]) { $pairs = @(for ($i = 0; $i -lt $pairs.Count; $i += 2) { , @($pairs[$i], $(if ($i + 1 -lt $pairs.Count) { $pairs[$i + 1] } else { "" })) }) }
      $cells = foreach ($pair in $pairs) {
        "<TextBlock Grid.Row='$r' FontSize='13' Foreground='#48607a' Margin='0,0,18,6' Text='$(X $pair[0])'/><TextBlock Grid.Row='$r' Grid.Column='1' FontSize='13' FontWeight='Bold' Foreground='#1d3150' Margin='0,0,0,6' TextWrapping='Wrap' Text='$(X $pair[1])'/>"
        $r++
      }
      $rowDefs = (1..$r | ForEach-Object { "<RowDefinition Height='Auto'/>" }) -join ""
      $info = "<Grid Margin='0,10,0,0'><Grid.ColumnDefinitions><ColumnDefinition Width='Auto'/><ColumnDefinition Width='*'/></Grid.ColumnDefinitions><Grid.RowDefinitions>$rowDefs</Grid.RowDefinitions>$($cells -join '')</Grid>"
    }
    $fields = foreach ($f in @($a.fields)) {
      if (-not $f) { continue }
      $box = if ("$($f.type)" -eq "password") { "<PasswordBox Name='f_$($f.id)' BorderThickness='0' Background='Transparent' Foreground='#1d3150' CaretBrush='#1d3150' FontSize='14' VerticalContentAlignment='Center'/>" }
             else { "<TextBox Name='f_$($f.id)' BorderThickness='0' Background='Transparent' Foreground='#1d3150' CaretBrush='#1d3150' FontSize='14' VerticalContentAlignment='Center' Text='$(X $f.value)'/>" }
      @"
<Grid Margin='0,10,0,0'>
  <Grid.ColumnDefinitions><ColumnDefinition Width='130'/><ColumnDefinition Width='*'/></Grid.ColumnDefinitions>
  <TextBlock FontSize='13.5' FontWeight='Bold' Foreground='#1d3150' VerticalAlignment='Center' Text='$(X $f.label)'/>
  <Border Grid.Column='1' CornerRadius='8' Background='#f1f6f9' BorderBrush='#7f9db3' BorderThickness='1.5' Padding='10,6'>$box</Border>
</Grid>
"@
    }
    $err = if ($a.error) { "<TextBlock FontSize='13' FontWeight='Bold' Foreground='#b42318' Margin='0,10,0,0' TextWrapping='Wrap' Text='$(X $a.error)'/>" } else { "" }
    $middle = Block "#ffffff" "#a9c0d1" "<StackPanel>$(Box-Title $a.title)$(Box-Body $a.body)$info$($fields -join '')$err</StackPanel>"
    $foot = "$($a.foot)"
    $buttons = (@($a.buttons) | ForEach-Object { Btn "ans_$($_.id)" "$($_.label)" ([bool]$_.primary) ([bool]$_.primary) }) -join ""
  } else {
    $middle = Block "#ffffff" "#a9c0d1" "<StackPanel>$(Box-Title $s.message "#b42318")$(Box-Body $s.body)</StackPanel>"
    $buttons = (Btn "btnLog" "기록 열기" $false) + (Btn "btnClose" "닫기" $true)
  }
  $icon = if (Test-Path -LiteralPath $IconPng) { "<Image Source='$(X $IconPng)' Width='46' Height='46' Margin='0,0,14,0' VerticalAlignment='Center'/>" } else { "" }
  # 단계가 아직 없으면(막 열렸을 때) 빈 판은 그리지 않는다
  $board = if ($steps.Count) { Block "#b3cbdb" "#7f9db3" "<StackPanel>$($rows -join "`n")</StackPanel>" $(if ($tight) { "7" } else { "9" }) "0" 16 6 } else { "" }
  return @"
<Border xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' xmlns:x='http://schemas.microsoft.com/winfx/2006/xaml'
        Background='#d9e8f1' UseLayoutRounding='True' SnapsToDevicePixels='True'
        TextOptions.TextFormattingMode='Display' TextElement.FontFamily='Malgun Gothic, Segoe UI'>
  <Border.Resources>
    <!-- 블록 버튼: 누르면 턱만큼 내려간다 -->
    <Style x:Key='Base' TargetType='Button'>
      <Setter Property='Cursor' Value='Hand'/>
      <Setter Property='FontFamily' Value='$(X $Disp)'/>
      <Setter Property='TextOptions.TextFormattingMode' Value='Ideal'/>
      <Setter Property='FontSize' Value='17'/>
      <Setter Property='Margin' Value='9,0,0,0'/>
      <Setter Property='FocusVisualStyle' Value='{x:Null}'/>
      <Setter Property='Template'>
        <Setter.Value>
          <ControlTemplate TargetType='Button'>
            <Grid>
              <Border x:Name='lip' CornerRadius='10' Background='{TemplateBinding BorderBrush}' Margin='0,4,0,0'/>
              <Border x:Name='b' CornerRadius='10' Background='{TemplateBinding Background}' BorderBrush='{TemplateBinding BorderBrush}' BorderThickness='1.5' Padding='{TemplateBinding Padding}' Margin='0,0,0,4'>
                <ContentPresenter HorizontalAlignment='Center' VerticalAlignment='Center'/>
              </Border>
            </Grid>
            <ControlTemplate.Triggers>
              <Trigger Property='IsMouseOver' Value='True'><Setter TargetName='b' Property='Opacity' Value='0.92'/></Trigger>
              <Trigger Property='IsKeyboardFocused' Value='True'><Setter TargetName='b' Property='BorderBrush' Value='#1d3150'/></Trigger>
              <Trigger Property='IsPressed' Value='True'><Setter TargetName='b' Property='Margin' Value='0,4,0,0'/></Trigger>
              <Trigger Property='IsEnabled' Value='False'><Setter Property='Opacity' Value='0.5'/></Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key='Plain' TargetType='Button' BasedOn='{StaticResource Base}'>
      <Setter Property='Foreground' Value='#1d3150'/>
      <Setter Property='Background' Value='White'/>
      <Setter Property='BorderBrush' Value='#a9c0d1'/>
      <Setter Property='Padding' Value='16,8,16,6'/>
    </Style>
    <Style x:Key='Primary' TargetType='Button' BasedOn='{StaticResource Base}'>
      <Setter Property='Foreground' Value='#2b0e02'/>
      <Setter Property='Background' Value='#ff6a3d'/>
      <Setter Property='BorderBrush' Value='#c4451b'/>
      <Setter Property='Padding' Value='20,8,20,6'/>
    </Style>
  </Border.Resources>
  <DockPanel LastChildFill='True'>
    <!-- 머리: 앱의 파란 띠 -->
    <Border DockPanel.Dock='Top' Background='#173f8a'>
      <Border Background='#2559b8' Margin='0,0,0,5' Padding='24,$(if ($tight) { 9 } else { 14 })'>
        <StackPanel Orientation='Horizontal'>
          $icon
          <StackPanel VerticalAlignment='Center'>
            <TextBlock Text='$(X $s.title)' FontFamily='$(X $Disp)' TextOptions.TextFormattingMode='Ideal' FontSize='27' Foreground='White'/>
            <TextBlock Text='$(X $s.sub)' FontSize='13.5' Foreground='#dbe8ff' Margin='0,2,0,0'/>
          </StackPanel>
        </StackPanel>
      </Border>
    </Border>
    <Grid DockPanel.Dock='Bottom' Margin='22,$(if ($tight) { '11,22,13' } else { '14,22,18' })'>
      <Grid.ColumnDefinitions><ColumnDefinition Width='*'/><ColumnDefinition Width='Auto'/></Grid.ColumnDefinitions>
      <TextBlock Name='footLeft' Text='$(X $foot)' FontSize='12.5' Foreground='#48607a' VerticalAlignment='Center' TextWrapping='Wrap' Margin='4,0,12,0'/>
      <StackPanel Grid.Column='1' Orientation='Horizontal'>$buttons</StackPanel>
    </Grid>
    <!-- 화면이 작아 창이 넘치면 가운데(단계 판 · 상자)만 스크롤되고 아래 버튼 줄은 늘 보인다 -->
    <ScrollViewer Name='scroll' VerticalScrollBarVisibility='Auto' Focusable='False' Margin='0,$(if ($tight) { 13 } else { 18 }),0,0'>
      <StackPanel Margin='22,0'>
        $board
        $middle
      </StackPanel>
    </ScrollViewer>
  </DockPanel>
</Border>
"@
}

function Write-WindowError($err) {
  try { Add-Content -LiteralPath "$(if ($Log) { $Log } else { $Status }).window-error.txt" -Value "[$(Get-Date -Format 'HH:mm:ss')] $err`n$($err.ScriptStackTrace)" -Encoding UTF8 } catch { }
}

function Format-Elapsed([TimeSpan]$t) { "{0}:{1:00}" -f [int][Math]::Floor($t.TotalMinutes), $t.Seconds }

# --- PNG 로만 그리기(CI · 시안) ---
if ($Shot) {
  $s = Read-Status
  if (-not $s) { throw "상태 파일을 읽지 못했습니다: $Status" }
  $el = [Windows.Markup.XamlReader]::Parse((Build-Content $s))
  $now = $el.FindName("nowRight"); if ($now) { $now.Text = if ("$($s.phase)" -eq "ask") { "선택을 기다리는 중" } else { "진행 중 0:42" } }
  foreach ($f in @($s.ask.fields)) { if ($f -and "$($f.type)" -eq "password" -and $f.value) { $el.FindName("f_$($f.id)").Password = "$($f.value)" } }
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
$script:answered = ""         # 답을 보낸 묻기(askId)

$win = New-Object Windows.Window
$win.Title = "바꿀랑"
$win.Width = 600
$win.SizeToContent = "Height"
# 화면(작업 표시줄 뺀 곳)보다 커지지 않게: 넘치면 창 안에서 스크롤
$win.MaxHeight = [Windows.SystemParameters]::WorkArea.Height
# 내용이 늘어 창이 커지면 아래로만 자라 작업 표시줄에 가릴 수 있다: 커질 때마다 화면 안으로 끌어올린다
$win.Add_SizeChanged({
  $wa = [Windows.SystemParameters]::WorkArea
  if ($win.Top + $win.ActualHeight -gt $wa.Bottom) { $win.Top = [Math]::Max($wa.Top, $wa.Bottom - $win.ActualHeight) }
})
$win.ResizeMode = "CanMinimize"
$win.WindowStartupLocation = "CenterScreen"
$win.Background = [Windows.Media.BrushConverter]::new().ConvertFromString("#d9e8f1")
try { $win.Icon = [Windows.Media.Imaging.BitmapFrame]::Create([Uri]$IconIco) } catch { }

function Open-Log { if ($Log -and (Test-Path -LiteralPath $Log)) { Start-Process notepad.exe -ArgumentList "`"$Log`"" } }

# 묻기에 답하기: 누른 버튼과 입력 칸 값을 답 파일에 적는다(비밀번호 · 토큰은 이 Windows 계정에서만 풀리게 암호화).
# 부른 스크립트가 읽는 즉시 지운다. 답을 보낸 뒤에는 다음 상태가 올 때까지 버튼을 막는다
function Send-Answer([string]$button) {
  $s = $script:cur
  if (-not $s -or "$($s.phase)" -ne "ask" -or $script:answered -eq "$($s.askId)") { return }
  $fields = [ordered]@{}; $secret = [ordered]@{}
  foreach ($f in @($s.ask.fields | Where-Object { $_ })) {
    $box = $win.Content.FindName("f_$($f.id)")
    if (-not $box) { continue }
    if ("$($f.type)" -eq "password") { if ($box.SecurePassword.Length) { $secret["$($f.id)"] = ConvertFrom-SecureString -SecureString $box.SecurePassword } }
    else { $fields["$($f.id)"] = "$($box.Text)" }
  }
  $ans = [ordered]@{ askId = "$($s.askId)"; button = $button; fields = $fields; secret = $secret }
  $file = "$Status.answer"
  $ans | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath "$file.tmp" -Encoding UTF8
  Move-Item -LiteralPath "$file.tmp" -Destination $file -Force
  $script:answered = "$($s.askId)"
  foreach ($btn in @($s.ask.buttons)) { $b = $win.Content.FindName("ans_$($btn.id)"); if ($b) { $b.IsEnabled = $false } }
  $fl = $win.Content.FindName("footLeft"); if ($fl) { $fl.Text = "처리하는 중…" }
}

function Show-State($s) {
  try { Show-StateCore $s } catch { Write-WindowError $_ }
}

# 상태가 바뀐 블록이 톡 끼워진다(Windows 의 '애니메이션 효과'를 끄면 움직이지 않음)
$script:seen = $null
function Pop-Steps($el, [string[]]$states) {
  $before = $script:seen; $script:seen = $states
  if (-not $before -or $before.Count -ne $states.Count -or -not [Windows.SystemParameters]::ClientAreaAnimation) { return }
  for ($i = 0; $i -lt $states.Count; $i++) {
    if ($states[$i] -eq $before[$i] -or $states[$i] -notin @("done", "now", "fail")) { continue }
    $a = New-Object Windows.Media.Animation.DoubleAnimation 0.94, 1, ([Windows.Duration][TimeSpan]::FromMilliseconds(260))
    $a.EasingFunction = New-Object Windows.Media.Animation.BackEase -Property @{ Amplitude = 0.6; EasingMode = "EaseOut" }
    $t = $el.FindName("step$($i + 1)").RenderTransform
    $t.BeginAnimation([Windows.Media.ScaleTransform]::ScaleXProperty, $a)
    $t.BeginAnimation([Windows.Media.ScaleTransform]::ScaleYProperty, $a)
  }
}

function Show-StateCore($s) {
  $script:cur = $s
  $win.Title = "$($s.title)"
  $el = [Windows.Markup.XamlReader]::Parse((Build-Content $s))
  $b = $el.FindName("btnLog"); if ($b) { $b.Add_Click({ Open-Log }) }
  $b = $el.FindName("btnClose"); if ($b) { $b.Add_Click({ $script:forceClose = $true; $win.Close() }) }
  $b = $el.FindName("btnOpen"); if ($b) { $b.Add_Click({ try { Start-Process "$($script:cur.openUrl)" } catch { }; $script:forceClose = $true; $win.Close() }) }
  $b = $el.FindName("btnResult"); if ($b) { $b.Add_Click({ if (Test-Path -LiteralPath "$($script:cur.resultFile)") { Start-Process notepad.exe -ArgumentList "`"$($script:cur.resultFile)`"" } }) }
  $b = $el.FindName("btnCopy"); if ($b) { $b.Add_Click({ param($sender) try { [Windows.Clipboard]::SetText("$($script:cur.url)"); $sender.Content = "복사했습니다" } catch { } }) }
  if ("$($s.phase)" -eq "ask") {
    foreach ($btn in @($s.ask.buttons)) {
      $b = $el.FindName("ans_$($btn.id)")
      if ($b) { $b.Tag = "$($btn.id)"; $b.Add_Click({ param($sender) Send-Answer "$($sender.Tag)" }) }
    }
  }
  $win.Content = $el
  Pop-Steps $el @($s.steps | ForEach-Object { "$($_.state)" })
  $nowIdx = [array]::IndexOf(@($s.steps | ForEach-Object { "$($_.state)" }), "now")
  if ("$nowIdx" -ne $script:stepKey) { $script:stepKey = "$nowIdx"; $script:stepAt = Get-Date }
  if ("$($s.phase)" -ne "running") {
    # 묻는 상자 · 결과 상자가 보이게 맨 아래로
    $sv = $el.FindName("scroll")
    if ($sv) { [void]$win.Dispatcher.BeginInvoke([Windows.Threading.DispatcherPriority]::Loaded, [Action]({ $sv.ScrollToEnd() }.GetNewClosure())) }
  }
  if ("$($s.phase)" -eq "ask") {
    $win.Activate() | Out-Null
    $first = @($s.ask.fields | Where-Object { $_ }) | Select-Object -First 1
    if ($first) { $f = $el.FindName("f_$($first.id)"); if ($f) { [void]$win.Dispatcher.BeginInvoke([Windows.Threading.DispatcherPriority]::Input, [Action]({ [void]$f.Focus() }.GetNewClosure())) } }
  }
  if ("$($s.phase)" -in @("done", "failed") -and -not $script:doneAt) {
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
  if ($now -and "$($script:cur.phase)" -eq "running") { $now.Text = "진행 중 " + (Format-Elapsed ((Get-Date) - $script:stepAt)) }
  elseif ($now -and "$($script:cur.phase)" -eq "ask") { $now.Text = "선택을 기다리는 중" }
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
  if ($Owner -and $script:cur -and "$($script:cur.phase)" -in @("running", "ask") -and -not (Get-Process -Id $Owner -ErrorAction SilentlyContinue)) {
    if (-not $script:ownerGoneAt) { $script:ownerGoneAt = Get-Date }
    elseif (((Get-Date) - $script:ownerGoneAt).TotalSeconds -ge 2) {
      $s = $script:cur
      foreach ($st in @($s.steps)) { if ("$($st.state)" -eq "now") { $st.state = "fail"; $st.right = "멈춤" } }
      $s.phase = "failed"; $s.sub = "중간에 멈췄습니다."
      $s.message = "작업이 예기치 않게 멈췄습니다."
      $s.body = if ($s.stuckNote) { "$($s.stuckNote)" } else { "'기록 열기'로 어디까지 했는지 확인하세요." }
      Show-State $s
    }
  }
  Update-Live
}

$win.Add_Closing({
  param($sender, $e)
  if (-not $script:forceClose -and $script:cur -and "$($script:cur.phase)" -eq "running") {
    $note = if ($script:cur.closeNote) { "$($script:cur.closeNote)" } else { "이 창을 닫아도 하던 일은 계속됩니다." }
    $r = [Windows.MessageBox]::Show($win, "$note`n그래도 창을 닫을까요?", "바꿀랑", "YesNo", "Question")
    if ($r -ne "Yes") { $e.Cancel = $true }
  } elseif (-not $script:forceClose -and $script:cur -and "$($script:cur.phase)" -eq "ask") {
    # 묻는 중에 닫으면 '멈추기'로 답한다
    $r = [Windows.MessageBox]::Show($win, "창을 닫으면 여기서 멈춥니다.`n닫을까요?", "바꿀랑", "YesNo", "Question")
    if ($r -ne "Yes") { $e.Cancel = $true } else { Send-Answer "__close" }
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
# 창에서 난 예상하지 못한 오류는 기록 파일 옆(<기록>.window-error.txt)에 남기고 창은 계속 띄운다
$app.Add_DispatcherUnhandledException({
  param($sender, $e)
  Write-WindowError $e.Exception
  $e.Handled = $true
})
[void]$app.Run($win)
