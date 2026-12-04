import { Request, Response, NextFunction } from 'express';
import { findDeviceByToken, updateDeviceLastSeen } from './devices';
import { logger } from '../logger';
import { config } from '../config';

// Extend Express Request to include authenticated device
declare global {
  namespace Express {
    interface Request {
      device?: {
        deviceId: string;
        deviceName: string;
        sharedKey: string;
      };
    }
  }
}

// In-memory set of used nonces for replay protection (cleared every hour)
const usedNonces = new Set<string>();
setInterval(() => usedNonces.clear(), 60 * 60 * 1000);

/**
 * Middleware: Authenticate requests using the device token.
 *
 * Expected header:
 *   Authorization: Bearer <device-token>
 *   X-Request-Timestamp: <unix-ms>
 *   X-Request-Nonce: <random-string>
 */
export function authenticateDevice(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers['authorization'];
  const timestampHeader = req.headers['x-request-timestamp'];
  const nonceHeader = req.headers['x-request-nonce'];

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ success: false, message: 'Missing device token' });
    return;
  }

  if (!timestampHeader || !nonceHeader) {
    res.status(401).json({ success: false, message: 'Missing X-Request-Timestamp or X-Request-Nonce header' });
    return;
  }

  // Replay protection: check timestamp freshness
  const requestTime = parseInt(String(timestampHeader), 10);
  const now = Date.now();
  const tolerance = config.security.requestTimestampTolerance * 1000;

  if (isNaN(requestTime) || Math.abs(now - requestTime) > tolerance) {
    res.status(401).json({ success: false, message: 'Request timestamp expired or too far in the future' });
    return;
  }

  // Replay protection: check nonce uniqueness
  const nonce = String(nonceHeader);
  if (usedNonces.has(nonce)) {
    res.status(401).json({ success: false, message: 'Duplicate request (replay detected)' });
    return;
  }
  usedNonces.add(nonce);

  // Find device by token
  const rawToken = authHeader.slice('Bearer '.length).trim();
  const device = findDeviceByToken(rawToken);

  if (!device) {
    logger.warn({ ip: req.ip }, 'Auth failed: unknown device token');
    res.status(401).json({ success: false, message: 'Invalid device token. Re-pair the device.' });
    return;
  }

  // Update last-seen
  updateDeviceLastSeen(device.deviceId, req.ip ?? 'unknown');

  req.device = {
    deviceId: device.deviceId,
    deviceName: device.deviceName,
    sharedKey: device.sharedKey,
  };

  next();
}

/**
 * Middleware: allow only requests from Tailscale IPs (100.x.x.x)
 * when LISTEN_ON_TAILSCALE_ONLY is false but you still want to filter.
 */
export function requireTailscaleIp(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip ?? '';
  const isTailscale = ip.startsWith('100.') || ip.startsWith('::ffff:100.');
  const isLocal = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';

  if (!isTailscale && !isLocal) {
    logger.warn({ ip }, 'Rejected request from non-Tailscale, non-local IP');
    res.status(403).json({ success: false, message: 'Access restricted to Tailscale network' });
    return;
  }
  next();
}

