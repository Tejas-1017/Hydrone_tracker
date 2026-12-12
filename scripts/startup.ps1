# Windows startup for a source checkout (the installed app has the same switches in Settings).
#   .\scripts\startup.ps1            start CALLY hidden in the tray at sign-in
#   .\scripts\startup.ps1 -Remove    undo
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

if ($Remove) {
    Remove-ItemProperty -Path $key -Name CALLY, Buddy -ErrorAction SilentlyContinue
    Write-Host 'CALLY will no longer start at sign-in.'
    return
}
$electron = "$root\desktop\node_modules\electron\dist\electron.exe"
if (-not (Test-Path $electron)) { throw 'Run .\scripts\setup.ps1 first.' }
Set-ItemProperty -Path $key -Name Buddy -Value "`"$electron`" `"$root\desktop`" --hidden"
Write-Host 'CALLY will start in the tray when you sign in.'
