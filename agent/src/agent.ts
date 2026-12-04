import express from 'express';
import os from 'os';
import fs from 'fs';
import { networkInterfaces } from 'os';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { logger, pruneOldLogs } from './logger';
import { initDevices } from './auth/devices';
import statusRouter from './routes/status';
import authRouter from './routes/auth';
import backupRouter from './routes/backup';
import gdriveRouter from './routes/gdrive';
import localRouter from './routes/local';

// ─── Ensure data directories exist ───────────────────────────
fs.mkdirSync(config.backup.dir, { recursive: true });
fs.mkdirSync(config.log.dir, { recursive: true });

// ─── Initialise device registry ──────────────────────────────
initDevices();

// ─── Express app ─────────────────────────────────────────────
const app = express();

app.set('trust proxy', true); // Required to get real IP behind NAT/Tailscale

// Security headers & CORS (allow localhost and Tailscale peers)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'no-store');

  const origin = req.headers.origin;
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-Timestamp, X-Request-Nonce');
    res.setHeader('Access-Control-Expose-Headers', 'X-Backup-Checksum-SHA256, X-Backup-Id, X-Backup-Created-At');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Rate limiting — 60 requests/min per IP
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please slow down' },
});
app.use(limiter);

// Body parser (allow up to 50mb for encrypted backup import payloads)
app.use(express.json({ limit: '50mb' }));

// ─── Tailscale-only binding (optional) ───────────────────────
function getTailscaleIp(): string | null {
  const ifaces = networkInterfaces();
  for (const [, addrs] of Object.entries(ifaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && addr.address.startsWith('100.')) {
        return addr.address;
      }
    }
  }
  return null;
}

// ─── Routes ──────────────────────────────────────────────────
app.use('/agent/status', statusRouter);
app.use('/agent/auth', authRouter);
app.use('/agent/backup', backupRouter);
app.use('/agent/gdrive', gdriveRouter);
app.use('/agent/local', localRouter);

// 404
app.use((_req, res) => {
  res.status(404).json({ success: false, message: 'Agent endpoint not found' });
});

// Error handler
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error({ err }, 'Unhandled agent error');
  res.status(500).json({ success: false, message: 'Internal agent error' });
});

// ─── Start server ─────────────────────────────────────────────
const listenHost = (() => {
  if (config.listenOnTailscaleOnly) {
    const tsIp = getTailscaleIp();
    if (tsIp) {
      logger.info({ ip: tsIp }, 'Listening on Tailscale interface only');
      return tsIp;
    } else {
      logger.warn('LISTEN_ON_TAILSCALE_ONLY is true but no Tailscale IP found. Falling back to 0.0.0.0');
      return '0.0.0.0';
    }
  }
  return '0.0.0.0';
})();

const server = app.listen(config.port, listenHost, () => {
  const tailscaleIp = getTailscaleIp();

  logger.info({
    port: config.port,
    host: listenHost,
    tailscaleIp,
    hostname: os.hostname(),
    version: config.version,
  }, `✅ BizInvoice Remote Backup Agent running`);

  if (tailscaleIp) {
    logger.info(`🔗 Accessible from other devices at: http://${tailscaleIp}:${config.port}/agent/status`);
  } else {
    logger.warn('⚠️  Tailscale not detected. Install and connect Tailscale for secure remote access.');
  }
});

// ─── Background tasks ─────────────────────────────────────────
// Prune old log files daily
setInterval(pruneOldLogs, 24 * 60 * 60 * 1000);

// ─── Graceful shutdown ────────────────────────────────────────
const shutdown = (signal: string) => {
  logger.info(`${signal} received — shutting down agent`);
  server.close(() => {
    logger.info('Agent HTTP server closed');
    process.exit(0);
  });
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Uncaught exception — agent will restart via systemd');
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'Unhandled promise rejection');
  process.exit(1);
});

export default app;

