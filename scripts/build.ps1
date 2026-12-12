# Production build: UI -> backend executable -> Windows installer in .\release
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { Set-Location $root; throw "$what failed" } }

Set-Location "$root\frontend"; npm run build; Assert-Ok 'UI build'
Set-Location "$root\backend"; .\.venv\Scripts\python.exe -m PyInstaller --noconfirm --log-level WARN cally.spec; Assert-Ok 'Backend packaging'
Set-Location "$root\desktop"; npm run dist; Assert-Ok 'Installer'
Set-Location $root
Get-ChildItem "$root\release\*.exe" | Select-Object Name, @{n = 'MB'; e = { [int]($_.Length / 1MB) } }
