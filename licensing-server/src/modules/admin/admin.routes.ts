import { Router } from 'express';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate } from '../../middleware/authentication';
import { requireRole } from '../../middleware/authorization';
import { validate } from '../../middleware/validation';
import * as ctrl from './admin.controller';
import * as schemas from './admin.schema';

const router = Router();

// Strictly restricted to Vendor Admin / Super Admin roles — never accessible to customers
router.use(authenticate, requireRole('admin', 'super_admin'));

router.get('/overview', asyncHandler(ctrl.overviewController));

// Customers
router.get('/customers', asyncHandler(ctrl.listCustomersController));
router.get('/customers/:id', asyncHandler(ctrl.getCustomerDetailController));
router.patch(
  '/customers/:id/status',
  validate(schemas.updateCustomerStatusSchema),
  asyncHandler(ctrl.updateCustomerStatusController)
);
router.delete('/customers/:id', asyncHandler(ctrl.deleteCustomerController));
router.post(
  '/customers/:id/approve-plan',
  validate(schemas.grantCustomerPlanSchema),
  asyncHandler(ctrl.grantCustomerPlanController)
);
router.post('/customers/:id/verify', asyncHandler(ctrl.verifyCustomerController));

// Plans
router.get('/plans', asyncHandler(ctrl.listPlansController));
router.post('/plans', validate(schemas.createPlanSchema), asyncHandler(ctrl.createPlanController));
router.patch('/plans/:id', validate(schemas.updatePlanSchema), asyncHandler(ctrl.updatePlanController));

// Trials & Settings
router.get('/trials', asyncHandler(ctrl.listTrialsController));
router.patch('/trials/:id/extend', validate(schemas.extendTrialSchema), asyncHandler(ctrl.extendTrialController));
router.post('/trials/:id/revoke', validate(schemas.reasonSchema), asyncHandler(ctrl.revokeTrialController));
router.get('/settings', asyncHandler(ctrl.getSettingsController));
router.patch('/settings', validate(schemas.updateGlobalSettingsSchema), asyncHandler(ctrl.updateSettingsController));

// Devices
router.get('/devices', asyncHandler(ctrl.listDevicesController));
router.post('/devices/:id/deactivate', validate(schemas.reasonSchema), asyncHandler(ctrl.deactivateDeviceAdminController));
router.post('/devices/:id/revoke', validate(schemas.reasonSchema), asyncHandler(ctrl.revokeDeviceAdminController));

// Licenses
router.get('/licenses', asyncHandler(ctrl.listLicensesController));
router.post('/licenses/:id/revoke', validate(schemas.reasonSchema), asyncHandler(ctrl.revokeLicenseController));
router.post('/licenses/:id/renew', validate(schemas.renewLicenseSchema), asyncHandler(ctrl.renewLicenseController));

// Subscriptions
router.get('/subscriptions', asyncHandler(ctrl.listSubscriptionsController));
router.post('/subscriptions/:id/manage', validate(schemas.manageSubscriptionSchema), asyncHandler(ctrl.manageSubscriptionController));
router.post('/subscriptions/:id/approve', validate(schemas.approveSubscriptionSchema), asyncHandler(ctrl.approveSubscriptionController));
router.post('/subscriptions/:id/reject', validate(schemas.reasonSchema), asyncHandler(ctrl.rejectSubscriptionController));

// Payments & Audit Logs
router.get('/payments', asyncHandler(ctrl.listPaymentsController));
router.get('/audit-logs', asyncHandler(ctrl.listAuditLogsController));

export default router;

