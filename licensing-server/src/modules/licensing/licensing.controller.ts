import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import { loadSigningKeys } from '../../config/keys';
import {
  refreshSignedLicense,
  validateLicenseOnline,
} from '../../services/licenseValidation.service';

export async function getPublicKeysController(_req: Request, res: Response): Promise<void> {
  const keys = loadSigningKeys();
  res.json(
    ApiResponse.success('Public verification keys', {
      activeKeyId: keys.activeKeyId,
      publicKeys: keys.publicKeysPem,
    })
  );
}

export async function validateLicenseController(req: Request, res: Response): Promise<void> {
  const result = await validateLicenseOnline({
    customerId: req.customer!.id,
    deviceId: req.body.deviceId,
    challengeId: req.body.challengeId,
    signatureBase64: req.body.signatureBase64,
    licenseId: req.body.licenseId,
    applicationVersion: req.body.applicationVersion,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(ApiResponse.success('License validation result', result));
}

export async function refreshLicenseController(req: Request, res: Response): Promise<void> {
  const result = await refreshSignedLicense({
    customerId: req.customer!.id,
    deviceId: req.body.deviceId,
    challengeId: req.body.challengeId,
    signatureBase64: req.body.signatureBase64,
    applicationVersion: req.body.applicationVersion,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(ApiResponse.success('License refreshed successfully', result));
}

