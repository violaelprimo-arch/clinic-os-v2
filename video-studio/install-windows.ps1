# Motion Studio installer for Windows 10/11 (PowerShell 5+). Safe to re-run: it skips what is already installed
# and never upgrades packages that are present (so existing projects keep working).
#   Run from the video-studio folder:  powershell -ExecutionPolicy Bypass -File .\install-windows.ps1
#   Options: -SkipBlender  -SkipManim  -SkipWhisperModel  -SkillsOnly
param([switch]$SkipBlender, [switch]$SkipManim, [switch]$SkipWhisperModel, [switch]$SkillsOnly)
$ErrorActionPreference = 'Stop'
$Studio = $PSScriptRoot
$Report = @()
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Step($name, [scriptblock]$body) {
  Write-Host "`n== $name" -ForegroundColor Cyan
  try { & $body; $script:Report += "PASS  $name" } catch { Write-Warning $_; $script:Report += "FAIL  $name : $_" }
}
function WingetInstall($id, $cmd) {
  if ($cmd -and (Have $cmd)) { Write-Host "$cmd already installed - kept as is"; return }
  winget install --id $id -e --accept-source-agreements --accept-package-agreements --silent
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

Step 'Machine check' {
  $cs = Get-CimInstance Win32_ComputerSystem; $os = Get-CimInstance Win32_OperatingSystem
  $gpu = (Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name) -join ', '
  $disk = Get-PSDrive -Name ($Studio.Substring(0, 1))
  $ramGB = [math]::Round($cs.TotalPhysicalMemory / 1GB)
  Write-Host ("CPU threads: {0}  RAM: {1} GB  GPU: {2}  Free disk: {3} GB  OS: {4}" -f $env:NUMBER_OF_PROCESSORS, $ramGB, $gpu, [math]::Round($disk.Free / 1GB), $os.Caption)
  $script:RamGB = $ramGB; $script:FreeGB = [math]::Round($disk.Free / 1GB)
  if ($script:FreeGB -lt 15) { Write-Warning 'Less than 15 GB free: Blender/Manim will be skipped.'; $script:SkipBlender = $true; $script:SkipManim = $true }
}

# ---- Skills (user level, available to every project) ----
Step 'Agent skills -> ~/.claude/skills' {
  $dst = Join-Path $HOME '.claude\skills'; New-Item -ItemType Directory -Force $dst | Out-Null
  Get-ChildItem (Join-Path $Studio 'skills') -Directory | ForEach-Object { Copy-Item $_.FullName (Join-Path $dst $_.Name) -Recurse -Force }
  if (-not (Have git)) { WingetInstall 'Git.Git' 'git' }
  $tmp = Join-Path $env:TEMP 'motion-studio-skills'; if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  New-Item -ItemType Directory $tmp | Out-Null
  # Pinned to the commits that were reviewed (see skills-lock.json)
  $lock = Get-Content (Join-Path $Studio 'skills-lock.json') -Raw | ConvertFrom-Json
  foreach ($r in $lock.external) {
    $dir = Join-Path $tmp ($r.repo -replace '/', '_')
    git clone -q "https://github.com/$($r.repo).git" $dir; git -C $dir checkout -q $r.commit
    foreach ($s in $r.skills) {
      $target = Join-Path $dst $s.as
      if (Test-Path $target) { Write-Host "skill $($s.as) exists - kept"; continue }
      robocopy (Join-Path $dir $s.path) $target /E /NFL /NDL /NJH /NJS /XD .git demos gallery videos .github | Out-Null
    }
  }
}
if ($SkillsOnly) { $Report; exit }

# ---- Core tools ----
Step 'Node.js LTS' { WingetInstall 'OpenJS.NodeJS.LTS' 'node'; node --version }
Step 'Python 3.12' { if (-not (Have py) -and -not (Have python)) { WingetInstall 'Python.Python.3.12' 'python' }; py -3.12 --version }
Step 'FFmpeg + FFprobe' { WingetInstall 'Gyan.FFmpeg' 'ffmpeg'; ffmpeg -version | Select-Object -First 1; ffprobe -version | Select-Object -First 1 }
if (-not $SkipBlender) { Step 'Blender' { WingetInstall 'BlenderFoundation.Blender' 'blender'; blender --version | Select-Object -First 1 } }

# ---- Node packages (exact versions from package-lock.json) ----
Step 'npm ci (Remotion, HyperFrames, Three.js, R3F, Drei, GSAP, Motion, Lottie, Sharp, Playwright)' {
  Push-Location $Studio; try { npm ci --no-audit --no-fund; npx playwright install chromium } finally { Pop-Location }
}

# ---- Python env (isolated) ----
Step 'Python venv + media libraries' {
  Push-Location $Studio
  try {
    if (-not (Test-Path .venv)) { py -3.12 -m venv .venv }
    .\.venv\Scripts\python -m pip install -q --upgrade pip
    .\.venv\Scripts\pip install -q -r requirements.txt
    if (-not $SkipManim) { .\.venv\Scripts\pip install -q manim }
  } finally { Pop-Location }
}
if (-not $SkipWhisperModel) {
  Step 'Faster-Whisper small model (download once, ~460 MB)' {
    & (Join-Path $Studio '.venv\Scripts\python') -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8'); print('ok')"
  }
}

# ---- Fonts (OFL) for desktop apps / Blender ----
Step 'Install Arabic fonts for current user' {
  $fontDir = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Fonts'; New-Item -ItemType Directory -Force $fontDir | Out-Null
  Get-ChildItem (Join-Path $Studio 'public\fonts\*.ttf') | ForEach-Object {
    Copy-Item $_.FullName $fontDir -Force
    New-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Fonts' -Name "$($_.BaseName) (TrueType)" -Value (Join-Path $fontDir $_.Name) -PropertyType String -Force | Out-Null
  }
}

Step 'Privacy: HyperFrames telemetry off' {
  [Environment]::SetEnvironmentVariable('HYPERFRAMES_NO_TELEMETRY', '1', 'User'); [Environment]::SetEnvironmentVariable('DO_NOT_TRACK', '1', 'User')
}

Step 'Self-test (Python stack)' { Push-Location $Studio; try { .\.venv\Scripts\python tests\smoke.py } finally { Pop-Location } }

Write-Host "`n===== REPORT =====" -ForegroundColor Green; $Report | ForEach-Object { Write-Host $_ }
Write-Host "`nNext: cd `"$Studio`"; npm run studio   (preview at http://localhost:3000)"
