# One-time installation: Python environment, JS packages, database, speech models, LLM.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" } }

foreach ($tool in 'py', 'node', 'npm') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is required but was not found on PATH." }
}

Set-Location "$root\backend"
if (-not (Test-Path .venv)) { py -3.11 -m venv .venv; Assert-Ok 'Creating the virtual environment (needs Python 3.11)' }
.\.venv\Scripts\python.exe -m pip install --upgrade pip --quiet; Assert-Ok 'pip upgrade'
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt; Assert-Ok 'Python dependencies'

Set-Location "$root\frontend"; npm install; Assert-Ok 'Frontend dependencies'
npm run build; Assert-Ok 'Frontend build'
Set-Location "$root\desktop"; npm install; Assert-Ok 'Desktop dependencies'

Set-Location "$root\backend"
.\.venv\Scripts\python.exe -m cally --setup; Assert-Ok 'Database and speech models'

if (Get-Command ollama -ErrorAction SilentlyContinue) {
    ollama pull llama3.2:3b; Assert-Ok 'Downloading the language model'
} else {
    Write-Warning 'Ollama is not installed. Get it from https://ollama.com/download, then run: ollama pull llama3.2:3b'
}
Set-Location $root
Write-Host "`nSetup complete. Start CALLY with:  .\scripts\dev.ps1"
