import { Router, Request, Response } from 'express';
import { registerDevice } from '../auth/devices';
import { logger } from '../logger';

const router = Router();

/**
 * POST /agent/auth/pair
 * Register a new remote device using the one-time pairing code.
 * Does NOT require prior authentication — the pairing code IS the auth.
 *
 * Body: { pairingCode: string, deviceName: string }
 * Returns: { deviceId, token, sharedKey, deviceName }
 */
router.post('/pair', (req: Request, res: Response) => {
  const { pairingCode, deviceName } = req.body as { pairingCode?: string; deviceName?: string };

  if (!pairingCode || !deviceName) {
    res.status(400).json({ success: false, message: 'pairingCode and deviceName are required' });
    return;
  }

  if (typeof deviceName !== 'string' || deviceName.trim().length === 0) {
    res.status(400).json({ success: false, message: 'deviceName must be a non-empty string' });
    return;
  }

  if (typeof pairingCode !== 'string' || pairingCode.trim().length === 0) {
    res.status(400).json({ success: false, message: 'pairingCode must be a non-empty string' });
    return;
  }

  try {
    const result = registerDevice(
      pairingCode.trim().toUpperCase(),
      deviceName.trim(),
      req.ip ?? 'unknown',
    );

    logger.info({ deviceId: result.deviceId, deviceName: result.deviceName }, 'Device paired');

    res.status(201).json({
      success: true,
      message: `Device "${result.deviceName}" paired successfully`,
      data: {
        deviceId: result.deviceId,
        deviceName: result.deviceName,
        token: result.token,       // Raw token — save this, it won't be shown again
        sharedKey: result.sharedKey, // Encryption key — save this too
      },
    });
  } catch (err: any) {
    logger.warn({ err: err.message, ip: req.ip }, 'Pairing failed');
    res.status(400).json({ success: false, message: err.message });
  }
});

export default router;

