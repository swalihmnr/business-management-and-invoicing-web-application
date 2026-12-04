import pino from 'pino';
import path from 'path';
import fs from 'fs';
import { config } from './config';

// Ensure log directory exists
fs.mkdirSync(config.log.dir, { recursive: true });

const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
const logFile = path.join(config.log.dir, `agent-${today}.log`);

const streams: pino.StreamEntry[] = [
  // Write structured JSON to daily log file
  { stream: fs.createWriteStream(logFile, { flags: 'a' }) },
];

// In development or if stdout is a TTY, also pretty-print to console
if (config.nodeEnv === 'development' || process.stdout.isTTY) {
  streams.push({
    stream: pino.transport({
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
    }),
  });
}

export const logger = pino(
  { level: config.log.level, base: { service: 'bizinvoice-agent', version: config.version } },
  pino.multistream(streams)
);

// Prune log files older than 30 days
export function pruneOldLogs(): void {
  try {
    const files = fs.readdirSync(config.log.dir);
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    files.forEach((f) => {
      const full = path.join(config.log.dir, f);
      const stat = fs.statSync(full);
      if (stat.mtimeMs < cutoff) fs.unlinkSync(full);
    });
  } catch { /* ignore */ }
}

