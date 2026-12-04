import { z } from 'zod';

export const challengeSchema = z.object({
  deviceId: z.string().trim().min(8).max(128),
  purpose: z.enum(['register', 'deactivate', 'refresh', 'trial']),
});

export const registerDeviceSchema = z.object({
  deviceId: z.string().trim().min(8).max(128),
  devicePublicKey: z.string().trim().min(32).max(1024),
  installationId: z.string().trim().min(8).max(256),
  platform: z.enum(['win32', 'linux', 'darwin']),
  architecture: z.enum(['x64', 'arm64', 'ia32']),
  applicationVersion: z.string().trim().min(1).max(32),
  deviceLabel: z.string().trim().max(100).optional(),
  challengeId: z.string().uuid('Valid challengeId is required'),
  signatureBase64: z.string().trim().min(64).max(256),
});

export const deactivateDeviceSchema = z.object({
  deviceId: z.string().trim().min(8).max(128),
  challengeId: z.string().uuid().optional(),
  signatureBase64: z.string().trim().min(64).max(256).optional(),
});

