param([int]$Seconds = 8)

# Windows 自带的离线语音识别（System.Speech）。没有麦克风/识别器时输出 JSON 错误。
# 输出必须保持 UTF-8，Rust 按 UTF-8 解析；不要让 PowerShell 用 OEM 代码页。

[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$ErrorActionPreference = 'Stop'
$engine = $null

function Write-Result($ok, $text, $errorMessage, $confidence) {
  $payload = [ordered]@{
    ok = [bool]$ok
    text = if ($null -eq $text) { '' } else { [string]$text }
    error = if ($null -eq $errorMessage) { '' } else { [string]$errorMessage }
    confidence = if ($null -eq $confidence) { 0 } else { [double]$confidence }
  }
  $payload | ConvertTo-Json -Compress
}

try {
  Add-Type -AssemblyName System.Speech
  $culture = [System.Globalization.CultureInfo]::GetCultureInfo('zh-CN')
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($culture)
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $engine.SetInputToDefaultAudioDevice()
  $result = $engine.Recognize([TimeSpan]::FromSeconds([Math]::Max(2, [Math]::Min(30, $Seconds))))
  if ($null -eq $result) {
    Write-Result $false '' '没有识别到语音（周围太吵或麦克风没声音）' 0
  } else {
    Write-Result $true $result.Text '' $result.Confidence
  }
} catch {
  Write-Result $false '' $_.Exception.Message 0
} finally {
  if ($null -ne $engine) {
    $engine.Dispose()
  }
}
