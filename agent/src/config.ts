import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { resolveAgentPaths, loadOrCreateMasterSecret } from './paths';

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const paths = resolveAgentPaths();

// Default DB host: on Linux use /tmp Unix socket if available, otherwise TCP 127.0.0.1
const defaultDbHost =
  process.platform === 'linux' && fs.existsSync('/tmp/.s.PGSQL.5433')
    ? '/tmp'
    : '127.0.0.1';

export const config = {
  port: parseInt(process.env['AGENT_PORT'] ?? '7731', 10),
  listenOnTailscaleOnly: process.env['LISTEN_ON_TAILSCALE_ONLY'] === 'true',

  db: {
    host: process.env['DATABASE_HOST'] ?? defaultDbHost,
    port: process.env['DATABASE_PORT'] ?? '5433',
    user: process.env['DATABASE_USER'] ?? 'postgres',
    password: process.env['DATABASE_PASSWORD'] ?? '',
    name: process.env['DATABASE_NAME'] ?? 'bizinvoice_dev',
  },

  backup: {
    dir: process.env['BACKUP_DIR'] ?? paths.backupsDir,
    maxKept: parseInt(process.env['MAX_BACKUPS_KEPT'] ?? '10', 10),
  },

  log: {
    dir: process.env['LOG_DIR'] ?? paths.logsDir,
    level: process.env['LOG_LEVEL'] ?? 'info',
  },

  paths,

  security: {
    masterSecret:
      process.env['AGENT_MASTER_SECRET'] || loadOrCreateMasterSecret(paths.masterSecretFile),
    pairingCodeTtl: parseInt(process.env['PAIRING_CODE_TTL_SECONDS'] ?? '600', 10),
    requestTimestampTolerance: parseInt(process.env['REQUEST_TIMESTAMP_TOLERANCE_SECONDS'] ?? '300', 10),
  },

  gdrive: {
    clientId: process.env['GOOGLE_CLIENT_ID'] ?? '',
    clientSecret: process.env['GOOGLE_CLIENT_SECRET'] ?? '',
    redirectUri: process.env['GOOGLE_REDIRECT_URI'] ?? '',
    enabled: !!(process.env['GOOGLE_CLIENT_ID'] && process.env['GOOGLE_CLIENT_SECRET']),
  },

  version: process.env['AGENT_VERSION'] ?? '1.0.0',
  nodeEnv: process.env['NODE_ENV'] ?? 'production',
};

