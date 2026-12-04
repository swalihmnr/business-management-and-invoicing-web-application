import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware';
import { requireBusiness } from '../../middleware/business.middleware';
import { requirePermission } from '../../middleware/rbac.middleware';
import { requireEntitlementFeature } from '../../middleware/entitlement.middleware';
import { validate } from '../../middleware/validate.middleware';
import { reportDateSchema } from './reports.schema';
import * as controller from './reports.controller';

const router = Router();

// Enforce authentication, business membership, and RBAC on all report endpoints
router.use(authenticate, requireBusiness, requirePermission('reports.view'));

// 1. Sales Summary & Trends (available on all plans)
router.get('/sales', validate(reportDateSchema, 'query'), controller.getSalesReport);

// Advanced financial & inventory reports (Pro / Business / Trial plans when licensing enforced)
const requireAdvancedReports = requireEntitlementFeature('advancedReports');

// 2. Profit & Margins
router.get('/profit', requireAdvancedReports, validate(reportDateSchema, 'query'), controller.getProfitReport);

// 3. Product Sales & Performance
router.get('/products', requireAdvancedReports, validate(reportDateSchema, 'query'), controller.getProductReport);

// 4. Category Breakdown
router.get('/categories', requireAdvancedReports, validate(reportDateSchema, 'query'), controller.getCategoryReport);

// 5. Customer Revenue & Outstanding
router.get('/customers', requireAdvancedReports, validate(reportDateSchema, 'query'), controller.getCustomerReport);

// 6. Receivables & AR Aging
router.get('/receivables', requireAdvancedReports, validate(reportDateSchema, 'query'), controller.getReceivablesReport);

// 7. Payment Collections & Trends
router.get('/payments', requireAdvancedReports, validate(reportDateSchema, 'query'), controller.getPaymentReport);

// 8. Inventory Valuation & Fast/Slow Movers
router.get('/inventory', requireAdvancedReports, controller.getInventoryReport);

export default router;
