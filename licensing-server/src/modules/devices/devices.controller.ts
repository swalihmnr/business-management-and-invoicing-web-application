import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import {
  deactivateDevice,
  issueDeviceChallenge,
  registerOrUpdateDevice,
} from '../../services/device.service';

export async function challengeController(req: Request, res: Response): Promise<void> {
  const challenge = await issueDeviceChallenge({
    customerId: req.customer!.id,
    deviceId: req.body.deviceId,
    purpose: req.body.purpose,
  });
  res.json(ApiResponse.success('Device challenge issued', challenge));
}

export async function registerDeviceController(req: Request, res: Response): Promise<void> {
  const device = await registerOrUpdateDevice({
    customerId: req.customer!.id,
    deviceId: req.body.deviceId,
    devicePublicKey: req.body.devicePublicKey,
    installationId: req.body.installationId,
    platform: req.body.platform,
    architecture: req.body.architecture,
    applicationVersion: req.body.applicationVersion,
    deviceLabel: req.body.deviceLabel,
    challengeId: req.body.challengeId,
    signatureBase64: req.body.signatureBase64,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.status(201).json(
    ApiResponse.success('Device registered successfully', {
      id: String(device._id),
      deviceId: device.deviceId,
      platform: device.platform,
      architecture: device.architecture,
      applicationVersion: device.applicationVersion,
      status: device.status,
      activatedAt: device.activatedAt,
    })
  );
}

export async function deactivateDeviceController(req: Request, res: Response): Promise<void> {
  const result = await deactivateDevice({
    customerId: req.customer!.id,
    deviceId: req.body.deviceId,
    challengeId: req.body.challengeId,
    signatureBase64: req.body.signatureBase64,
    ipAddress: req.ip,
    correlationId: req.correlationId,
  });

  res.json(ApiResponse.success('Device deactivated', result));
}

