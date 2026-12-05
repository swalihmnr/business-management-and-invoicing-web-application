import type { Request, Response } from 'express';
import { ApiResponse } from '../../utils/ApiResponse';
import { getGlobalSettings } from '../../models/LicensingSettings';
import * as adminService from '../../services/admin.service';

export async function overviewController(_req: Request, res: Response) {
  const data = await adminService.getAdminOverview();
  res.json(ApiResponse.success('Admin dashboard overview', data));
}

export async function listCustomersController(req: Request, res: Response) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '25'), 10) || 25));
  const search = req.query.search ? String(req.query.search) : undefined;
  const status = req.query.status ? String(req.query.status) : undefined;
  const result = await adminService.listCustomersAdmin({ page, limit, search, status });
  res.json(ApiResponse.success('Customers', result.items, result.meta));
}

export async function getCustomerDetailController(req: Request, res: Response) {
  const data = await adminService.getCustomerDetailAdmin(String(req.params.id));
  res.json(ApiResponse.success('Customer detail', data));
}

export async function updateCustomerStatusController(req: Request, res: Response) {
  const customer = await adminService.updateCustomerAccountStatusAdmin({
    administratorId: req.customer!.id,
    customerId: String(req.params.id),
    accountStatus: req.body.accountStatus,
    reason: req.body.reason,
    correlationId: req.correlationId,
    ipAddress: req.ip,
  });
  res.json(ApiResponse.success('Customer status updated', customer));
}

export async function deleteCustomerController(req: Request, res: Response) {
  const rawReason =
    typeof req.body?.reason === 'string'
      ? req.body.reason
      : typeof req.query?.reason === 'string'
        ? req.query.reason
        : undefined;
  const result = await adminService.deleteCustomerAdmin({
    administratorId: req.customer!.id,
    customerId: String(req.params.id),
    reason: rawReason,
    correlationId: req.correlationId,
    ipAddress: req.ip,
  });
  res.json(ApiResponse.success('Customer deleted permanently', result));
}

export async function listPlansController(_req: Request, res: Response) {
  const plans = await adminService.listPlansAdmin();
  res.json(ApiResponse.success('Plans', plans));
}

export async function createPlanController(req: Request, res: Response) {
  const plan = await adminService.createPlanAdmin({
    administratorId: req.customer!.id,
    ...req.body,
    correlationId: req.correlationId,
  });
  res.status(201).json(ApiResponse.success('Plan created', plan));
}

export async function updatePlanController(req: Request, res: Response) {
  const { reason, ...updates } = req.body;
  const plan = await adminService.updatePlanAdmin({
    administratorId: req.customer!.id,
    planId: String(req.params.id),
    updates,
    reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Plan updated', plan));
}

export async function listTrialsController(req: Request, res: Response) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const result = await adminService.listTrialsAdmin(page, limit);
  res.json(ApiResponse.success('Trials', result.items, result.meta));
}

export async function extendTrialController(req: Request, res: Response) {
  const trial = await adminService.extendTrialAdmin({
    administratorId: req.customer!.id,
    trialId: String(req.params.id),
    extraDays: req.body.extraDays,
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Trial extended', trial));
}

export async function revokeTrialController(req: Request, res: Response) {
  const trial = await adminService.revokeTrialAdmin({
    administratorId: req.customer!.id,
    trialId: String(req.params.id),
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Trial revoked', trial));
}

export async function getSettingsController(_req: Request, res: Response) {
  const settings = await getGlobalSettings();
  res.json(ApiResponse.success('Global settings', settings));
}

export async function updateSettingsController(req: Request, res: Response) {
  const { reason, ...updates } = req.body;
  const settings = await adminService.updateGlobalSettingsAdmin({
    administratorId: req.customer!.id,
    updates,
    reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Settings updated', settings));
}

export async function listDevicesController(req: Request, res: Response) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const platform = req.query.platform ? String(req.query.platform) : undefined;
  const result = await adminService.listDevicesAdmin(page, limit, platform);
  res.json(ApiResponse.success('Devices', result.items, result.meta));
}

export async function deactivateDeviceAdminController(req: Request, res: Response) {
  const result = await adminService.setDeviceStatusAdmin({
    administratorId: req.customer!.id,
    deviceObjectId: String(req.params.id),
    status: 'deactivated',
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Device deactivated', result));
}

export async function revokeDeviceAdminController(req: Request, res: Response) {
  const result = await adminService.setDeviceStatusAdmin({
    administratorId: req.customer!.id,
    deviceObjectId: String(req.params.id),
    status: 'revoked',
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Device revoked', result));
}

export async function listLicensesController(req: Request, res: Response) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const result = await adminService.listLicensesAdmin(page, limit);
  res.json(ApiResponse.success('Licenses', result.items, result.meta));
}

export async function revokeLicenseController(req: Request, res: Response) {
  const lic = await adminService.revokeLicenseAdmin({
    administratorId: req.customer!.id,
    licenseObjectId: String(req.params.id),
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('License revoked', lic));
}

export async function renewLicenseController(req: Request, res: Response) {
  const envelope = await adminService.reissueOrRenewLicenseAdmin({
    administratorId: req.customer!.id,
    licenseObjectId: String(req.params.id),
    extendDays: req.body.extendDays,
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('License issued', envelope));
}

export async function listSubscriptionsController(req: Request, res: Response) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const result = await adminService.listSubscriptionsAdmin(page, limit);
  res.json(ApiResponse.success('Subscriptions', result.items, result.meta));
}

export async function manageSubscriptionController(req: Request, res: Response) {
  const sub = await adminService.manageSubscriptionAdmin({
    administratorId: req.customer!.id,
    subscriptionId: String(req.params.id),
    action: req.body.action,
    planCode: req.body.planCode,
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Subscription updated', sub));
}

export async function approveSubscriptionController(req: Request, res: Response) {
  const result = await adminService.approvePendingSubscriptionAdmin({
    administratorId: req.customer!.id,
    subscriptionId: String(req.params.id),
    durationDays: req.body.durationDays,
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Subscription approved and license issued', result));
}

export async function rejectSubscriptionController(req: Request, res: Response) {
  const sub = await adminService.rejectPendingSubscriptionAdmin({
    administratorId: req.customer!.id,
    subscriptionId: String(req.params.id),
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Subscription request rejected', sub));
}

export async function grantCustomerPlanController(req: Request, res: Response) {
  const result = await adminService.grantCustomerPlanAdmin({
    administratorId: req.customer!.id,
    customerId: String(req.params.id),
    planCode: req.body.planCode,
    billingInterval: req.body.billingInterval,
    durationDays: req.body.durationDays,
    reason: req.body.reason,
    correlationId: req.correlationId,
  });
  res.status(201).json(ApiResponse.success('Plan approved and activated for customer', result));
}

export async function verifyCustomerController(req: Request, res: Response) {
  const customer = await adminService.verifyCustomerAdmin({
    administratorId: req.customer!.id,
    customerId: String(req.params.id),
    reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
    correlationId: req.correlationId,
  });
  res.json(ApiResponse.success('Customer email verified & activated', customer));
}

export async function listPaymentsController(req: Request, res: Response) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const status = req.query.status ? String(req.query.status) : undefined;
  const result = await adminService.listPaymentsAdmin(page, limit, status);
  res.json(ApiResponse.success('Payments', result.items, result.meta));
}

export async function listAuditLogsController(req: Request, res: Response) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const action = req.query.action ? String(req.query.action) : undefined;
  const result = await adminService.listAuditLogsAdmin(page, limit, action);
  res.json(ApiResponse.success('Audit logs', result.items, result.meta));
}

