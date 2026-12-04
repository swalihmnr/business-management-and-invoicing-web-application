import fs from 'fs';
import path from 'path';
import net from 'net';
import { createHash, randomUUID } from 'crypto';
import { ChildProcess, execFile, spawn } from 'child_process';
import { Client } from 'pg';

export interface EmbeddedPostgresOptions {
  /** Directory inside userData where PG cluster files live (e.g. `<userData>/pgdata`). */
  dataDir: string;
  /** Directory containing Prisma SQL migration folders (e.g. `backend/prisma/migrations`). */
  migrationsDir: string;
  /** Preferred localhost TCP port (default 55432); falls back to a free ephemeral port if occupied. */
  preferredPort?: number;
  /** Database name to create and migrate (default `bizinvoice_dev`). */
  databaseName?: string;
  /** Explicit override path to `pg-bin` directory (primarily for tests or custom packaging). */
  pgBinDir?: string;
  /** Resources root used to auto-locate `pg-bin`. */
  resourcesRoot?: string;
  /** Whether app is running packaged via electron-builder. */
  isPackaged?: boolean;
  /** Optional logger callback. */
  onLog?: (message: string) => void;
}

export interface EmbeddedPostgresResult {
  databaseUrl: string;
  port: number;
  dataDir: string;
  appliedMigrations: string[];
  managed: boolean;
}

function getTargetTriple(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string {
  const osKey = platform === 'win32' ? 'win' : platform === 'darwin' ? 'mac' : platform;
  return `${osKey}-${arch}`;
}

export function resolvePostgresBinRoot(options: {
  pgBinDir?: string;
  resourcesRoot?: string;
  isPackaged?: boolean;
  platform?: NodeJS.Platform;
  arch?: string;
}): string {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const postgresExe = platform === 'win32' ? 'postgres.exe' : 'postgres';

  const candidates: string[] = [];
  if (options.pgBinDir) {
    candidates.push(options.pgBinDir);
  }
  if (options.resourcesRoot) {
    if (options.isPackaged) {
      candidates.push(path.join(options.resourcesRoot, 'pg-bin'));
    } else {
      const triple = getTargetTriple(platform, arch);
      candidates.push(path.join(options.resourcesRoot, 'desktop', 'pg-bin', triple));
      candidates.push(path.join(options.resourcesRoot, 'pg-bin', triple));
    }
  }

  // Fallback relative to compiled desktop/dist/database or desktop/src/database
  const triple = getTargetTriple(platform, arch);
  candidates.push(path.resolve(__dirname, '..', '..', 'pg-bin', triple));
  candidates.push(path.resolve(__dirname, '..', '..', '..', 'pg-bin', triple));

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'bin', postgresExe))) {
      return candidate;
    }
  }

  throw new Error(
    `Embedded PostgreSQL binaries not found for ${triple}. Checked: ${candidates.join(', ')}`
  );
}

function hydrateSymlinksIfNeeded(pgRoot: string): void {
  if (process.platform === 'win32') return;
  const manifestPath = path.join(pgRoot, 'pg-symlinks.json');
  if (!fs.existsSync(manifestPath)) return;

  try {
    const entries = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Array<{
      source: string;
      target: string;
    }>;
    for (const entry of entries) {
      const relSrc = entry.source.replace(/^native[/\\]/, '');
      const relDst = entry.target.replace(/^native[/\\]/, '');
      const srcAbs = path.resolve(pgRoot, relSrc);
      const dstAbs = path.resolve(pgRoot, relDst);
      if (!fs.existsSync(srcAbs)) continue;
      try {
        fs.lstatSync(dstAbs);
        continue;
      } catch {
        // Symlink missing
      }
      const relativeSource = path.relative(path.dirname(dstAbs), srcAbs);
      fs.symlinkSync(relativeSource, dstAbs);
    }
  } catch {
    // Ignore errors when pg-bin resides on a read-only mount (e.g. AppImage squashfs or /opt)
  }
}

function ensureExecutables(binDir: string): void {
  if (process.platform === 'win32') return;
  const required = ['postgres', 'initdb', 'pg_ctl'];
  for (const name of required) {
    const file = path.join(binDir, name);
    if (!fs.existsSync(file)) continue;
    try {
      const stat = fs.statSync(file);
      if ((stat.mode & 0o111) !== 0o111) {
        fs.chmodSync(file, stat.mode | 0o755);
      }
    } catch {
      // Ignore chmod failure on read-only AppImage / system install paths
    }
  }
}

function buildPgEnv(pgRoot: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    LC_ALL: 'C',
    LC_MESSAGES: 'C',
  };
  if (process.platform === 'linux') {
    const libDir = path.join(pgRoot, 'lib');
    env['LD_LIBRARY_PATH'] = [libDir, process.env['LD_LIBRARY_PATH']].filter(Boolean).join(':');
  } else if (process.platform === 'darwin') {
    const libDir = path.join(pgRoot, 'lib');
    env['DYLD_LIBRARY_PATH'] = [libDir, process.env['DYLD_LIBRARY_PATH']].filter(Boolean).join(':');
  } else if (process.platform === 'win32') {
    const binDir = path.join(pgRoot, 'bin');
    env['PATH'] = [binDir, process.env['PATH']].filter(Boolean).join(';');
  }
  return env;
}

function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function allocatePort(preferredPort: number): Promise<number> {
  if (await isPortFree(preferredPort)) {
    return preferredPort;
  }
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.once('listening', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
    server.listen(0, '127.0.0.1');
  });
}

function execBinary(
  exePath: string,
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(exePath, args, { env, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) {
        resolve({ code: 0, stdout, stderr });
        return;
      }
      const code = typeof (err as NodeJS.ErrnoException & { code?: unknown }).code === 'number'
        ? ((err as { code: number }).code)
        : 1;
      resolve({ code, stdout: stdout || '', stderr: stderr || err.message });
    });
  });
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export class EmbeddedPostgresManager {
  private readonly dataDir: string;
  private readonly migrationsDir: string;
  private readonly preferredPort: number;
  private readonly databaseName: string;
  private readonly pgBinDirOverride?: string;
  private readonly resourcesRoot?: string;
  private readonly isPackaged: boolean;
  private readonly onLog: (msg: string) => void;

  private pgRoot: string | null = null;
  private pgProcess: ChildProcess | null = null;
  private runningPort: number | null = null;
  private stopPromise: Promise<void> | null = null;

  constructor(options: EmbeddedPostgresOptions) {
    this.dataDir = options.dataDir;
    this.migrationsDir = options.migrationsDir;
    this.preferredPort = options.preferredPort ?? 55432;
    this.databaseName = options.databaseName ?? 'bizinvoice_dev';
    this.pgBinDirOverride = options.pgBinDir;
    this.resourcesRoot = options.resourcesRoot;
    this.isPackaged = options.isPackaged ?? false;
    this.onLog = options.onLog ?? ((msg) => console.log(`[EmbeddedPostgres] ${msg}`));
  }

  private getBinPath(name: 'postgres' | 'initdb' | 'pg_ctl'): string {
    if (!this.pgRoot) {
      throw new Error('pgRoot not initialized');
    }
    const ext = process.platform === 'win32' ? '.exe' : '';
    return path.join(this.pgRoot, 'bin', `${name}${ext}`);
  }

  private async stopOrCleanPreviousInstance(env: NodeJS.ProcessEnv): Promise<void> {
    const pidFile = path.join(this.dataDir, 'postmaster.pid');
    if (!fs.existsSync(pidFile)) return;

    const pgCtl = this.getBinPath('pg_ctl');
    const status = await execBinary(pgCtl, ['status', '-D', this.dataDir], env);
    if (status.code === 0) {
      this.onLog('Stopping previously orphaned PostgreSQL instance for data directory...');
      await execBinary(pgCtl, ['stop', '-D', this.dataDir, '-m', 'fast', '-w', '-t', '10'], env);
    }

    if (fs.existsSync(pidFile)) {
      const content = fs.readFileSync(pidFile, 'utf8');
      const pid = Number.parseInt(content.split(/\r?\n/)[0]?.trim() || '', 10);
      if (!isProcessAlive(pid)) {
        this.onLog(`Removing stale postmaster.pid (dead PID ${pid}).`);
        fs.rmSync(pidFile, { force: true });
      }
    }
  }

  private async ensureClusterInitialized(env: NodeJS.ProcessEnv): Promise<void> {
    const pgVersionFile = path.join(this.dataDir, 'PG_VERSION');
    if (fs.existsSync(pgVersionFile)) {
      return;
    }

    if (fs.existsSync(this.dataDir)) {
      // Remove incomplete dataDir left by an interrupted initdb
      fs.rmSync(this.dataDir, { recursive: true, force: true });
    }
    fs.mkdirSync(this.dataDir, { recursive: true });

    this.onLog(`Initializing PostgreSQL data directory at ${this.dataDir}...`);
    const initdb = this.getBinPath('initdb');
    const res = await execBinary(
      initdb,
      [
        '-D',
        this.dataDir,
        '-U',
        'postgres',
        '-A',
        'trust',
        '-E',
        'UTF8',
        '--locale=C',
        '--no-sync',
      ],
      env
    );

    if (res.code !== 0) {
      throw new Error(`initdb failed (exit ${res.code}): ${res.stderr || res.stdout}`);
    }
  }

  private spawnPostgresServer(port: number, env: NodeJS.ProcessEnv): Promise<void> {
    const postgresBin = this.getBinPath('postgres');
    const args = [
      '-D',
      this.dataDir,
      '-h',
      '127.0.0.1',
      '-p',
      String(port),
      '-c',
      'unix_socket_directories=',
    ];

    return new Promise((resolve, reject) => {
      let settled = false;
      let logTail = '';

      const child = spawn(postgresBin, args, {
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      this.pgProcess = child;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error(`PostgreSQL startup timed out on port ${port}. Logs:\n${logTail}`));
        }
      }, 20_000);

      const handleOutput = (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        logTail = (logTail + text).slice(-4000);
        if (!settled && text.includes('database system is ready to accept connections')) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      };

      child.stdout?.on('data', handleOutput);
      child.stderr?.on('data', handleOutput);

      child.once('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });

      child.once('exit', (code, signal) => {
        this.pgProcess = null;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(
            new Error(
              `PostgreSQL exited before becoming ready (code=${code}, signal=${signal}). Logs:\n${logTail}`
            )
          );
        }
      });
    });
  }

  private async ensureDatabaseExists(port: number): Promise<void> {
    const client = new Client({
      host: '127.0.0.1',
      port,
      user: 'postgres',
      database: 'postgres',
    });
    await client.connect();
    try {
      const existing = await client.query<{ datname: string }>(
        'SELECT datname FROM pg_database WHERE datname = $1',
        [this.databaseName]
      );
      if (existing.rowCount === 0) {
        const escapedIdent = `"${this.databaseName.replace(/"/g, '""')}"`;
        this.onLog(`Creating database ${this.databaseName}...`);
        await client.query(`CREATE DATABASE ${escapedIdent} ENCODING 'UTF8'`);
      }
    } finally {
      await client.end();
    }
  }

  private async applyPendingMigrations(port: number): Promise<string[]> {
    if (!fs.existsSync(this.migrationsDir)) {
      this.onLog(`Migrations directory not found at ${this.migrationsDir}; skipping migrations.`);
      return [];
    }

    const migrationDirs = fs
      .readdirSync(this.migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .filter((name) => fs.existsSync(path.join(this.migrationsDir, name, 'migration.sql')));

    if (migrationDirs.length === 0) {
      return [];
    }

    const client = new Client({
      host: '127.0.0.1',
      port,
      user: 'postgres',
      database: this.databaseName,
    });
    await client.connect();

    const appliedNow: string[] = [];
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
          "id" VARCHAR(36) NOT NULL,
          "checksum" VARCHAR(64) NOT NULL,
          "finished_at" TIMESTAMPTZ,
          "migration_name" VARCHAR(255) NOT NULL,
          "logs" TEXT,
          "rolled_back_at" TIMESTAMPTZ,
          "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
          "applied_steps_count" INTEGER NOT NULL DEFAULT 0,
          CONSTRAINT "_prisma_migrations_pkey" PRIMARY KEY ("id")
        );
      `);

      const existingRows = await client.query<{ migration_name: string }>(
        'SELECT "migration_name" FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL'
      );
      const alreadyApplied = new Set(existingRows.rows.map((r) => r.migration_name));

      for (const migrationName of migrationDirs) {
        if (alreadyApplied.has(migrationName)) {
          continue;
        }

        const sqlPath = path.join(this.migrationsDir, migrationName, 'migration.sql');
        const sql = fs.readFileSync(sqlPath, 'utf8');
        const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');

        this.onLog(`Applying migration ${migrationName}...`);
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query(
            `INSERT INTO "_prisma_migrations"
              ("id", "checksum", "finished_at", "migration_name", "applied_steps_count")
             VALUES ($1, $2, now(), $3, 1)`,
            [randomUUID(), checksum, migrationName]
          );
          await client.query('COMMIT');
          appliedNow.push(migrationName);
        } catch (err) {
          await client.query('ROLLBACK').catch(() => undefined);
          throw new Error(
            `Migration ${migrationName} failed: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
    } finally {
      await client.end();
    }

    return appliedNow;
  }

  async start(): Promise<EmbeddedPostgresResult> {
    if (typeof process.getuid === 'function' && process.getuid() === 0) {
      throw new Error('Embedded PostgreSQL cannot be run directly as root (uid 0).');
    }

    this.pgRoot = resolvePostgresBinRoot({
      pgBinDir: this.pgBinDirOverride,
      resourcesRoot: this.resourcesRoot,
      isPackaged: this.isPackaged,
    });

    hydrateSymlinksIfNeeded(this.pgRoot);
    ensureExecutables(path.join(this.pgRoot, 'bin'));

    const env = buildPgEnv(this.pgRoot);

    await this.stopOrCleanPreviousInstance(env);
    await this.ensureClusterInitialized(env);

    const port = await allocatePort(this.preferredPort);
    this.runningPort = port;
    await this.spawnPostgresServer(port, env);
    await this.ensureDatabaseExists(port);
    const appliedMigrations = await this.applyPendingMigrations(port);

    const databaseUrl = `postgresql://postgres@127.0.0.1:${port}/${encodeURIComponent(this.databaseName)}?schema=public`;
    this.onLog(`Embedded PostgreSQL ready on 127.0.0.1:${port} (${appliedMigrations.length} new migration(s)).`);

    return {
      databaseUrl,
      port,
      dataDir: this.dataDir,
      appliedMigrations,
      managed: true,
    };
  }

  async stop(): Promise<void> {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    this.stopPromise = (async () => {
      if (!this.pgRoot || !this.pgProcess) {
        return;
      }
      const env = buildPgEnv(this.pgRoot);
      const pgCtl = this.getBinPath('pg_ctl');

      this.onLog('Shutting down embedded PostgreSQL...');
      const stopRes = await execBinary(
        pgCtl,
        ['stop', '-D', this.dataDir, '-m', 'fast', '-w', '-t', '10'],
        env
      );

      if (stopRes.code !== 0 && this.pgProcess) {
        try {
          this.pgProcess.kill('SIGTERM');
        } catch {
          // ignore
        }
      }

      if (this.pgProcess) {
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(resolve, 3000);
          this.pgProcess?.once('exit', () => {
            clearTimeout(timeout);
            resolve();
          });
        });
      }

      this.pgProcess = null;
      this.runningPort = null;
    })();

    try {
      await this.stopPromise;
    } finally {
      this.stopPromise = null;
    }
  }

  getPort(): number | null {
    return this.runningPort;
  }
}

