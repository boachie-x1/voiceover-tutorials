# Windows text-to-speech for voiceover-tutorials (System.Speech, built into Windows).
# -List prints the installed voices. -Jobs reads a JSON file: [{ "text": "...", "out": "C:\\...\\a.wav" }, ...]
param([string]$Jobs, [string]$Voice = '', [int]$Rate = -1, [switch]$List)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
if ($List) {
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name + "`t" + $_.VoiceInfo.Culture }
  $s.Dispose()
  exit 0
}
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
foreach ($job in (Get-Content -Raw -Encoding UTF8 $Jobs | ConvertFrom-Json)) {
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  if ($Voice) { $s.SelectVoice($Voice) }
  $s.Rate = $Rate
  $s.SetOutputToWaveFile($job.out, $format)
  $s.Speak([string]$job.text)
  $s.Dispose()
}
