import { z } from 'zod';

export const cancelSubscriptionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const checkoutSubscriptionSchema = z.object({
  planCode: z.enum(['basic', 'pro', 'business']),
  billingInterval: z.enum(['month', 'year']).default('month'),
  deviceId: z.string().trim().min(8).max(128).optional(),
});

export const requestApprovalSchema = z.object({
  planCode: z.enum(['basic', 'pro', 'business']),
  billingInterval: z.enum(['month', 'year']).default('month'),
  notes: z.string().trim().max(500).optional(),
});

