import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { authenticateDevice } from '../auth/deviceAuth';
import { runPgDump } from '../backup/pgDump';
import { createArchive } from '../backup/archive';
import { encryptFile, fileChecksum } from '../backup/crypto';
import {
  buildManifest,
  saveManifest,
  listBackups,
  loadManifest,
  pruneBackups,
  type BackupManifest,
} from '../backup/metadata';
import { config } from '../config';
import { logger } from '../logger';

const router = Router();
router.use(authenticateDevice);

// Track in-progress backups in memory
interface BackupJob {
  backupId: string;
  status: 'in_progress' | 'completed' | 'failed';
  progress: number;      // 0-100
  step: string;
  startedAt: string;
  completedAt?: string;
  error?: string;
  encryptedPath?: string;
  manifest?: BackupManifest;
}

const activeJobs = new Map<string, BackupJob>();

/** GET /agent/backup/history */
router.get('/history', (_req: Request, res: Response) => {
  const backups = listBackups();
  res.json({ success: true, data: backups });
});

/** POST /agent/backup/request — kick off a backup job */
router.post('/request', async (req: Request, res: Response) => {
  const device = req.device!;

  // Prevent duplicate concurrent backups
  for (const [, job] of activeJobs) {
    if (job.status === 'in_progress') {
      res.status(409).json({
        success: false,
        message: 'A backup is already in progress',
        data: { backupId: job.backupId },
      });
      return;
    }
  }

  const backupId = `bkp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const backupDir = path.join(config.backup.dir, backupId);
  fs.mkdirSync(backupDir, { recursive: true });

  const job: BackupJob = {
    backupId,
    status: 'in_progress',
    progress: 0,
    step: 'Initializing',
    startedAt: new Date().toISOString(),
  };
  activeJobs.set(backupId, job);

  logger.info({ backupId, requestedBy: device.deviceName }, 'Backup job started');

  // Run backup asynchronously
  runBackupAsync(job, backupDir, device.deviceId, device.sharedKey).catch((err) => {
    logger.error({ backupId, err }, 'Backup job failed unexpectedly');
  });

  res.status(202).json({
    success: true,
    message: 'Backup started',
    data: { backupId, status: 'in_progress' },
  });
});

async function runBackupAsync(
  job: BackupJob,
  backupDir: string,
  requestedByDevice: string,
  sharedKey: string,
): Promise<void> {
  const { backupId } = job;

  try {
    const dumpPath = path.join(backupDir, 'database.dump');
    const metadataPath = path.join(backupDir, 'manifest.json');
    const archivePath = path.join(backupDir, 'backup.zip');
    const encryptedPath = path.join(backupDir, 'backup.zip.enc');

    // Step 1: pg_dump
    updateJob(job, 10, 'Creating database snapshot (pg_dump)');
    const dump = await runPgDump(dumpPath);

    // Step 2: Build and write initial manifest BEFORE archiving
    updateJob(job, 35, 'Building backup manifest');
    const partialManifest = await buildManifest(backupId, dump.sizeBytes, 0, requestedByDevice);
    saveManifest({
      ...partialManifest,
      encryptedSizeBytes: 0,
      checksumSha256: '',
    }, metadataPath);

    // Step 3: Create ZIP archive
    updateJob(job, 50, 'Creating ZIP archive');
    const archiveResult = await createArchive(dumpPath, metadataPath, archivePath);

    // Step 4: Compute archive checksum
    const archiveChecksum = fileChecksum(archivePath);

    // Step 5: Encrypt
    updateJob(job, 70, 'Encrypting backup');
    await encryptFile(archivePath, encryptedPath, sharedKey);

    const encryptedSize = fs.statSync(encryptedPath).size;
    const encryptedChecksum = fileChecksum(encryptedPath);

    // Step 6: Save final manifest
    updateJob(job, 90, 'Saving backup metadata');
    const manifest: BackupManifest = {
      ...partialManifest,
      archiveSizeBytes: archiveResult.sizeBytes,
      archiveChecksumSha256: archiveChecksum,
      encryptedSizeBytes: encryptedSize,
      checksumSha256: encryptedChecksum,
      status: 'completed',
    };
    saveManifest(manifest, metadataPath);

    // Clean up intermediate files (keep only encrypted + manifest)
    fs.unlinkSync(dumpPath);
    fs.unlinkSync(archivePath);

    // Prune old backups
    pruneBackups();

    // Mark done
    job.status = 'completed';
    job.progress = 100;
    job.step = 'Completed';
    job.completedAt = new Date().toISOString();
    job.encryptedPath = encryptedPath;
    job.manifest = manifest;

    logger.info({ backupId, encryptedPath, sizeBytes: encryptedSize }, 'Backup completed');
  } catch (err: any) {
    job.status = 'failed';
    job.step = 'Failed';
    job.error = err.message;
    job.completedAt = new Date().toISOString();

    // Save a failed manifest for the history list
    const failedManifestPath = path.join(backupDir, 'manifest.json');
    if (!fs.existsSync(failedManifestPath)) {
      const failedManifest: BackupManifest = {
        backupId,
        schemaVersion: '1.0.0',
        agentVersion: config.version,
        createdAt: job.startedAt,
        hostname: require('os').hostname(),
        databaseName: config.db.name,
        tableCounts: {},
        dumpSizeBytes: 0,
        archiveSizeBytes: 0,
        encryptedSizeBytes: 0,
        checksumSha256: '',
        archiveChecksumSha256: '',
        requestedByDevice,
        status: 'failed',
        error: err.message,
      };
      saveManifest(failedManifest, failedManifestPath);
    }

    logger.error({ backupId, error: err.message }, 'Backup failed');
  }
}

function updateJob(job: BackupJob, progress: number, step: string): void {
  job.progress = progress;
  job.step = step;
  logger.info({ backupId: job.backupId, progress, step });
}

/** GET /agent/backup/:id/status */
router.get('/:id/status', (req: Request, res: Response) => {
  const backupId = req.params['id'] as string;

  // Check in-memory active jobs first
  const activeJob = activeJobs.get(backupId);
  if (activeJob) {
    res.json({
      success: true,
      data: {
        backupId: activeJob.backupId,
        status: activeJob.status,
        progress: activeJob.progress,
        step: activeJob.step,
        startedAt: activeJob.startedAt,
        completedAt: activeJob.completedAt,
        error: activeJob.error,
        manifest: activeJob.manifest,
      },
    });
    return;
  }

  // Check persisted backups
  const manifestPath = path.join(config.backup.dir, backupId, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    res.status(404).json({ success: false, message: 'Backup not found' });
    return;
  }

  try {
    const manifest = loadManifest(manifestPath);
    res.json({
      success: true,
      data: {
        backupId: manifest.backupId,
        status: manifest.status,
        progress: manifest.status === 'completed' ? 100 : 0,
        step: manifest.status,
        startedAt: manifest.createdAt,
        completedAt: manifest.createdAt,
        manifest,
      },
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to read backup manifest' });
  }
});

/** GET /agent/backup/:id/download — stream the encrypted backup file */
router.get('/:id/download', (req: Request, res: Response) => {
  const backupId = req.params['id'] as string;

  // Find the encrypted file
  const encryptedPath = path.join(config.backup.dir, backupId, 'backup.zip.enc');

  if (!fs.existsSync(encryptedPath)) {
    res.status(404).json({ success: false, message: 'Backup file not found or not yet ready' });
    return;
  }

  // Verify the manifest says completed
  const manifestPath = path.join(config.backup.dir, backupId, 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    try {
      const manifest = loadManifest(manifestPath);
      if (manifest.status !== 'completed') {
        res.status(409).json({ success: false, message: `Backup status is ${manifest.status}` });
        return;
      }

      // Set checksum header for verification
      res.setHeader('X-Backup-Checksum-SHA256', manifest.checksumSha256);
      res.setHeader('X-Backup-Id', backupId);
      res.setHeader('X-Backup-Created-At', manifest.createdAt);
    } catch { /* ignore manifest read errors, still serve file */ }
  }

  const stat = fs.statSync(encryptedPath);
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="bizinvoice-backup-${backupId}.zip.enc"`);
  res.setHeader('Content-Length', stat.size);

  logger.info({ backupId, sizeBytes: stat.size, downloadedBy: req.device?.deviceName }, 'Backup download started');

  const stream = fs.createReadStream(encryptedPath);
  stream.pipe(res);
  stream.on('error', (err) => {
    logger.error({ err, backupId }, 'Error streaming backup file');
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'Error reading backup file' });
    }
  });
});

export default router;

