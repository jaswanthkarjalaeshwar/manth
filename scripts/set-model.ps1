# Sets Manth's model provider in .env.local. The key is read hidden and never printed.
# Usage (PowerShell): powershell -ExecutionPolicy Bypass -File scripts\set-model.ps1
$envFile = Join-Path $PSScriptRoot "..\.env.local"
Write-Host "Which provider?  1 = DeepSeek   2 = OpenAI   3 = Anthropic (Claude)"
$choice = Read-Host "Enter 1, 2 or 3"
switch ($choice) {
  "1" { $provider = "openai"; $base = "https://api.deepseek.com/v1"; $defModel = "deepseek-chat" }
  "2" { $provider = "openai"; $base = "https://api.openai.com/v1"; $defModel = "gpt-4.1-mini" }
  "3" { $provider = "anthropic"; $base = "https://api.anthropic.com/v1"; $defModel = "claude-opus-5-5" }
  default { Write-Host "Cancelled."; exit 1 }
}
$model = Read-Host "Model name (press Enter for $defModel)"
if ([string]::IsNullOrWhiteSpace($model)) { $model = $defModel }
$sec = Read-Host "Paste API key (hidden)" -AsSecureString
$key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
if ([string]::IsNullOrWhiteSpace($key)) { Write-Host "No key entered. Cancelled."; exit 1 }

$keep = @()
if (Test-Path $envFile) {
  $keep = Get-Content $envFile | Where-Object { $_ -notmatch '^(MODEL_PROVIDER|MODEL_BASE_URL|MODEL_NAME|MODEL_API_KEY|MANTH_STRATEGY)=' }
}
$lines = $keep + @("MANTH_STRATEGY=semantic", "MODEL_PROVIDER=$provider", "MODEL_BASE_URL=$base", "MODEL_NAME=$model", "MODEL_API_KEY=$key")
Set-Content -Path $envFile -Value $lines -Encoding ascii
Remove-Variable key, sec
Write-Host "Saved: provider $provider, model $model. Key stored in .env.local (git-ignored)."
