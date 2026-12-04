import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { config } from '../config';
import {
  clearTokens,
  exchangeCodeForTokens,
  getAuthUrl,
  listDriveBackups,
  loadTokens,
  uploadBackupToDrive,
} from '../gdrive/gdrive';
import { loadManifest } from '../backup/metadata';

const router = Router();

/** GET /agent/gdrive/status */
router.get('/status', (_req: Request, res: Response) => {
  const tokens = loadTokens();
  res.json({
    success: true,
    data: {
      configured: config.gdrive.enabled,
      connected: !!tokens,
      scope: tokens?.scope ?? null,
    },
  });
});

/** GET /agent/gdrive/auth-url */
router.get('/auth-url', (req: Request, res: Response) => {
  try {
    const redirectUri = req.query['redirectUri'] ? String(req.query['redirectUri']) : undefined;
    const url = getAuthUrl(redirectUri);
    res.json({ success: true, data: { url } });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

/** POST /agent/gdrive/callback */
router.post('/callback', async (req: Request, res: Response) => {
  const { code, redirectUri } = req.body as { code?: string; redirectUri?: string };
  if (!code) {
    res.status(400).json({ success: false, message: 'OAuth code is required' });
    return;
  }
  try {
    await exchangeCodeForTokens(code, redirectUri);
    res.json({ success: true, message: 'Google Drive connected successfully' });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

/** POST /agent/gdrive/disconnect */
router.post('/disconnect', (_req: Request, res: Response) => {
  clearTokens();
  res.json({ success: true, message: 'Google Drive disconnected' });
});

/** GET /agent/gdrive/files */
router.get('/files', async (_req: Request, res: Response) => {
  try {
    const files = await listDriveBackups();
    res.json({ success: true, data: files });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

/** POST /agent/gdrive/upload/:backupId */
router.post('/upload/:backupId', async (req: Request, res: Response) => {
  const backupId = String(req.params['backupId']);
  const encryptedPath = path.join(config.backup.dir, backupId, 'backup.zip.enc');
  const manifestPath = path.join(config.backup.dir, backupId, 'manifest.json');

  if (!fs.existsSync(encryptedPath)) {
    res.status(404).json({ success: false, message: 'Local backup file not found' });
    return;
  }

  try {
    let description = `BizInvoice encrypted backup ${backupId}`;
    if (fs.existsSync(manifestPath)) {
      const m = loadManifest(manifestPath);
      description = `schema:${m.schemaVersion} | sha256:${m.checksumSha256} | host:${m.hostname}`;
    }
    const uploaded = await uploadBackupToDrive(
      encryptedPath,
      `bizinvoice-backup-${backupId}.zip.enc`,
      description
    );
    res.json({ success: true, message: 'Uploaded to Google Drive', data: uploaded });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

export default router;

