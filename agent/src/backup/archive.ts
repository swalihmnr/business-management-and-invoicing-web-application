import archiver from 'archiver';
import fs from 'fs';
import path from 'path';
import { logger } from '../logger';

export interface ArchiveResult {
  archivePath: string;
  sizeBytes: number;
}

/**
 * Bundle a dump file and a metadata JSON file into a single ZIP archive.
 */
export async function createArchive(
  dumpPath: string,
  metadataPath: string,
  outputZipPath: string,
): Promise<ArchiveResult> {
  fs.mkdirSync(path.dirname(outputZipPath), { recursive: true });

  return new Promise<ArchiveResult>((resolve, reject) => {
    const output = fs.createWriteStream(outputZipPath);
    const archive = archiver('zip', { zlib: { level: 6 } }); // Level 6 = good compression, not too slow

    output.on('close', () => {
      const sizeBytes = archive.pointer();
      logger.info({ outputZipPath, sizeBytes }, 'Archive created');
      resolve({ archivePath: outputZipPath, sizeBytes });
    });

    archive.on('warning', (err) => {
      if (err.code === 'ENOENT') {
        logger.warn({ err }, 'Archiver warning');
      } else {
        reject(err);
      }
    });

    archive.on('error', reject);
    archive.pipe(output);

    // Add the dump file
    archive.file(dumpPath, { name: 'database.dump' });

    // Add the metadata
    archive.file(metadataPath, { name: 'backup-manifest.json' });

    archive.finalize();
  });
}

