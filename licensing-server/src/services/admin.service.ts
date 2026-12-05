import mongoose from 'mongoose';
import { AuditLog } from '../models/AuditLog';
import { Customer } from '../models/Customer';
import { Device } from '../models/Device';
import { License } from '../models/License';
import { LicensingSettings } from '../models/LicensingSettings';
import { PasswordResetOtp } from '../models/PasswordResetOtp';
import { Payment } from '../models/Payment';
import { Plan } from '../models/Plan';
import { RefreshSession } from '../models/RefreshSession';
import { Subscription } from '../models/Subscription';
import { Trial } from '../models/Trial';
import { withTransaction } from '../config/database';
import { ApiError } from '../utils/ApiError';
import { issueSignedLicense } from './licenseSigning.service';

export async function getAdminOverview() {
  const now = new Date();
  const [
    totalCustomers,
    activeSubscriptions,
    pendingApprovals,
    activeTrials,
    expiredTrials,
    failedPayments,
    activeDevices,
    platformBreakdown,
    activePaidSubs,
  ] = await Promise.all([
    Customer.countDocuments({ role: 'customer', accountStatus: { $ne: 'deleted' } }),
    Subscription.countDocuments({ status: 'active', paidThroughAt: { $gt: now } }),
    Subscription.countDocuments({ status: 'pending_approval' }),
    Trial.countDocuments({ status: 'active', expiresAt: { $gt: now } }),
    Trial.countDocuments({ $or: [{ status: 'expired' }, { status: 'active', expiresAt: { $lte: now } }] }),
    Payment.countDocuments({ status: 'failed' }),
    Device.countDocuments({ status: 'active' }),
    Device.aggregate([
      { $match: { status: 'active' } },
      { $group: { _id: { platform: '$platform', architecture: '$architecture' }, count: { $sum: 1 } } },
    ]),
    Subscription.find({ status: 'active', paidThroughAt: { $gt: now } })
      .populate('planId', 'monthlyPrice annualPrice currency code')
      .lean()
      .exec(),
  ]);

  let monthlyRecurringRevenue = 0;
  for (const sub of activePaidSubs as any[]) {
    const plan = sub.planId;
    if (!plan) continue;
    if (sub.billingInterval === 'year') {
      monthlyRecurringRevenue += Number(plan.annualPrice || 0) / 12;
    } else {
      monthlyRecurringRevenue += Number(plan.monthlyPrice || 0);
    }
  }

  return {
    totalCustomers,
    activeSubscriptions,
    pendingApprovals,
    activeTrials,
    expiredTrials,
    monthlyRecurringRevenue: Math.round(monthlyRecurringRevenue * 100) / 100,
    failedPayments,
    deviceActivations: activeDevices,
    platformBreakdown,
    serverTime: now.toISOString(),
  };
}

export async function listCustomersAdmin(query: {
  search?: string;
  status?: string;
  page: number;
  limit: number;
}) {
  const filter: Record<string, unknown> = { accountStatus: { $ne: 'deleted' } };
  if (query.status && query.status !== 'all') {
    filter.accountStatus = query.status;
  }
  if (query.search) {
    const regex = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    Customer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit).lean().exec(),
    Customer.countDocuments(filter),
  ]);

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getCustomerDetailAdmin(customerId: string) {
  const cid = new mongoose.Types.ObjectId(customerId);
  const [customer, trial, subscriptions, devices, payments] = await Promise.all([
    Customer.findById(cid).lean().exec(),
    Trial.findOne({ customerId: cid }).lean().exec(),
    Subscription.find({ customerId: cid }).populate('planId', 'code name').sort({ createdAt: -1 }).lean().exec(),
    Device.find({ customerId: cid }).sort({ createdAt: -1 }).lean().exec(),
    Payment.find({ customerId: cid }).sort({ createdAt: -1 }).limit(50).lean().exec(),
  ]);

  if (!customer) throw ApiError.notFound('Customer not found');
  return { customer, trial, subscriptions, devices, payments };
}

export async function updateCustomerAccountStatusAdmin(input: {
  administratorId: string;
  customerId: string;
  accountStatus: 'active' | 'suspended';
  reason: string;
  correlationId?: string;
  ipAddress?: string;
}) {
  if (input.administratorId === input.customerId && input.accountStatus === 'suspended') {
    throw ApiError.badRequest('Administrators cannot suspend their own account');
  }

  const customer = await Customer.findById(input.customerId);
  if (!customer) throw ApiError.notFound('Customer not found');

  customer.accountStatus = input.accountStatus;
  if (input.accountStatus === 'suspended') {
    customer.suspensionReason = input.reason.trim();
    customer.suspendedAt = new Date();
  } else {
    customer.suspensionReason = undefined;
    customer.suspendedAt = undefined;
  }
  await customer.save();

  if (input.accountStatus === 'suspended') {
    await RefreshSession.updateMany(
      { customerId: customer._id, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } }
    );
  }

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    customerId: customer._id,
    action: input.accountStatus === 'suspended' ? 'ADMIN_CUSTOMER_SUSPENDED' : 'ADMIN_CUSTOMER_RESTORED',
    entityType: 'Customer',
    entityId: String(customer._id),
    reason: input.reason,
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return customer;
}

export async function listPlansAdmin() {
  return Plan.find().sort({ monthlyPrice: 1 }).lean().exec();
}

export async function createPlanAdmin(input: {
  administratorId: string;
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  annualPrice: number;
  currency: string;
  billingInterval: 'month' | 'year' | 'trial';
  features: {
    maxInvoices: number;
    advancedReports: boolean;
    customTemplates: boolean;
    multipleUsers: boolean;
    maxDevices: number;
  };
  isActive: boolean;
  reason?: string;
  correlationId?: string;
}) {
  const existing = await Plan.findOne({ code: input.code.toLowerCase() });
  if (existing) throw ApiError.conflict(`Plan code "${input.code}" already exists`);

  const plan = await Plan.create({
    code: input.code.toLowerCase(),
    name: input.name,
    description: input.description,
    monthlyPrice: input.monthlyPrice,
    annualPrice: input.annualPrice,
    currency: input.currency,
    billingInterval: input.billingInterval,
    features: input.features,
    isActive: input.isActive,
    version: 1,
  });

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    action: 'ADMIN_PLAN_CREATED',
    entityType: 'Plan',
    entityId: String(plan._id),
    reason: input.reason || 'Created new licensing plan',
    metadata: { code: plan.code, monthlyPrice: plan.monthlyPrice, annualPrice: plan.annualPrice },
    correlationId: input.correlationId,
  });

  return plan;
}

export async function updatePlanAdmin(input: {
  administratorId: string;
  planId: string;
  updates: Partial<{
    name: string;
    description: string;
    monthlyPrice: number;
    annualPrice: number;
    isActive: boolean;
    features: {
      maxInvoices: number;
      advancedReports: boolean;
      customTemplates: boolean;
      multipleUsers: boolean;
      maxDevices: number;
    };
  }>;
  reason: string;
  correlationId?: string;
}) {
  const plan = await Plan.findById(input.planId);
  if (!plan) throw ApiError.notFound('Plan not found');

  if (input.updates.name !== undefined) plan.name = input.updates.name;
  if (input.updates.description !== undefined) plan.description = input.updates.description;
  if (input.updates.monthlyPrice !== undefined) plan.monthlyPrice = input.updates.monthlyPrice;
  if (input.updates.annualPrice !== undefined) plan.annualPrice = input.updates.annualPrice;
  if (input.updates.isActive !== undefined) plan.isActive = input.updates.isActive;
  if (input.updates.features !== undefined) {
    plan.features = input.updates.features;
    plan.version += 1;
  }

  await plan.save();

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    action: 'ADMIN_PLAN_UPDATED',
    entityType: 'Plan',
    entityId: String(plan._id),
    reason: input.reason,
    metadata: { updates: input.updates, version: plan.version },
    correlationId: input.correlationId,
  });

  return plan;
}

export async function listTrialsAdmin(page = 1, limit = 50) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Trial.find()
      .populate('customerId', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    Trial.countDocuments(),
  ]);
  return {
    items,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function extendTrialAdmin(input: {
  administratorId: string;
  trialId: string;
  extraDays: number;
  reason: string;
  correlationId?: string;
}) {
  const trial = await Trial.findById(input.trialId);
  if (!trial) throw ApiError.notFound('Trial not found');

  const now = new Date();
  const baseMs = Math.max(now.getTime(), trial.expiresAt.getTime());
  const nextExpiry = new Date(baseMs + input.extraDays * 86_400_000);

  trial.expiresAt = nextExpiry;
  trial.durationDays += input.extraDays;
  if (trial.status === 'expired') trial.status = 'active';
  await trial.save();

  await Subscription.updateMany(
    { customerId: trial.customerId, billingInterval: 'trial' },
    { $set: { status: 'trialing', paidThroughAt: nextExpiry } }
  );

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    customerId: trial.customerId,
    action: 'ADMIN_TRIAL_EXTENDED',
    entityType: 'Trial',
    entityId: String(trial._id),
    reason: input.reason,
    metadata: { extraDays: input.extraDays, expiresAt: nextExpiry.toISOString() },
    correlationId: input.correlationId,
  });

  return trial;
}

export async function revokeTrialAdmin(input: {
  administratorId: string;
  trialId: string;
  reason: string;
  correlationId?: string;
}) {
  const trial = await Trial.findById(input.trialId);
  if (!trial) throw ApiError.notFound('Trial not found');

  const now = new Date();
  trial.status = 'revoked';
  trial.revokedAt = now;
  trial.revocationReason = input.reason;
  await trial.save();

  await Subscription.updateMany(
    { customerId: trial.customerId, billingInterval: 'trial', status: 'trialing' },
    { $set: { status: 'expired', paidThroughAt: now } }
  );
  await License.updateMany(
    { customerId: trial.customerId, revocationStatus: 'active' },
    { $set: { revocationStatus: 'revoked', revokedAt: now, revocationReason: input.reason } }
  );

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    customerId: trial.customerId,
    action: 'ADMIN_TRIAL_REVOKED',
    entityType: 'Trial',
    entityId: String(trial._id),
    reason: input.reason,
    correlationId: input.correlationId,
  });

  return trial;
}

export async function updateGlobalSettingsAdmin(input: {
  administratorId: string;
  updates: Partial<{
    defaultTrialDays: number;
    defaultMaxDevices: number;
    maxTrialsPerInstallation: number;
    maxOfflineLeaseDays: number;
    onlineRevalidationHours: number;
    razorpayEnabled: boolean;
  }>;
  reason: string;
  correlationId?: string;
}) {
  const settings = await LicensingSettings.findOneAndUpdate(
    { key: 'global' },
    { $set: input.updates },
    { new: true, upsert: true, runValidators: true }
  );

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    action: 'ADMIN_SETTINGS_UPDATED',
    entityType: 'LicensingSettings',
    entityId: 'global',
    reason: input.reason,
    metadata: input.updates,
    correlationId: input.correlationId,
  });

  return settings;
}

export async function listDevicesAdmin(page = 1, limit = 50, platform?: string) {
  const filter: Record<string, unknown> = {};
  if (platform) filter.platform = platform;
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Device.find(filter)
      .populate('customerId', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    Device.countDocuments(filter),
  ]);
  return {
    items,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function setDeviceStatusAdmin(input: {
  administratorId: string;
  deviceObjectId: string;
  status: 'deactivated' | 'revoked';
  reason: string;
  correlationId?: string;
}) {
  const device = await Device.findById(input.deviceObjectId);
  if (!device) throw ApiError.notFound('Device not found');

  const now = new Date();
  device.status = input.status;
  if (input.status === 'revoked') {
    device.revokedAt = now;
    device.revocationReason = input.reason;
  }
  await device.save();

  const licRes = await License.updateMany(
    { deviceId: device._id, revocationStatus: 'active' },
    { $set: { revocationStatus: 'revoked', revokedAt: now, revocationReason: input.reason } }
  );

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    customerId: device.customerId,
    action: input.status === 'revoked' ? 'ADMIN_DEVICE_REVOKED' : 'ADMIN_DEVICE_DEACTIVATED',
    entityType: 'Device',
    entityId: String(device._id),
    reason: input.reason,
    metadata: { deviceId: device.deviceId, revokedLicenses: licRes.modifiedCount },
    correlationId: input.correlationId,
  });

  return { device, revokedLicenses: licRes.modifiedCount };
}

export async function listLicensesAdmin(page = 1, limit = 50) {
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    License.find()
      .populate('customerId', 'name email')
      .populate('deviceId', 'deviceId platform architecture')
      .populate('planId', 'code name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    License.countDocuments(),
  ]);
  return {
    items,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function revokeLicenseAdmin(input: {
  administratorId: string;
  licenseObjectId: string;
  reason: string;
  correlationId?: string;
}) {
  const lic = await License.findById(input.licenseObjectId);
  if (!lic) throw ApiError.notFound('License not found');

  lic.revocationStatus = 'revoked';
  lic.revokedAt = new Date();
  lic.revocationReason = input.reason;
  await lic.save();

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    customerId: lic.customerId,
    action: 'ADMIN_LICENSE_REVOKED',
    entityType: 'License',
    entityId: lic.licenseId,
    reason: input.reason,
    correlationId: input.correlationId,
  });

  return lic;
}

export async function reissueOrRenewLicenseAdmin(input: {
  administratorId: string;
  licenseObjectId: string;
  extendDays?: number;
  reason: string;
  correlationId?: string;
}) {
  const lic = await License.findById(input.licenseObjectId);
  if (!lic) throw ApiError.notFound('License not found');

  const [device, subscription, plan] = await Promise.all([
    Device.findById(lic.deviceId),
    Subscription.findById(lic.subscriptionId),
    Plan.findById(lic.planId),
  ]);

  if (!device || device.status !== 'active') {
    throw ApiError.badRequest('Bound device is missing or inactive');
  }
  if (!subscription || !plan) {
    throw ApiError.badRequest('Subscription or plan record missing');
  }

  if (input.extendDays && input.extendDays > 0) {
    const baseMs = Math.max(Date.now(), subscription.paidThroughAt.getTime());
    subscription.paidThroughAt = new Date(baseMs + input.extendDays * 86_400_000);
    if (subscription.status === 'expired') subscription.status = 'active';
    await subscription.save();
  }

  const envelope = await issueSignedLicense({
    customerId: String(lic.customerId),
    device,
    subscription,
    plan,
    supersedeExistingForDevice: true,
  });

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    customerId: lic.customerId,
    action: input.extendDays ? 'ADMIN_LICENSE_RENEWED' : 'ADMIN_LICENSE_REISSUED',
    entityType: 'License',
    entityId: envelope.payload.licenseId,
    reason: input.reason,
    metadata: { replacedLicenseId: lic.licenseId, extendDays: input.extendDays ?? 0 },
    correlationId: input.correlationId,
  });

  return envelope;
}

export async function listSubscriptionsAdmin(page = 1, limit = 50) {
  const skip = (page - 1) * limit;
  const [pendingItems, otherItems, total] = await Promise.all([
    page === 1
      ? Subscription.find({ status: 'pending_approval' })
          .populate('customerId', 'name email')
          .populate('planId', 'code name')
          .sort({ createdAt: -1 })
          .lean()
          .exec()
      : Promise.resolve([]),
    Subscription.find(page === 1 ? { status: { $ne: 'pending_approval' } } : {})
      .populate('customerId', 'name email')
      .populate('planId', 'code name')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    Subscription.countDocuments(),
  ]);
  const items = page === 1 ? [...pendingItems, ...otherItems] : otherItems;
  return {
    items,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function manageSubscriptionAdmin(input: {
  administratorId: string;
  subscriptionId: string;
  action: 'upgrade' | 'downgrade' | 'cancel' | 'suspend' | 'reactivate';
  planCode?: string;
  reason: string;
  correlationId?: string;
}) {
  return withTransaction(async (session) => {
    const sub = await Subscription.findById(input.subscriptionId).session(session);
    if (!sub) throw ApiError.notFound('Subscription not found');

    const now = new Date();
    if (input.action === 'upgrade' || input.action === 'downgrade') {
      if (!input.planCode) throw ApiError.badRequest('planCode is required');
      const targetPlan = await Plan.findOne({ code: input.planCode.toLowerCase() }).session(session);
      if (!targetPlan) throw ApiError.notFound('Target plan not found');
      sub.planId = targetPlan._id as any;
      if (sub.status === 'expired' || sub.status === 'suspended') {
        sub.status = 'active';
      }
      if (sub.paidThroughAt <= now) {
        sub.paidThroughAt = new Date(now.getTime() + 30 * 86_400_000);
      }
    } else if (input.action === 'cancel') {
      sub.autoRenew = false;
      sub.cancelledAt = now;
      sub.status = sub.paidThroughAt > now ? 'cancelled' : 'expired';
    } else if (input.action === 'suspend') {
      sub.status = 'suspended';
      await License.updateMany(
        { subscriptionId: sub._id, revocationStatus: 'active' },
        { $set: { revocationStatus: 'revoked', revokedAt: now, revocationReason: input.reason } },
        { session }
      );
    } else if (input.action === 'reactivate') {
      sub.status = 'active';
      if (sub.paidThroughAt <= now) {
        sub.paidThroughAt = new Date(now.getTime() + 30 * 86_400_000);
      }
    }

    await sub.save({ session });

    await AuditLog.create(
      [
        {
          administratorId: new mongoose.Types.ObjectId(input.administratorId),
          customerId: sub.customerId,
          action: `ADMIN_SUBSCRIPTION_${input.action.toUpperCase()}`,
          entityType: 'Subscription',
          entityId: String(sub._id),
          reason: input.reason,
          metadata: { planCode: input.planCode, status: sub.status },
          correlationId: input.correlationId,
        },
      ],
      { session }
    );

    return sub;
  });
}

export async function approvePendingSubscriptionAdmin(input: {
  administratorId: string;
  subscriptionId: string;
  durationDays?: number;
  reason: string;
  correlationId?: string;
}) {
  return withTransaction(async (session) => {
    const pending = await Subscription.findById(input.subscriptionId).session(session);
    if (!pending) throw ApiError.notFound('Subscription request not found');
    if (pending.status !== 'pending_approval') {
      throw ApiError.badRequest('Subscription is not pending admin approval');
    }

    const plan = await Plan.findById(pending.planId).session(session);
    if (!plan) throw ApiError.notFound('Plan not found');

    const now = new Date();
    const days =
      input.durationDays && input.durationDays > 0
        ? input.durationDays
        : pending.billingInterval === 'year'
        ? 365
        : 30;
    const paidThroughAt = new Date(now.getTime() + days * 86_400_000);

    // Expire prior active/trialing subscriptions for this customer and convert active trial
    await Subscription.updateMany(
      {
        customerId: pending.customerId,
        _id: { $ne: pending._id },
        status: { $in: ['trialing', 'active', 'past_due', 'cancelled'] },
      },
      { $set: { status: 'expired' } },
      { session }
    );
    await Trial.updateOne(
      { customerId: pending.customerId, status: 'active' },
      { $set: { status: 'converted' } },
      { session }
    );
    await Customer.updateOne(
      { _id: pending.customerId, accountStatus: { $in: ['pending_verification', 'active'] } },
      { $set: { emailVerified: true, accountStatus: 'active' } },
      { session }
    );

    pending.status = 'active';
    pending.paymentProvider = 'manual';
    pending.startsAt = now;
    pending.paidThroughAt = paidThroughAt;
    pending.nextBillingAt = paidThroughAt;
    pending.autoRenew = false;
    await pending.save({ session });

    const activeDevices = await Device.find({
      customerId: pending.customerId,
      status: 'active',
    }).session(session);

    let issuedLicensesCount = 0;
    for (const dev of activeDevices) {
      await issueSignedLicense(
        {
          customerId: String(pending.customerId),
          device: dev,
          subscription: pending,
          plan,
          supersedeExistingForDevice: true,
        },
        session
      );
      issuedLicensesCount += 1;
    }

    await AuditLog.create(
      [
        {
          administratorId: new mongoose.Types.ObjectId(input.administratorId),
          customerId: pending.customerId,
          action: 'ADMIN_SUBSCRIPTION_APPROVED',
          entityType: 'Subscription',
          entityId: String(pending._id),
          reason: input.reason,
          metadata: {
            planCode: plan.code,
            days,
            paidThroughAt: paidThroughAt.toISOString(),
            issuedLicensesCount,
          },
          correlationId: input.correlationId,
        },
      ],
      { session }
    );

    return { subscription: pending, issuedLicensesCount };
  });
}

export async function rejectPendingSubscriptionAdmin(input: {
  administratorId: string;
  subscriptionId: string;
  reason: string;
  correlationId?: string;
}) {
  const pending = await Subscription.findById(input.subscriptionId);
  if (!pending) throw ApiError.notFound('Subscription request not found');
  if (pending.status !== 'pending_approval') {
    throw ApiError.badRequest('Subscription is not pending admin approval');
  }

  pending.status = 'rejected';
  await pending.save();

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    customerId: pending.customerId,
    action: 'ADMIN_SUBSCRIPTION_REJECTED',
    entityType: 'Subscription',
    entityId: String(pending._id),
    reason: input.reason,
    correlationId: input.correlationId,
  });

  return pending;
}

export async function grantCustomerPlanAdmin(input: {
  administratorId: string;
  customerId: string;
  planCode: string;
  billingInterval: 'month' | 'year';
  durationDays?: number;
  reason: string;
  correlationId?: string;
}) {
  const cid = new mongoose.Types.ObjectId(input.customerId);
  const customer = await Customer.findById(cid);
  if (!customer) throw ApiError.notFound('Customer not found');

  const plan = await Plan.findOne({ code: input.planCode.trim().toLowerCase(), isActive: true });
  if (!plan || plan.code === 'trial') {
    throw ApiError.badRequest('Selected plan is invalid or inactive');
  }

  const now = new Date();
  const days =
    input.durationDays && input.durationDays > 0
      ? input.durationDays
      : input.billingInterval === 'year'
      ? 365
      : 30;
  const paidThroughAt = new Date(now.getTime() + days * 86_400_000);

  return withTransaction(async (session) => {
    await Subscription.updateMany(
      {
        customerId: cid,
        status: { $in: ['trialing', 'active', 'past_due', 'cancelled', 'pending_approval'] },
      },
      { $set: { status: 'expired' } },
      { session }
    );
    await Trial.updateOne(
      { customerId: cid, status: 'active' },
      { $set: { status: 'converted' } },
      { session }
    );
    await Customer.updateOne(
      { _id: cid, accountStatus: { $in: ['pending_verification', 'active'] } },
      { $set: { emailVerified: true, accountStatus: 'active' } },
      { session }
    );

    const [created] = await Subscription.create(
      [
        {
          customerId: cid,
          planId: plan._id,
          status: 'active',
          startsAt: now,
          paidThroughAt,
          nextBillingAt: paidThroughAt,
          autoRenew: false,
          paymentProvider: 'manual',
          billingInterval: input.billingInterval,
        },
      ],
      { session }
    );

    const activeDevices = await Device.find({ customerId: cid, status: 'active' }).session(session);
    let issuedLicensesCount = 0;
    for (const dev of activeDevices) {
      await issueSignedLicense(
        {
          customerId: input.customerId,
          device: dev,
          subscription: created!,
          plan,
          supersedeExistingForDevice: true,
        },
        session
      );
      issuedLicensesCount += 1;
    }

    await AuditLog.create(
      [
        {
          administratorId: new mongoose.Types.ObjectId(input.administratorId),
          customerId: cid,
          action: 'ADMIN_CUSTOMER_PLAN_GRANTED',
          entityType: 'Subscription',
          entityId: String(created!._id),
          reason: input.reason,
          metadata: {
            planCode: plan.code,
            billingInterval: input.billingInterval,
            days,
            paidThroughAt: paidThroughAt.toISOString(),
            issuedLicensesCount,
          },
          correlationId: input.correlationId,
        },
      ],
      { session }
    );

    return { subscription: created!, plan, issuedLicensesCount };
  });
}

export async function listPaymentsAdmin(page = 1, limit = 50, status?: string) {
  const filter: Record<string, unknown> = {};
  if (status && status !== 'all') filter.status = status;
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    Payment.find(filter)
      .populate('customerId', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    Payment.countDocuments(filter),
  ]);
  return {
    items,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function listAuditLogsAdmin(page = 1, limit = 50, action?: string) {
  const filter: Record<string, unknown> = {};
  if (action) filter.action = new RegExp(action.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const skip = (page - 1) * limit;
  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('administratorId', 'name email')
      .populate('customerId', 'name email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
      .exec(),
    AuditLog.countDocuments(filter),
  ]);
  return {
    items,
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export async function verifyCustomerAdmin(input: {
  administratorId: string;
  customerId: string;
  reason?: string;
  correlationId?: string;
}) {
  const customer = await Customer.findById(input.customerId);
  if (!customer) throw ApiError.notFound('Customer not found');
  if (customer.accountStatus === 'suspended' || customer.accountStatus === 'deleted') {
    throw ApiError.badRequest(`Cannot verify a ${customer.accountStatus} account`);
  }

  customer.emailVerified = true;
  if (customer.accountStatus === 'pending_verification') {
    customer.accountStatus = 'active';
  }
  await customer.save();

  await AuditLog.create({
    actorType: 'admin',
    administratorId: input.administratorId,
    customerId: customer._id,
    action: 'admin.customer.verified',
    targetType: 'customer',
    targetId: customer.id,
    reason: input.reason || 'Manually verified by Super Admin',
    correlationId: input.correlationId,
  });

  return customer;
}

export async function deleteCustomerAdmin(input: {
  administratorId: string;
  customerId: string;
  reason?: string;
  correlationId?: string;
  ipAddress?: string;
}) {
  if (input.administratorId === input.customerId) {
    throw ApiError.badRequest('Administrators cannot delete their own account');
  }

  const customer = await Customer.findById(input.customerId);
  if (!customer) throw ApiError.notFound('Customer not found');
  if (customer.role === 'super_admin' || customer.role === 'admin') {
    throw ApiError.badRequest('Administrator accounts cannot be deleted from this endpoint');
  }

  const cid = customer._id;
  const email = customer.email;

  await Promise.all([
    RefreshSession.deleteMany({ customerId: cid }),
    PasswordResetOtp.deleteMany({ $or: [{ customerId: cid }, { email }] }),
    License.deleteMany({ customerId: cid }),
    Device.deleteMany({ customerId: cid }),
    Trial.deleteMany({ customerId: cid }),
    Subscription.deleteMany({ customerId: cid }),
    Payment.deleteMany({ customerId: cid }),
  ]);

  await Customer.deleteOne({ _id: cid });

  await AuditLog.create({
    administratorId: new mongoose.Types.ObjectId(input.administratorId),
    action: 'ADMIN_CUSTOMER_DELETED',
    entityType: 'Customer',
    entityId: String(cid),
    reason: input.reason?.trim() || 'Customer account permanently deleted by administrator',
    metadata: { deletedEmail: email, deletedName: customer.name },
    correlationId: input.correlationId,
    ipAddress: input.ipAddress,
  });

  return { deletedCustomerId: String(cid), deletedEmail: email };
}

