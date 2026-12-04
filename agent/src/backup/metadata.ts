import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileChecksum } from './crypto';
import { getDatabaseCounts } from './pgDump';
import { config } from '../config';

export interface BackupManifest {
  backupId: string;
  schemaVersion: string;
  agentVersion: string;
  createdAt: string;
  hostname: string;
  databaseName: string;
  tableCounts: Record<string, number>;
  dumpSizeBytes: number;
  archiveSizeBytes: number;
  encryptedSizeBytes: number;
  checksumSha256: string;       // SHA-256 of the final encrypted file
  archiveChecksumSha256: string; // SHA-256 of the unencrypted archive
  requestedByDevice: string;
  status: 'completed' | 'failed' | 'in_progress';
  error?: string;
}

export const SCHEMA_VERSION = '1.0.0';

export async function buildManifest(
  backupId: string,
  dumpSizeBytes: number,
  archiveSizeBytes: number,
  requestedByDevice: string,
): Promise<Omit<BackupManifest, 'checksumSha256' | 'encryptedSizeBytes'>> {
  const tableCounts = await getDatabaseCounts();

  return {
    backupId,
    schemaVersion: SCHEMA_VERSION,
    agentVersion: config.version,
    createdAt: new Date().toISOString(),
    hostname: os.hostname(),
    databaseName: config.db.name,
    tableCounts,
    dumpSizeBytes,
    archiveSizeBytes,
    archiveChecksumSha256: '', // filled in by backup runner
    requestedByDevice,
    status: 'completed',
  };
}

export function saveManifest(manifest: BackupManifest, outputPath: string): void {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(manifest, null, 2), 'utf8');
}

export function loadManifest(manifestPath: string): BackupManifest {
  const raw = fs.readFileSync(manifestPath, 'utf8');
  return JSON.parse(raw) as BackupManifest;
}

/**
 * List all backup manifests in the backup directory, sorted by date descending.
 */
export function listBackups(): BackupManifest[] {
  const dir = config.backup.dir;
  if (!fs.existsSync(dir)) return [];

  const manifests: BackupManifest[] = [];

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(dir, entry.name, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      manifests.push(loadManifest(manifestPath));
    } catch { /* skip corrupt entries */ }
  }

  return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Remove oldest backups to stay within MAX_BACKUPS_KEPT.
 */
export function pruneBackups(): void {
  const all = listBackups();
  const toRemove = all.slice(config.backup.maxKept);
  for (const b of toRemove) {
    const dir = path.join(config.backup.dir, b.backupId);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

