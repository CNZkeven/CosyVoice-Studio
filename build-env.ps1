# Build the external inference-env archives (GPU / CPU) that the installer
# expects. These are NOT bundled into the app: the NSIS payload has to stay
# well under ~2 GB, so envs and models are shipped as separate .7z files.
#
# Usage (from the studio folder):
#   powershell -ExecutionPolicy Bypass -File .\build-env.ps1
#   powershell -ExecutionPolicy Bypass -File .\build-env.ps1 -Kind cpu -Version 0.3.13
#   powershell -ExecutionPolicy Bypass -File .\build-env.ps1 -Force
#
# Output names must keep the CosyVoice_Env_GPU_* / CosyVoice_Env_CPU_* shape:
# the settings page tells users to pick a file with that name.

param(
  [ValidateSet('gpu', 'cpu', 'all')]
  [string]$Kind = 'all',
  [string]$Version = '0.3.13',
  [string]$OutDir = '',
  # Overridable so the packing path can be smoke-tested without the real 2-8 GB
  # stages (scripts must stay runnable, not just written).
  [string]$GpuStage = '',
  [string]$CpuStage = '',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $OutDir) { $OutDir = Join-Path $root 'release' }
if (-not $GpuStage) { $GpuStage = Join-Path $root 'backend-stage' }
if (-not $CpuStage) { $CpuStage = Join-Path $root 'backend-stage-cpu' }
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }

$seven = Join-Path $root 'node_modules\7zip-bin\win\x64\7za.exe'
if (-not (Test-Path $seven)) {
  throw "7za.exe not found at $seven - run npm install first."
}

function Pack-Env {
  param([string]$Stage, [string]$Name, [string[]]$Items)

  if (-not (Test-Path $Stage)) { throw "stage folder missing: $Stage" }
  foreach ($i in $Items) {
    if (-not (Test-Path (Join-Path $Stage $i))) { throw "stage '$Stage' is missing '$i'" }
  }

  $dest = Join-Path $OutDir $Name
  if ((Test-Path $dest) -and -not $Force) {
    Write-Host "skip (exists): $dest  - use -Force to rebuild"
    return
  }
  if (Test-Path $dest) { Remove-Item $dest -Force }

  Write-Host "packing $Stage -> $dest"
  Push-Location $Stage
  try {
    # Trim first: a CUDA torch wheel carries ~2.7 GB of *.lib import libraries
    # and 9400 C++ headers that Python never opens. Without this the GPU env
    # archive is 8 GB unpacked / 2.2 GB packed instead of 5.2 / ~1.6.
    & node (Join-Path $root 'scripts\trim-stage.cjs') $Stage
    if ($LASTEXITCODE -ne 0) { throw "trim-stage failed with exit code $LASTEXITCODE" }

    # -mx=5, not -mx=9: this machine usually has a TTS backend resident (10 GB)
    # plus whatever the user is running. -mx=9 -mfb=273 needs >8 GB for a 5 GB
    # solid archive and 7za dies with "Can't allocate required memory!" (exit 8).
    # The ratio difference on DLLs is ~3%, the memory difference is 4x.
    & $seven a -t7z -mx=5 -ms=on -y $dest @Items
    if ($LASTEXITCODE -ne 0) { throw "7za failed with exit code $LASTEXITCODE" }
  } finally {
    Pop-Location
  }
  $sizeGb = [math]::Round((Get-Item $dest).Length / 1GB, 2)
  Write-Host ("done: {0} ({1} GB)" -f $dest, $sizeGb)
}

if ($Kind -eq 'gpu' -or $Kind -eq 'all') {
  # GPU stage: embedded python (67 MB) + site-packages with CUDA torch (7.6 GB)
  Pack-Env -Stage $GpuStage `
           -Name "CosyVoice_Env_GPU_${Version}_Beta.7z" `
           -Items @('python', 'site-packages')
}

if ($Kind -eq 'cpu' -or $Kind -eq 'all') {
  # CPU stage: full python (site-packages inside python\Lib) + flat site-packages
  Pack-Env -Stage $CpuStage `
           -Name "CosyVoice_Env_CPU_${Version}_Beta.7z" `
           -Items @('python', 'site-packages')
}

Write-Host ''
Write-Host 'Note: bump EXPECTED_ENV_VERSION in electron/main.ts whenever the env'
Write-Host 'layout or dependencies change, otherwise users never see the reinstall hint.'
