import { Router, Request, Response } from 'express';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { getDevices, generatePairing, getActivePairingCode, revokeDevice } from '../auth/devices';
import { listBackups } from '../backup/metadata';
import { config } from '../config';

const router = Router();

/** GET /agent/status — no auth required (used for discovery ping) */
router.get('/', (_req: Request, res: Response) => {
  const uptime = process.uptime();
  const backups = listBackups();
  const lastBackup = backups.find((b) => b.status === 'completed') ?? null;

  res.json({
    success: true,
    data: {
      online: true,
      agentVersion: config.version,
      hostname: os.hostname(),
      platform: os.platform(),
      uptime: Math.floor(uptime),
      uptimeHuman: formatUptime(uptime),
      registeredDevices: getDevices().length,
      lastBackup: lastBackup
        ? { backupId: lastBackup.backupId, createdAt: lastBackup.createdAt, status: lastBackup.status }
        : null,
      timestamp: new Date().toISOString(),
    },
  });
});

/** GET /agent/status/devices — list registered devices (no auth — only Tailscale IPs) */
router.get('/devices', (_req: Request, res: Response) => {
  const devices = getDevices().map((d) => ({
    deviceId: d.deviceId,
    deviceName: d.deviceName,
    registeredAt: d.registeredAt,
    lastSeenAt: d.lastSeenAt,
    ipAddress: d.ipAddress,
  }));
  res.json({ success: true, data: devices });
});

/** POST /agent/status/pairing/generate — generate a pairing code for this device */
router.post('/pairing/generate', (_req: Request, res: Response) => {
  const result = generatePairing();
  res.json({ success: true, data: result });
});

/** GET /agent/status/pairing — check if a pairing code is active */
router.get('/pairing', (_req: Request, res: Response) => {
  const active = getActivePairingCode();
  if (!active) {
    res.json({ success: true, data: { active: false } });
    return;
  }
  res.json({
    success: true,
    data: {
      active: true,
      code: active.code,
      expiresAt: active.expiresAt,
      secondsRemaining: Math.max(0, Math.floor((active.expiresAt - Date.now()) / 1000)),
    },
  });
});

/** DELETE /agent/status/devices/:deviceId — revoke a device */
router.delete('/devices/:deviceId', (req: Request, res: Response) => {
  const removed = revokeDevice(req.params['deviceId'] as string);
  if (!removed) {
    res.status(404).json({ success: false, message: 'Device not found' });
    return;
  }
  res.json({ success: true, message: 'Device revoked' });
});

/** GET /agent/status/logs — return recent agent log lines */
router.get('/logs', (req: Request, res: Response) => {
  const limit = Math.min(500, Math.max(10, parseInt(String(req.query['limit'] ?? '100'), 10) || 100));
  const today = new Date().toISOString().slice(0, 10);
  const logFile = path.join(config.log.dir, `agent-${today}.log`);

  if (!fs.existsSync(logFile)) {
    res.json({ success: true, data: [] });
    return;
  }

  try {
    const content = fs.readFileSync(logFile, 'utf8');
    const lines = content
      .trim()
      .split('\n')
      .filter(Boolean)
      .slice(-limit)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return { msg: line, time: Date.now(), level: 30 };
        }
      });
    res.json({ success: true, data: lines.reverse() });
  } catch (err: any) {
    res.status(500).json({ success: false, message: `Failed to read logs: ${err.message}` });
  }
});

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export default router;

