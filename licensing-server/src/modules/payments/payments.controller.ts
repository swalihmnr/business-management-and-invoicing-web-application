import type { Request, Response } from 'express';
import { ApiError } from '../../utils/ApiError';
import { ApiResponse } from '../../utils/ApiResponse';
import { processRazorpayWebhook } from '../../services/payment.service';

export async function razorpayWebhookController(req: Request, res: Response): Promise<void> {
  const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
  const signature = req.headers['x-razorpay-signature'];
  const eventId = req.headers['x-razorpay-event-id'];

  if (Array.isArray(signature)) {
    throw ApiError.badRequest('Duplicate signature header');
  }

  const result = await processRazorpayWebhook({
    rawBody,
    signatureHeader: typeof signature === 'string' ? signature : undefined,
    eventIdHeader: typeof eventId === 'string' ? eventId : undefined,
    payload: req.body,
    correlationId: req.correlationId,
    ipAddress: req.ip,
  });

  res.status(200).json(ApiResponse.success('Webhook acknowledged', result));
}

