import { z } from 'zod';

export const validateLicenseSchema = z.object({
  deviceId: z.string().trim().min(8).max(128),
  challengeId: z.string().uuid('Valid challengeId is required'),
  signatureBase64: z.string().trim().min(64).max(256),
  licenseId: z.string().trim().min(4).max(128).optional(),
  applicationVersion: z.string().trim().min(1).max(32).optional(),
});

export const refreshLicenseSchema = z.object({
  deviceId: z.string().trim().min(8).max(128),
  challengeId: z.string().uuid('Valid challengeId is required'),
  signatureBase64: z.string().trim().min(64).max(256),
  applicationVersion: z.string().trim().min(1).max(32).optional(),
});

