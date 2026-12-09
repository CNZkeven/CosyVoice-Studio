# Build the external model archive (Fun-CosyVoice3-0.5B, ~8 GB) that the
# settings page installs into %LOCALAPPDATA%\CosyVoiceStudio\models.
#
# Usage (from the studio folder):
#   powershell -ExecutionPolicy Bypass -File .\build-models.ps1
#   powershell -ExecutionPolicy Bypass -File .\build-models.ps1 -Version 0.3.13
#   powershell -ExecutionPolicy Bypass -File .\build-models.ps1 `
#       -ModelDir E:\CosyVoice3\CosyVoice\pretrained_models\Fun-CosyVoice3-0.5B -Force
#
# Output must keep the CosyVoice_Models_* name shape (the settings page matches it).

param(
  [string]$Version = '0.3.13',
  [string]$ModelDir = '',
  [string]$OutDir = '',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $OutDir) { $OutDir = Join-Path $root 'release' }
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }

$seven = Join-Path $root 'node_modules\7zip-bin\win\x64\7za.exe'
if (-not (Test-Path $seven)) {
  throw "7za.exe not found at $seven - run npm install first."
}

if (-not $ModelDir) {
  $candidates = @(
    (Join-Path $root '..\CosyVoice\pretrained_models\Fun-CosyVoice3-0.5B'),
    (Join-Path $env:LOCALAPPDATA 'CosyVoiceStudio\models\Fun-CosyVoice3-0.5B')
  )
  foreach ($c in $candidates) {
    if (Test-Path (Join-Path $c 'cosyvoice3.yaml')) { $ModelDir = $c; break }
  }
}
if (-not $ModelDir -or -not (Test-Path (Join-Path $ModelDir 'cosyvoice3.yaml'))) {
  throw 'Fun-CosyVoice3-0.5B not found - pass -ModelDir <folder containing cosyvoice3.yaml>.'
}

$ModelDir = (Resolve-Path $ModelDir).Path
$ModelName = Split-Path $ModelDir -Leaf
$parent = Split-Path $ModelDir -Parent
$dest = Join-Path $OutDir "CosyVoice_Models_${Version}_Beta.7z"

if ((Test-Path $dest) -and -not $Force) {
  Write-Host "skip (exists): $dest  - use -Force to rebuild"
  exit 0
}
if (Test-Path $dest) { Remove-Item $dest -Force }

Write-Host "packing $ModelDir -> $dest (this takes a while, ~8 GB)"
Push-Location $parent
try {
  & $seven a -t7z -mx=9 -mfb=273 -ms=on -y $dest $ModelName
  if ($LASTEXITCODE -ne 0) { throw "7za failed with exit code $LASTEXITCODE" }
} finally {
  Pop-Location
}

$sizeGb = [math]::Round((Get-Item $dest).Length / 1GB, 2)
Write-Host ("done: {0} ({1} GB)" -f $dest, $sizeGb)
