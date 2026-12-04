import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import { activateTrial, getTrialStatus } from '../../services/trial.service';

export async function activateTrialController(req: Request, res: Response): Promise<void> {
  const result = await activateTrial({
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

  res.status(201).json(ApiResponse.success('Trial activated successfully', result));
}

export async function trialStatusController(req: Request, res: Response): Promise<void> {
  const status = await getTrialStatus(req.customer!.id);
  res.json(ApiResponse.success('Trial status fetched', status));
}

