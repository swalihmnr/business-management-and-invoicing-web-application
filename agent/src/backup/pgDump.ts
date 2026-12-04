import { spawn } from 'child_process';
import path from 'path';
import fs from 'fs';
import { config } from '../config';
import { logger } from '../logger';
import { resolvePgBinary } from '../paths';

function buildPgEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PGPASSWORD: config.db.password || '',
  };
}

export interface DumpResult {
  dumpPath: string;
  sizeBytes: number;
  durationMs: number;
}

/**
 * Run pg_dump and write a custom-format dump to the given output path.
 * Uses the Unix socket at /tmp to avoid password requirements.
 */
export async function runPgDump(outputPath: string): Promise<DumpResult> {
  const start = Date.now();

  // Ensure parent directory exists
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  return new Promise<DumpResult>((resolve, reject) => {
    const args = [
      '-Fc',                     // Custom format (compressed, suitable for pg_restore)
      '-h', config.db.host,      // Unix socket directory (e.g. /tmp)
      '-p', config.db.port,      // Port 5433
      '-U', config.db.user,      // postgres
      '--no-password',           // Never prompt for password
      '-f', outputPath,          // Output file
      config.db.name,            // Database name
    ];

    logger.info({ args: args.join(' '), outputPath }, 'Starting pg_dump');

    const child = spawn(resolvePgBinary('pg_dump'), args, {
      env: buildPgEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stderr: string[] = [];

    child.stderr.on('data', (data: Buffer) => {
      const line = data.toString().trim();
      if (line) stderr.push(line);
    });

    child.on('error', (err) => {
      reject(new Error(`pg_dump process failed to start: ${err.message}. Is PostgreSQL running?`));
    });

    child.on('close', (code) => {
      const durationMs = Date.now() - start;

      if (code !== 0) {
        const details = stderr.join('\n');
        logger.error({ code, stderr: details }, 'pg_dump failed');
        reject(new Error(`pg_dump exited with code ${code}. Details: ${details}`));
        return;
      }

      // Verify file was created and has content
      if (!fs.existsSync(outputPath)) {
        reject(new Error('pg_dump finished but output file was not created'));
        return;
      }

      const stat = fs.statSync(outputPath);
      if (stat.size === 0) {
        reject(new Error('pg_dump created an empty file — database may be inaccessible'));
        return;
      }

      logger.info({ durationMs, sizeBytes: stat.size, outputPath }, 'pg_dump completed successfully');
      resolve({ dumpPath: outputPath, sizeBytes: stat.size, durationMs });
    });
  });
}

/**
 * Run pg_restore to import a dump file into the local database.
 * Creates a pre-import backup first for safety.
 * Returns the path to the safety backup.
 */
export async function runPgRestore(dumpPath: string, safetyBackupPath: string): Promise<void> {
  // Step 1: Take a safety backup of current data
  logger.info({ safetyBackupPath }, 'Taking safety backup before import');
  await runPgDump(safetyBackupPath);

  // Step 2: Restore
  logger.info({ dumpPath }, 'Starting pg_restore');
  return new Promise<void>((resolve, reject) => {
    const args = [
      '-h', config.db.host,
      '-p', config.db.port,
      '-U', config.db.user,
      '--no-password',
      '--clean',          // Drop existing objects before creating
      '--if-exists',      // Don't error if objects don't exist
      '-d', config.db.name,
      dumpPath,
    ];

    const child = spawn(resolvePgBinary('pg_restore'), args, {
      env: buildPgEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stderr: string[] = [];
    child.stderr.on('data', (d: Buffer) => stderr.push(d.toString()));
    child.on('error', (err) => reject(new Error(`pg_restore failed to start: ${err.message}`)));
    child.on('close', (code) => {
      if (code !== 0) {
        logger.error({ code, stderr: stderr.join('\n') }, 'pg_restore failed');
        reject(new Error(`pg_restore exited with code ${code}. Safety backup is at: ${safetyBackupPath}`));
      } else {
        logger.info({ dumpPath }, 'pg_restore completed successfully');
        resolve();
      }
    });
  });
}

/**
 * Query the database for record counts to show in the preview.
 * Uses psql CLI to avoid adding a Prisma dependency to the agent.
 */
export async function getDatabaseCounts(): Promise<Record<string, number>> {
  return new Promise((resolve) => {
    const sql = `
      SELECT 'users' AS tbl, COUNT(*) FROM users
      UNION ALL SELECT 'businesses', COUNT(*) FROM businesses
      UNION ALL SELECT 'customers', COUNT(*) FROM customers
      UNION ALL SELECT 'products', COUNT(*) FROM products
      UNION ALL SELECT 'categories', COUNT(*) FROM categories
      UNION ALL SELECT 'invoices', COUNT(*) FROM invoices
      UNION ALL SELECT 'invoice_items', COUNT(*) FROM invoice_items
      UNION ALL SELECT 'payments', COUNT(*) FROM payments
      UNION ALL SELECT 'inventory_transactions', COUNT(*) FROM inventory_transactions;
    `;

    const child = spawn(resolvePgBinary('psql'), [
      '-h', config.db.host,
      '-p', config.db.port,
      '-U', config.db.user,
      '-d', config.db.name,
      '--no-password',
      '-t',   // tuples only
      '-A',   // unaligned
      '-F', '|', // field separator
      '-c', sql,
    ], { env: buildPgEnv(), stdio: ['ignore', 'pipe', 'pipe'] });

    let stdout = '';
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
    child.on('close', () => {
      const counts: Record<string, number> = {};
      stdout.trim().split('\n').forEach((line) => {
        const [tbl, cnt] = line.split('|');
        if (tbl && cnt) counts[tbl.trim()] = parseInt(cnt.trim(), 10) || 0;
      });
      resolve(counts);
    });
  });
}

