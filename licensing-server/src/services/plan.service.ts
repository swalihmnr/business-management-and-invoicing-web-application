import { Plan, IPlan } from '../models/Plan';

export const DEFAULT_PLANS = [
  {
    code: 'trial',
    name: 'Free Trial',
    description: '7-day evaluation with selected Pro features.',
    monthlyPrice: 0,
    annualPrice: 0,
    currency: 'INR',
    billingInterval: 'trial' as const,
    features: {
      maxInvoices: 50,
      advancedReports: true,
      customTemplates: true,
      multipleUsers: false,
      maxDevices: 1,
    },
    isActive: true,
    version: 1,
  },
  {
    code: 'basic',
    name: 'Basic',
    description: 'Essential invoicing, customer management, and standard reports.',
    monthlyPrice: 499,
    annualPrice: 4990,
    currency: 'INR',
    billingInterval: 'month' as const,
    features: {
      maxInvoices: 100,
      advancedReports: false,
      customTemplates: false,
      multipleUsers: false,
      maxDevices: 1,
    },
    isActive: true,
    version: 1,
  },
  {
    code: 'pro',
    name: 'Pro',
    description: 'Higher invoice limits, advanced financial reports, and custom templates.',
    monthlyPrice: 999,
    annualPrice: 9990,
    currency: 'INR',
    billingInterval: 'month' as const,
    features: {
      maxInvoices: 1000,
      advancedReports: true,
      customTemplates: true,
      multipleUsers: false,
      maxDevices: 2,
    },
    isActive: true,
    version: 1,
  },
  {
    code: 'business',
    name: 'Business',
    description: 'Unlimited invoices, multi-user access, and priority multi-device licensing.',
    monthlyPrice: 1999,
    annualPrice: 19990,
    currency: 'INR',
    billingInterval: 'month' as const,
    features: {
      maxInvoices: -1,
      advancedReports: true,
      customTemplates: true,
      multipleUsers: true,
      maxDevices: 5,
    },
    isActive: true,
    version: 1,
  },
];

export async function seedDefaultPlans(): Promise<number> {
  let createdCount = 0;
  for (const plan of DEFAULT_PLANS) {
    const existing = await Plan.findOne({ code: plan.code });
    if (!existing) {
      await Plan.create(plan);
      createdCount += 1;
    }
  }
  return createdCount;
}

export async function listActivePlans(): Promise<IPlan[]> {
  return Plan.find({ isActive: true }).sort({ monthlyPrice: 1 }).exec();
}

