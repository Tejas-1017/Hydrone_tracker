# All automated tests. Voice tests need the speech models; model tests need Ollama running.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location "$root\backend"; .\.venv\Scripts\python.exe -m pytest tests -q -rs
if ($LASTEXITCODE -ne 0) { Set-Location $root; throw 'Backend tests failed' }
Set-Location "$root\frontend"; npm test
$code = $LASTEXITCODE
Set-Location $root
if ($code -ne 0) { throw 'Frontend tests failed' }
