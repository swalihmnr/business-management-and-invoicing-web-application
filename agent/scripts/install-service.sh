#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENT_DIR="$(dirname "$SCRIPT_DIR")"

echo "=== BizInvoice Remote Backup Agent — Systemd Installer ==="

if [[ $EUID -ne 0 ]]; then
  echo "Please run as root (e.g. sudo $0)"
  exit 1
fi

echo "1. Building agent TypeScript..."
cd "$AGENT_DIR"
npm run build

if [[ ! -f "$AGENT_DIR/.env" ]]; then
  echo "2. Creating .env from .env.example with a fresh AGENT_MASTER_SECRET..."
  SECRET=$(node -e "console.log(require('crypto').randomBytes(64).toString('hex'))")
  sed "s/CHANGE_ME_GENERATE_A_RANDOM_SECRET/$SECRET/" "$AGENT_DIR/.env.example" > "$AGENT_DIR/.env"
  chown swalimnr:swalimnr "$AGENT_DIR/.env"
  chmod 600 "$AGENT_DIR/.env"
else
  echo "2. Keeping existing .env"
fi

echo "3. Installing systemd service units..."
cp "$AGENT_DIR/systemd/bizinvoice-db.service" /etc/systemd/system/bizinvoice-db.service
cp "$AGENT_DIR/systemd/bizinvoice-agent.service" /etc/systemd/system/bizinvoice-agent.service

echo "4. Reloading systemd and enabling services..."
systemctl daemon-reload
systemctl enable bizinvoice-db.service
systemctl enable bizinvoice-agent.service

echo "5. Starting services..."
systemctl start bizinvoice-db.service
systemctl start bizinvoice-agent.service

echo ""
echo "✅ Installed and started!"
echo "Check status with:"
echo "  systemctl status bizinvoice-db.service"
echo "  systemctl status bizinvoice-agent.service"
echo "  journalctl -u bizinvoice-agent.service -f"

