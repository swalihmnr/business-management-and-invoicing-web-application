import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { validate } from '../../middleware/validate.middleware';
import { authenticate } from '../../middleware/auth.middleware';
import { requireBusiness } from '../../middleware/business.middleware';
import { hasPermission, requirePermission } from '../../middleware/rbac.middleware';
import { ApiError } from '../../utils/ApiError';
import { detectEntityTypeFromHeaders, parseFlexibleCsv } from '../../utils/csvTransfer';
import {
  analyzeAndPreviewImport,
  commitImport,
  exportBusinessData,
} from './data-transfer.service';

const router = Router();
router.use(authenticate, requireBusiness);

const importPayloadSchema = z.object({
  entityType: z.enum(['auto', 'products', 'customers', 'invoices']).default('auto'),
  csvText: z.string().min(1, 'CSV text is required').max(15_000_000, 'File exceeds 15 MB limit'),
  delimiter: z.enum(['auto', ';', ',', '\t']).default('auto'),
  columnMapping: z.record(z.string()).optional(),
  options: z
    .object({
      duplicateProductStrategy: z.enum(['smart', 'auto_suffix', 'update', 'skip']).optional(),
      duplicateCustomerStrategy: z.enum(['skip', 'update']).optional(),
      duplicateInvoiceStrategy: z.enum(['skip', 'auto_suffix']).optional(),
      defaultInvoiceStatus: z.enum(['PAID', 'ISSUED']).optional(),
      autoCreateCategories: z.boolean().optional(),
      autoCreateCustomers: z.boolean().optional(),
      updateInventoryCounter: z.boolean().optional(),
    })
    .optional(),
});

const exportQuerySchema = z.object({
  entityType: z.enum(['products', 'customers', 'categories', 'invoices', 'all']),
  format: z.enum(['csv', 'json']).default('csv'),
  csvPreset: z.enum(['bizinvoice_full', 'external_compatible']).default('bizinvoice_full'),
  delimiter: z.enum([';', ',', '\t']).optional(),
});

function resolveRequiredImportPermission(entityType: 'products' | 'customers' | 'invoices') {
  if (entityType === 'customers') return 'customers.create' as const;
  if (entityType === 'invoices') return 'sales.create' as const;
  return 'products.create' as const;
}

// POST /api/v1/data-transfer/import/preview
router.post(
  '/import/preview',
  validate(importPayloadSchema),
  asyncHandler(async (req, res) => {
    const preview = await analyzeAndPreviewImport(req.user!.businessId!, req.body);
    res.json(ApiResponse.success('Import preview generated', preview));
  })
);

// POST /api/v1/data-transfer/import/commit
router.post(
  '/import/commit',
  validate(importPayloadSchema),
  asyncHandler(async (req, res) => {
    let targetType = req.body.entityType;
    if (targetType === 'auto') {
      const parsed = parseFlexibleCsv(
        req.body.csvText,
        req.body.delimiter && req.body.delimiter !== 'auto' ? req.body.delimiter : undefined
      );
      targetType = detectEntityTypeFromHeaders(parsed.headers);
    }
    const perm = resolveRequiredImportPermission(targetType);
    if (!hasPermission(req.user!.role, perm)) {
      throw ApiError.forbidden(`Missing required permission: ${perm}`);
    }
    const result = await commitImport(req.user!.businessId!, req.user!.id, req, req.body);
    res.status(201).json(ApiResponse.success('Data imported successfully', result));
  })
);

// GET /api/v1/data-transfer/export
router.get(
  '/export',
  requirePermission('reports.export'),
  validate(exportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = req.query as any;
    const exported = await exportBusinessData(req.user!.businessId!, query);
    res.setHeader('Content-Type', exported.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.setHeader('X-Export-Filename', exported.filename);
    res.setHeader('X-Export-Count', String(exported.recordCount));
    res.send(exported.content);
  })
);

export default router;
