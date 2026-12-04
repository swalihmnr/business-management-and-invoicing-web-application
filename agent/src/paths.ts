import os from 'os';
import path from 'path';
import fs from 'fs';
import { randomBytes } from 'crypto';

export interface AgentPaths {
  dataDir: string;
  configDir: string;
  backupsDir: string;
  logsDir: string;
  tempDir: string;
  masterSecretFile: string;
}

/**
 * Resolve OS-appropriate directories for the Remote Backup Agent.
 * - Windows: %LOCALAPPDATA%\BizInvoice\agent
 * - macOS:   ~/Library/Application Support/BizInvoice/agent (logs in ~/Library/Logs/BizInvoice/agent)
 * - Linux:   ~/.bizinvoice-agent (preserved if already present) or $XDG_DATA_HOME/bizinvoice-agent
 */
export function resolveAgentPaths(): AgentPaths {
  const home = os.homedir();
  const platform = process.platform;

  let dataDir: string;
  let configDir: string;
  let logsDir: string;

  if (platform === 'win32') {
    const localAppData = process.env['LOCALAPPDATA'] || path.join(home, 'AppData', 'Local');
    const appData = process.env['APPDATA'] || path.join(home, 'AppData', 'Roaming');
    dataDir = path.join(localAppData, 'BizInvoice', 'agent');
    configDir = path.join(appData, 'BizInvoice', 'agent');
    logsDir = path.join(dataDir, 'logs');
  } else if (platform === 'darwin') {
    dataDir = path.join(home, 'Library', 'Application Support', 'BizInvoice', 'agent');
    configDir = dataDir;
    logsDir = path.join(home, 'Library', 'Logs', 'BizInvoice', 'agent');
  } else {
    // Linux / other POSIX: preserve existing ~/.bizinvoice-agent if present
    const legacyDir = path.join(home, '.bizinvoice-agent');
    const xdgData = process.env['XDG_DATA_HOME'] || path.join(home, '.local', 'share');
    dataDir = fs.existsSync(legacyDir) ? legacyDir : path.join(xdgData, 'bizinvoice-agent');
    configDir = dataDir;
    logsDir = path.join(dataDir, 'logs');
  }

  return {
    dataDir,
    configDir,
    backupsDir: path.join(dataDir, 'backups'),
    logsDir,
    tempDir: path.join(dataDir, 'tmp'),
    masterSecretFile: path.join(configDir, 'master.secret'),
  };
}

/**
 * Load or generate a persistent 64-byte hex master secret so restarts
 * never invalidate paired devices or encrypted local backups.
 */
export function loadOrCreateMasterSecret(secretFile: string): string {
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    const secret = randomBytes(64).toString('hex');
    fs.writeFileSync(secretFile, secret, { encoding: 'utf8', mode: 0o600 });
    return secret;
  } catch {
    // Fallback if filesystem is read-only
    return randomBytes(64).toString('hex');
  }
}

/**
 * Resolve PostgreSQL client binary (pg_dump, pg_restore, psql) across Linux, Windows, and macOS.
 */
export function resolvePgBinary(name: 'pg_dump' | 'pg_restore' | 'psql'): string {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const binName = `${name}${ext}`;

  const explicitDir = process.env['PG_BIN_DIR'];
  if (explicitDir) {
    const candidate = path.join(explicitDir, binName);
    if (fs.existsSync(candidate)) return candidate;
  }

  const commonDirs: string[] =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\PostgreSQL\\17\\bin',
          'C:\\Program Files\\PostgreSQL\\16\\bin',
          'C:\\Program Files\\PostgreSQL\\15\\bin',
        ]
      : process.platform === 'darwin'
      ? [
          '/opt/homebrew/opt/postgresql@17/bin',
          '/opt/homebrew/opt/postgresql@16/bin',
          '/usr/local/opt/postgresql@17/bin',
          '/Applications/Postgres.app/Contents/Versions/latest/bin',
        ]
      : [
          '/usr/lib/postgresql/17/bin',
          '/usr/lib/postgresql/16/bin',
          '/usr/lib/postgresql/15/bin',
        ];

  for (const dir of commonDirs) {
    const candidate = path.join(dir, binName);
    if (fs.existsSync(candidate)) return candidate;
  }

  // Fall back to system PATH
  return binName;
}

