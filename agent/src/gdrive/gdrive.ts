import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { config } from '../config';
import { logger } from '../logger';

const DATA_DIR = path.join(os.homedir(), '.bizinvoice-agent');
const TOKEN_FILE = path.join(DATA_DIR, 'gdrive-tokens.enc');

export interface GDriveTokens {
  access_token: string;
  refresh_token?: string;
  expiry_date: number;
  scope?: string;
  email?: string;
}

export interface GDriveBackupFile {
  id: string;
  name: string;
  size: string;
  createdTime: string;
  description?: string;
}

function getTokenEncryptionKey(): Buffer {
  return crypto.scryptSync(config.security.masterSecret, 'gdrive-token-salt', 32);
}

function saveTokens(tokens: GDriveTokens): void {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const key = getTokenEncryptionKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  fs.writeFileSync(TOKEN_FILE, Buffer.concat([iv, tag, encrypted]), { mode: 0o600 });
}

export function loadTokens(): GDriveTokens | null {
  if (!fs.existsSync(TOKEN_FILE)) return null;
  try {
    const buf = fs.readFileSync(TOKEN_FILE);
    const iv = buf.subarray(0, 16);
    const tag = buf.subarray(16, 32);
    const ciphertext = buf.subarray(32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', getTokenEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return JSON.parse(plain) as GDriveTokens;
  } catch {
    return null;
  }
}

export function clearTokens(): void {
  if (fs.existsSync(TOKEN_FILE)) fs.unlinkSync(TOKEN_FILE);
}

export function getAuthUrl(redirectUri?: string): string {
  if (!config.gdrive.enabled) {
    throw new Error('Google Drive is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in agent/.env');
  }
  const params = new URLSearchParams({
    client_id: config.gdrive.clientId,
    redirect_uri: redirectUri || config.gdrive.redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file',
    access_type: 'offline',
    prompt: 'consent',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeCodeForTokens(code: string, redirectUri?: string): Promise<GDriveTokens> {
  if (!config.gdrive.enabled) {
    throw new Error('Google Drive is not configured');
  }
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.gdrive.clientId,
      client_secret: config.gdrive.clientSecret,
      redirect_uri: redirectUri || config.gdrive.redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const data = (await res.json()) as any;
  if (!res.ok) {
    throw new Error(data.error_description || data.error || 'Failed to exchange Google OAuth code');
  }
  const tokens: GDriveTokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expiry_date: Date.now() + (data.expires_in || 3600) * 1000,
    scope: data.scope,
  };
  saveTokens(tokens);
  logger.info('Google Drive OAuth connected');
  return tokens;
}

async function getValidAccessToken(): Promise<string> {
  const tokens = loadTokens();
  if (!tokens) throw new Error('Google Drive is not connected');

  if (Date.now() < tokens.expiry_date - 60_000) {
    return tokens.access_token;
  }

  if (!tokens.refresh_token) {
    clearTokens();
    throw new Error('Google Drive session expired and no refresh token is available. Please reconnect.');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.gdrive.clientId,
      client_secret: config.gdrive.clientSecret,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    }),
  });
  const data = (await res.json()) as any;
  if (!res.ok) {
    clearTokens();
    throw new Error(data.error_description || 'Google Drive token refresh failed. Please reconnect.');
  }

  const updated: GDriveTokens = {
    ...tokens,
    access_token: data.access_token,
    expiry_date: Date.now() + (data.expires_in || 3600) * 1000,
  };
  saveTokens(updated);
  return updated.access_token;
}

async function ensureBackupFolder(accessToken: string): Promise<string> {
  const q = encodeURIComponent("name = 'BizInvoice Backups' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
  const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const searchData = (await searchRes.json()) as any;
  if (!searchRes.ok) throw new Error(searchData.error?.message || 'Failed to query Google Drive');
  if (searchData.files?.length > 0) return searchData.files[0].id;

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: 'BizInvoice Backups',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const createData = (await createRes.json()) as any;
  if (!createRes.ok) throw new Error(createData.error?.message || 'Failed to create Drive backup folder');
  return createData.id;
}

export async function uploadBackupToDrive(filePath: string, fileName: string, description: string): Promise<GDriveBackupFile> {
  const accessToken = await getValidAccessToken();
  const folderId = await ensureBackupFolder(accessToken);

  const fileBytes = fs.readFileSync(filePath);
  const boundary = `bizinvoice_${crypto.randomBytes(8).toString('hex')}`;
  const metadata = JSON.stringify({
    name: fileName,
    parents: [folderId],
    description,
  });

  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
    fileBytes,
    Buffer.from(`\r\n--${boundary}--`),
  ]);

  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime,description,md5Checksum', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  const data = (await res.json()) as any;
  if (!res.ok) throw new Error(data.error?.message || 'Google Drive upload failed');

  // Enforce retention without ever deleting the last remaining backup
  await enforceDriveRetention(accessToken, folderId, config.backup.maxKept);

  return data as GDriveBackupFile;
}

async function enforceDriveRetention(accessToken: string, folderId: string, maxKept: number): Promise<void> {
  if (maxKept < 1) return;
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime desc&fields=files(id,name,createdTime)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json()) as any;
  const files = (data.files || []) as Array<{ id: string }>;
  // Never delete the only available backup (files.length <= 1)
  if (files.length <= 1 || files.length <= maxKept) return;

  for (const oldFile of files.slice(maxKept)) {
    await fetch(`https://www.googleapis.com/drive/v3/files/${oldFile.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    }).catch(() => undefined);
  }
}

export async function listDriveBackups(): Promise<GDriveBackupFile[]> {
  const accessToken = await getValidAccessToken();
  const folderId = await ensureBackupFolder(accessToken);
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime desc&fields=files(id,name,size,createdTime,description)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json()) as any;
  if (!res.ok) throw new Error(data.error?.message || 'Failed to list Google Drive backups');
  return (data.files || []) as GDriveBackupFile[];
}

