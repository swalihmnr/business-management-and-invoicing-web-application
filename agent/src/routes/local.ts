import { Router, Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { runPgDump, runPgRestore } from '../backup/pgDump';
import { createArchive } from '../backup/archive';
import { decryptFile, encryptFile, fileChecksum } from '../backup/crypto';
import { buildManifest, listBackups, loadManifest, pruneBackups, saveManifest, SCHEMA_VERSION, type BackupManifest } from '../backup/metadata';
import { config } from '../config';
import { logger } from '../logger';

const execFileAsync = promisify(execFile);
const router = Router();

/** Only allow loopback requests from the local machine's UI */
function requireLoopback(req: Request, res: Response, next: NextFunction): void {
  const ip = req.ip ?? '';
  const isLocal = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  if (!isLocal) {
    res.status(403).json({ success: false, message: 'Local management endpoints are restricted to localhost' });
    return;
  }
  next();
}

router.use(requireLoopback);

/** GET /agent/local/history */
router.get('/history', (_req: Request, res: Response) => {
  res.json({ success: true, data: listBackups() });
});

/** POST /agent/local/backup — create a local snapshot on this machine */
router.post('/backup', async (req: Request, res: Response) => {
  const { encryptionKey } = (req.body || {}) as { encryptionKey?: string };
  const secret = encryptionKey?.trim() || config.security.masterSecret;
  const backupId = `bkp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const backupDir = path.join(config.backup.dir, backupId);
  fs.mkdirSync(backupDir, { recursive: true });

  const dumpPath = path.join(backupDir, 'database.dump');
  const metadataPath = path.join(backupDir, 'manifest.json');
  const archivePath = path.join(backupDir, 'backup.zip');
  const encryptedPath = path.join(backupDir, 'backup.zip.enc');

  try {
    const dump = await runPgDump(dumpPath);
    const partialManifest = await buildManifest(backupId, dump.sizeBytes, 0, 'local-ui');
    saveManifest({ ...partialManifest, encryptedSizeBytes: 0, checksumSha256: '' }, metadataPath);

    const archiveResult = await createArchive(dumpPath, metadataPath, archivePath);
    const archiveChecksum = fileChecksum(archivePath);

    await encryptFile(archivePath, encryptedPath, secret);
    const encryptedSize = fs.statSync(encryptedPath).size;
    const encryptedChecksum = fileChecksum(encryptedPath);

    const manifest: BackupManifest = {
      ...partialManifest,
      archiveSizeBytes: archiveResult.sizeBytes,
      archiveChecksumSha256: archiveChecksum,
      encryptedSizeBytes: encryptedSize,
      checksumSha256: encryptedChecksum,
      status: 'completed',
    };
    saveManifest(manifest, metadataPath);

    fs.unlinkSync(dumpPath);
    fs.unlinkSync(archivePath);
    pruneBackups();

    res.status(201).json({ success: true, message: 'Local backup completed', data: manifest });
  } catch (err: any) {
    logger.error({ backupId, err: err.message }, 'Local backup failed');
    res.status(500).json({ success: false, message: err.message });
  }
});

/** GET /agent/local/download/:backupId */
router.get('/download/:backupId', (req: Request, res: Response) => {
  const backupId = String(req.params['backupId']);
  const encryptedPath = path.join(config.backup.dir, backupId, 'backup.zip.enc');
  if (!fs.existsSync(encryptedPath)) {
    res.status(404).json({ success: false, message: 'Backup file not found' });
    return;
  }
  const manifestPath = path.join(config.backup.dir, backupId, 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    const m = loadManifest(manifestPath);
    res.setHeader('X-Backup-Checksum-SHA256', m.checksumSha256);
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="bizinvoice-backup-${backupId}.zip.enc"`);
  fs.createReadStream(encryptedPath).pipe(res);
});

/**
 * POST /agent/local/preview
 * Decrypts a base64-encoded .zip.enc backup, verifies checksum & schema, and returns manifest preview.
 */
router.post('/preview', async (req: Request, res: Response) => {
  const { fileBase64, sharedKey, expectedChecksum } = req.body as {
    fileBase64?: string;
    sharedKey?: string;
    expectedChecksum?: string;
  };

  if (!fileBase64 || !sharedKey) {
    res.status(400).json({ success: false, message: 'fileBase64 and sharedKey are required' });
    return;
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bizinvoice-preview-'));
  try {
    const encPath = path.join(workDir, 'backup.zip.enc');
    const zipPath = path.join(workDir, 'backup.zip');
    fs.writeFileSync(encPath, Buffer.from(fileBase64, 'base64'));

    const actualChecksum = fileChecksum(encPath);
    if (expectedChecksum && actualChecksum !== expectedChecksum) {
      res.status(400).json({
        success: false,
        message: `Checksum mismatch! Expected ${expectedChecksum.slice(0, 12)}…, got ${actualChecksum.slice(0, 12)}…`,
      });
      return;
    }

    await decryptFile(encPath, zipPath, sharedKey.trim());

    // Extract manifest.json from ZIP using unzip -p
    const { stdout } = await execFileAsync('unzip', ['-p', zipPath, 'manifest.json']);
    const manifest = JSON.parse(stdout) as BackupManifest;

    res.json({
      success: true,
      data: {
        manifest,
        actualChecksum,
        schemaCompatible: manifest.schemaVersion === SCHEMA_VERSION,
        currentSchemaVersion: SCHEMA_VERSION,
      },
    });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message || 'Failed to preview backup' });
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

/**
 * POST /agent/local/import
 * Safely imports an encrypted backup into the local PostgreSQL DB.
 * Takes a destination safety backup first before running pg_restore.
 */
router.post('/import', async (req: Request, res: Response) => {
  const { fileBase64, sharedKey, expectedChecksum } = req.body as {
    fileBase64?: string;
    sharedKey?: string;
    expectedChecksum?: string;
  };

  if (!fileBase64 || !sharedKey) {
    res.status(400).json({ success: false, message: 'fileBase64 and sharedKey are required' });
    return;
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bizinvoice-import-'));
  const safetyBackupPath = path.join(config.backup.dir, `pre_import_safety_${Date.now()}.dump`);

  try {
    const encPath = path.join(workDir, 'backup.zip.enc');
    const zipPath = path.join(workDir, 'backup.zip');
    fs.writeFileSync(encPath, Buffer.from(fileBase64, 'base64'));

    const actualChecksum = fileChecksum(encPath);
    if (expectedChecksum && actualChecksum !== expectedChecksum) {
      res.status(400).json({ success: false, message: 'Checksum verification failed. Import aborted.' });
      return;
    }

    await decryptFile(encPath, zipPath, sharedKey.trim());
    await execFileAsync('unzip', ['-o', zipPath, '-d', workDir]);

    const dumpPath = path.join(workDir, 'database.dump');
    if (!fs.existsSync(dumpPath)) {
      res.status(400).json({ success: false, message: 'Invalid backup archive: database.dump missing' });
      return;
    }

    await runPgRestore(dumpPath, safetyBackupPath);
    logger.info({ safetyBackupPath }, 'Backup imported successfully');

    res.json({
      success: true,
      message: 'Backup restored successfully. A pre-import safety backup was saved.',
      data: { safetyBackupPath },
    });
  } catch (err: any) {
    logger.error({ err: err.message }, 'Backup import failed');
    res.status(500).json({ success: false, message: err.message || 'Import failed' });
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

export default router;

