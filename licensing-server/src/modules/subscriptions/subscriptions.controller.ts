import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import { getGlobalSettings } from '../../models/LicensingSettings';
import {
  cancelMySubscription,
  getMySubscriptionSummary,
  requestPlanApproval,
} from '../../services/subscription.service';
import { createSubscriptionCheckout } from '../../services/payment.service';

export async function paymentModeController(_req: Request, res: Response): Promise<void> {
  const settings = await getGlobalSettings();
  res.json(
    ApiResponse.success('Payment mode configuration', {
      razorpayEnabled: settings.razorpayEnabled,
      mode: settings.razorpayEnabled ? 'razorpay' : 'admin_approval',
    })
  );
}

export async function getMySubscriptionController(req: Request, res: Response): Promise<void> {
  const summary = await getMySubscriptionSummary(req.customer!.id);
  res.json(ApiResponse.success('Subscription details', summary));
}

export async function requestApprovalController(req: Request, res: Response): Promise<void> {
  const request = await requestPlanApproval({
    customerId: req.customer!.id,
    planCode: req.body.planCode,
    billingInterval: req.body.billingInterval,
    notes: req.body.notes,
    correlationId: req.correlationId,
  });
  res.status(201).json(
    ApiResponse.success('Plan request submitted for administrator approval', request)
  );
}

export async function checkoutSubscriptionController(req: Request, res: Response): Promise<void> {
  const checkout = await createSubscriptionCheckout({
    customerId: req.customer!.id,
    planCode: req.body.planCode,
    billingInterval: req.body.billingInterval,
    deviceId: req.body.deviceId,
    correlationId: req.correlationId,
    ipAddress: req.ip,
  });
  res.status(201).json(ApiResponse.success('Checkout session created', checkout));
}

export async function cancelMySubscriptionController(req: Request, res: Response): Promise<void> {
  const result = await cancelMySubscription({
    customerId: req.customer!.id,
    reason: req.body?.reason,
    correlationId: req.correlationId,
    ipAddress: req.ip,
  });
  res.json(ApiResponse.success('Subscription cancelled; remaining paid period preserved', result));
}

