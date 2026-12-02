$ErrorActionPreference = "Stop"
Write-Host "=== Building TorrentCreator (PyInstaller onedir + Inno Setup) ===" -ForegroundColor Cyan

$RootDir = $PSScriptRoot
$VenvPython = Join-Path $RootDir ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) { $VenvPython = "python" }

$PyProject = Get-Content (Join-Path $RootDir "pyproject.toml") -Raw
$Version = "1.0.7"
if ($PyProject -match 'version\s*=\s*"([^"]+)"') { $Version = $Matches[1] }

if (Test-Path (Join-Path $RootDir "build")) { Remove-Item (Join-Path $RootDir "build") -Recurse -Force }
if (Test-Path (Join-Path $RootDir "dist\TorrentCreator")) { Remove-Item (Join-Path $RootDir "dist\TorrentCreator") -Recurse -Force }
if (Test-Path (Join-Path $RootDir "dist\TorrentCreator.exe")) { Remove-Item (Join-Path $RootDir "dist\TorrentCreator.exe") -Force }

$ErrorActionPreference = "Continue"
& $VenvPython -m pip install --no-deps --no-build-isolation -e $RootDir *> $null
$ErrorActionPreference = "Stop"
if ($LASTEXITCODE -ne 0) { throw "Failed to refresh package metadata" }
Write-Host "1. Running PyInstaller (onedir)..." -ForegroundColor Yellow
& $VenvPython -m PyInstaller --clean --noconfirm "TorrentCreator.spec"

$Iscc = @("ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe") | Where-Object {
    if ($_ -eq "ISCC.exe") { [bool](Get-Command "ISCC.exe" -ErrorAction SilentlyContinue) } else { Test-Path $_ }
} | Select-Object -First 1

if ($Iscc) {
    Write-Host "2. Compiling Inno Setup installer..." -ForegroundColor Yellow
    & $Iscc "/DAppVersion=$Version" (Join-Path $RootDir "installer.iss")
    $SetupExe = Join-Path $RootDir "dist\TorrentCreator_Setup_$Version.exe"
    $SizeMB = [math]::Round((Get-Item $SetupExe).Length / 1MB, 2)
    Write-Host "SUCCESS! Installer created: $SetupExe ($SizeMB MB)" -ForegroundColor Green
} else {
    Write-Host "PyInstaller bundle ready in dist\TorrentCreator. Install Inno Setup 6 or open installer.iss manually." -ForegroundColor Yellow
}
