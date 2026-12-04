import { z } from 'zod';

const featuresSchema = z.object({
  maxInvoices: z.coerce.number().int().min(-1),
  advancedReports: z.boolean(),
  customTemplates: z.boolean(),
  multipleUsers: z.boolean(),
  maxDevices: z.coerce.number().int().min(1).max(100),
});

export const updateCustomerStatusSchema = z.object({
  accountStatus: z.enum(['active', 'suspended']),
  reason: z.string().trim().min(3).max(500),
});

export const createPlanSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9_-]{2,40}$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(3).max(500),
  monthlyPrice: z.coerce.number().min(0),
  annualPrice: z.coerce.number().min(0),
  currency: z.string().trim().toUpperCase().length(3).default('INR'),
  billingInterval: z.enum(['month', 'year', 'trial']).default('month'),
  features: featuresSchema,
  isActive: z.boolean().default(true),
  reason: z.string().trim().max(500).optional(),
});

export const updatePlanSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().min(3).max(500).optional(),
  monthlyPrice: z.coerce.number().min(0).optional(),
  annualPrice: z.coerce.number().min(0).optional(),
  isActive: z.boolean().optional(),
  features: featuresSchema.optional(),
  reason: z.string().trim().min(3).max(500),
});

export const extendTrialSchema = z.object({
  extraDays: z.coerce.number().int().min(1).max(90),
  reason: z.string().trim().min(3).max(500),
});

export const reasonSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const updateGlobalSettingsSchema = z.object({
  defaultTrialDays: z.coerce.number().int().min(1).max(90).optional(),
  defaultMaxDevices: z.coerce.number().int().min(1).max(100).optional(),
  maxTrialsPerInstallation: z.coerce.number().int().min(1).max(10).optional(),
  maxOfflineLeaseDays: z.coerce.number().int().min(1).max(30).optional(),
  onlineRevalidationHours: z.coerce.number().int().min(1).max(168).optional(),
  razorpayEnabled: z.boolean().optional(),
  reason: z.string().trim().min(3).max(500),
});

export const approveSubscriptionSchema = z.object({
  durationDays: z.coerce.number().int().min(1).max(3650).optional(),
  reason: z.string().trim().min(3).max(500),
});

export const grantCustomerPlanSchema = z.object({
  planCode: z.string().trim().toLowerCase().min(2).max(40),
  billingInterval: z.enum(['month', 'year']).default('month'),
  durationDays: z.coerce.number().int().min(1).max(3650).optional(),
  reason: z.string().trim().min(3).max(500),
});

export const renewLicenseSchema = z.object({
  extendDays: z.coerce.number().int().min(0).max(3650).optional(),
  reason: z.string().trim().min(3).max(500),
});

export const manageSubscriptionSchema = z.object({
  action: z.enum(['upgrade', 'downgrade', 'cancel', 'suspend', 'reactivate']),
  planCode: z.string().trim().min(2).max(40).optional(),
  reason: z.string().trim().min(3).max(500),
});

