import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  generateDeviceToken,
  generatePairingCode,
  generateSharedKey,
  hmacSign,
} from '../backup/crypto';
import { config } from '../config';
import { logger } from '../logger';

const DATA_DIR = path.join(os.homedir(), '.bizinvoice-agent');
const DEVICES_FILE = path.join(DATA_DIR, 'devices.json');

export interface DeviceEntry {
  deviceId: string;         // UUID
  deviceName: string;       // Human label (e.g. "Office Laptop")
  tokenHash: string;        // HMAC-SHA256 of the raw token
  sharedKey: string;        // AES-256 shared key (hex) — stored securely here
  registeredAt: string;     // ISO timestamp
  lastSeenAt: string | null;
  ipAddress: string | null;
}

export interface PairingEntry {
  code: string;
  expiresAt: number; // Unix ms
}

let _devices: DeviceEntry[] = [];
let _pairingEntry: PairingEntry | null = null;

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}

function loadDevices(): void {
  ensureDataDir();
  if (!fs.existsSync(DEVICES_FILE)) {
    _devices = [];
    return;
  }
  try {
    const raw = fs.readFileSync(DEVICES_FILE, 'utf8');
    _devices = JSON.parse(raw) as DeviceEntry[];
  } catch (err) {
    logger.error({ err }, 'Failed to parse devices.json — starting fresh');
    _devices = [];
  }
}

function saveDevices(): void {
  ensureDataDir();
  // Write to temp file first, then rename (atomic write)
  const tmp = DEVICES_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(_devices, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, DEVICES_FILE);
}

export function initDevices(): void {
  loadDevices();
  logger.info({ count: _devices.length }, 'Loaded registered devices');
}

export function getDevices(): DeviceEntry[] {
  return _devices;
}

export function findDeviceByToken(rawToken: string): DeviceEntry | null {
  const hash = hmacSign(rawToken, config.security.masterSecret);
  return _devices.find((d) => d.tokenHash === hash) ?? null;
}

export function updateDeviceLastSeen(deviceId: string, ipAddress: string): void {
  const device = _devices.find((d) => d.deviceId === deviceId);
  if (device) {
    device.lastSeenAt = new Date().toISOString();
    device.ipAddress = ipAddress;
    saveDevices();
  }
}

/**
 * Generate and store a one-time pairing code.
 * Only one active pairing code at a time.
 */
export function generatePairing(): { code: string; expiresAt: number } {
  const code = generatePairingCode();
  const expiresAt = Date.now() + config.security.pairingCodeTtl * 1000;
  _pairingEntry = { code, expiresAt };
  logger.info({ code, ttlSeconds: config.security.pairingCodeTtl }, 'Pairing code generated');
  return { code, expiresAt };
}

export function getActivePairingCode(): PairingEntry | null {
  if (!_pairingEntry) return null;
  if (Date.now() > _pairingEntry.expiresAt) {
    _pairingEntry = null;
    return null;
  }
  return _pairingEntry;
}

export interface RegisterResult {
  deviceId: string;
  token: string;        // Raw token — returned once, never stored raw
  sharedKey: string;    // Shared encryption key — returned once
  deviceName: string;
}

/**
 * Complete device registration using the pairing code.
 * Returns the raw token (stored hashed); caller must save it.
 */
export function registerDevice(pairingCode: string, deviceName: string, ipAddress: string): RegisterResult {
  const active = getActivePairingCode();
  if (!active) throw new Error('No active pairing code. Generate one from the This Device tab.');
  if (active.code !== pairingCode.trim().toUpperCase()) {
    throw new Error('Invalid pairing code.');
  }

  // Invalidate the pairing code immediately (single use)
  _pairingEntry = null;

  const rawToken = generateDeviceToken();
  const tokenHash = hmacSign(rawToken, config.security.masterSecret);
  const sharedKey = generateSharedKey();
  const deviceId = require('crypto').randomUUID() as string;

  const entry: DeviceEntry = {
    deviceId,
    deviceName: deviceName.trim().slice(0, 100),
    tokenHash,
    sharedKey,
    registeredAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
    ipAddress,
  };

  _devices.push(entry);
  saveDevices();

  logger.info({ deviceId, deviceName, ipAddress }, 'Device registered successfully');

  return { deviceId, token: rawToken, sharedKey, deviceName: entry.deviceName };
}

/**
 * Remove a registered device.
 */
export function revokeDevice(deviceId: string): boolean {
  const before = _devices.length;
  _devices = _devices.filter((d) => d.deviceId !== deviceId);
  if (_devices.length < before) {
    saveDevices();
    logger.info({ deviceId }, 'Device revoked');
    return true;
  }
  return false;
}

