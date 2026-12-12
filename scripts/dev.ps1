# Run the desktop app from source.
#   .\scripts\dev.ps1        build the UI once, then start Electron (which starts the service)
#   .\scripts\dev.ps1 -Hot   hot reload: Vite + Electron
param([switch]$Hot)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

if ($Hot) {
    $vite = Start-Process npm.cmd -ArgumentList 'run', 'dev' -WorkingDirectory "$root\frontend" -PassThru
    $env:CALLY_DEV_URL = 'http://127.0.0.1:5173'
    Start-Sleep -Seconds 3
} else {
    Set-Location "$root\frontend"; npm run build
    if ($LASTEXITCODE -ne 0) { throw 'UI build failed' }
}
try {
    Set-Location "$root\desktop"; npm start
} finally {
    if ($Hot -and $vite -and -not $vite.HasExited) { taskkill /PID $vite.Id /T /F | Out-Null }
    Remove-Item Env:CALLY_DEV_URL -ErrorAction SilentlyContinue
    Set-Location $root
}
