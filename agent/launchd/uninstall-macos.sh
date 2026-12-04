#!/usr/bin/env bash
# BizInvoice Remote Backup Agent — macOS LaunchAgent Uninstaller
# Stops and removes the LaunchAgent while preserving all backups & data.

set -euo pipefail

PLIST_PATH="$HOME/Library/LaunchAgents/com.bizinvoice.agent.plist"

if [ -f "$PLIST_PATH" ]; then
  launchctl unload "$PLIST_PATH" 2>/dev/null || true
  rm -f "$PLIST_PATH"
  echo "Stopped and removed LaunchAgent. Backups and configuration were preserved."
else
  echo "LaunchAgent not found at $PLIST_PATH"
fi

