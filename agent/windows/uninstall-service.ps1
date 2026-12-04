# BizInvoice Remote Backup Agent — Windows Uninstaller
# Stops and removes the background task while preserving all backups & data.

$ErrorActionPreference = "SilentlyContinue"
$TaskName = "BizInvoiceRemoteBackupAgent"

Stop-ScheduledTask -TaskName $TaskName
Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Host "Stopped and removed '$TaskName'. Backups and configuration were preserved."

