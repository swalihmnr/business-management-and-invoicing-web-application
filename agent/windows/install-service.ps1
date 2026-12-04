# BizInvoice Remote Backup Agent — Windows Background Task Installer
# Registers a scheduled task that starts at user logon, restarts on failure,
# and runs independently of any browser or terminal window.
# Preserves all business data and backups on uninstall.

$ErrorActionPreference = "Stop"

$TaskName = "BizInvoiceRemoteBackupAgent"
$AgentDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$NodeExe = (Get-Command node -ErrorAction Stop).Source
$AgentEntry = Join-Path $AgentDir "dist\agent.js"

if (-not (Test-Path $AgentEntry)) {
    Write-Host "Building agent first..."
    Push-Location $AgentDir
    npm run build
    Pop-Location
}

$Action = New-ScheduledTaskAction -Execute $NodeExe -Argument "`"$AgentEntry`"" -WorkingDirectory $AgentDir
$Trigger = New-ScheduledTaskTrigger -AtLogOn
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 999 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit (New-TimeSpan -Days 3650)

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Settings $Settings `
    -Description "BizInvoice Remote Backup Agent (independent background service)" `
    -Force | Out-Null

Start-ScheduledTask -TaskName $TaskName
Write-Host "Installed and started '$TaskName' ($AgentEntry)."

