#!/usr/bin/env bash
set -euo pipefail

echo "=== BizInvoice Remote Backup Agent — Systemd Uninstaller ==="

if [[ $EUID -ne 0 ]]; then
  echo "Please run as root (e.g. sudo $0)"
  exit 1
fi

systemctl stop bizinvoice-agent.service 2>/dev/null || true
systemctl disable bizinvoice-agent.service 2>/dev/null || true
rm -f /etc/systemd/system/bizinvoice-agent.service

echo "Note: bizinvoice-db.service was left intact so your local database keeps running."
echo "To remove it as well, run:"
echo "  sudo systemctl stop bizinvoice-db.service && sudo systemctl disable bizinvoice-db.service && sudo rm -f /etc/systemd/system/bizinvoice-db.service"

systemctl daemon-reload
echo "✅ bizinvoice-agent.service removed."

