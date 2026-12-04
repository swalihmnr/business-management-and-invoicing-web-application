import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import prisma from '../../config/database';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiResponse } from '../../utils/ApiResponse';
import { validate } from '../../middleware/validate.middleware';
import { authenticate } from '../../middleware/auth.middleware';
import { requireBusiness } from '../../middleware/business.middleware';
import { requirePermission } from '../../middleware/rbac.middleware';
import { evaluateLocalLicenseEntitlement } from '../../services/entitlement.service';
import { auditLog } from '../../utils/auditLog';
import { meaningfulName, trimmedString, optionalTrimmedString, optionalEmail, optionalPhone } from '../../utils/validation';

const router = Router();
router.use(authenticate, requireBusiness);

const profileSchema = z.object({
  name: meaningfulName(2, 200, 'Business name'),
  tagline: optionalTrimmedString(300),
  addressLine1: optionalTrimmedString(300),
  addressLine2: optionalTrimmedString(300),
  city: optionalTrimmedString(100),
  state: optionalTrimmedString(100),
  pincode: optionalTrimmedString(20),
  country: optionalTrimmedString(100),
  phone: optionalPhone(),
  email: optionalEmail(),
  website: optionalTrimmedString(300),
  taxNumber: optionalTrimmedString(50),
  panNumber: optionalTrimmedString(20),
  currency: optionalTrimmedString(10),
  logoUrl: optionalTrimmedString(2000),
  invoicePrefix: trimmedString(1, 20, 'Invoice prefix').optional(),
  bankName: optionalTrimmedString(200),
  bankAccountName: optionalTrimmedString(200),
  bankAccountNo: optionalTrimmedString(50),
  bankIfsc: optionalTrimmedString(20),
  upiId: optionalTrimmedString(100),
  defaultTerms: optionalTrimmedString(2000),
  invoiceFieldSettings: z.record(z.any()).optional().nullable(),
});

const fieldVisibilityPairSchema = z.object({
  form: z.boolean(),
  print: z.boolean(),
});

const invoiceFieldSettingsSchema = z.object({
  customerName: fieldVisibilityPairSchema,
  customerPhone: fieldVisibilityPairSchema,
  customerGstin: fieldVisibilityPairSchema,
  billingAddress: fieldVisibilityPairSchema,
  shippingAddress: fieldVisibilityPairSchema,
  invoiceNumber: fieldVisibilityPairSchema,
  invoiceDate: fieldVisibilityPairSchema,
  dueDate: fieldVisibilityPairSchema,
  purchaseOrder: fieldVisibilityPairSchema,
  paymentMethod: fieldVisibilityPairSchema,
  salesperson: fieldVisibilityPairSchema,
  itemName: fieldVisibilityPairSchema,
  itemDescription: fieldVisibilityPairSchema,
  quantity: fieldVisibilityPairSchema,
  units: fieldVisibilityPairSchema,
  unitPrice: fieldVisibilityPairSchema,
  discount: fieldVisibilityPairSchema,
  taxPercent: fieldVisibilityPairSchema,
  taxAmount: fieldVisibilityPairSchema,
  subtotal: fieldVisibilityPairSchema,
  total: fieldVisibilityPairSchema,
  invoiceDiscount: fieldVisibilityPairSchema,
  shipment: fieldVisibilityPairSchema,
  stampDuty: fieldVisibilityPairSchema,
  message: fieldVisibilityPairSchema,
  additionalNotes: fieldVisibilityPairSchema,
  previousBalance: fieldVisibilityPairSchema,
});

// GET /business/profile
router.get('/profile', requirePermission('settings.view'), asyncHandler(async (req, res) => {
  const business = await prisma.business.findUnique({
    where: { userId: req.user!.id },
  });
  res.json(ApiResponse.success('Business profile', business));
}));

// GET /business/entitlements — invoice usage & verified license feature summary
router.get('/entitlements', asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const entitlement = evaluateLocalLicenseEntitlement();
  const invoiceCount = await prisma.invoice.count({
    where: { businessId, status: { not: 'CANCELLED' } },
  });

  res.json(ApiResponse.success('Entitlements', {
    ...entitlement,
    invoiceCount,
  }));
}));

// PUT /business/invoice-settings
router.put('/invoice-settings', requirePermission('settings.update'), validate(invoiceFieldSettingsSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const business = await prisma.business.update({
    where: { id: businessId },
    data: { invoiceFieldSettings: req.body as Prisma.InputJsonValue },
  });
  await auditLog({ userId: req.user!.id, businessId, action: 'BUSINESS_UPDATED', resourceType: 'Business', resourceId: businessId, metadata: { updated: 'invoiceFieldSettings' }, req });
  res.json(ApiResponse.success('Invoice field settings saved', business.invoiceFieldSettings));
}));

// PUT /business/profile
router.put('/profile', requirePermission('settings.update'), validate(profileSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const business = await prisma.business.update({
    where: { id: businessId },
    data: req.body,
  });
  await auditLog({ userId: req.user!.id, businessId, action: 'BUSINESS_UPDATED', resourceType: 'Business', resourceId: businessId, req });
  res.json(ApiResponse.success('Business profile updated', business));
}));

// GET /business/payments — all payments across all invoices
router.get('/payments', requirePermission('payments.view'), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const page = parseInt(String(req.query.page ?? '1'));
  const limit = parseInt(String(req.query.limit ?? '50'));
  const skip = (page - 1) * limit;
  const search = String(req.query.search ?? '');

  const where: any = { businessId };
  if (search) {
    where.OR = [
      { invoice: { invoiceNumber: { contains: search, mode: 'insensitive' } } },
      { invoice: { customer: { name: { contains: search, mode: 'insensitive' } } } },
      { referenceNumber: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [payments, total, summary] = await prisma.$transaction([
    prisma.payment.findMany({
      where,
      skip,
      take: limit,
      orderBy: { paymentDate: 'desc' },
      include: {
        invoice: {
          select: { invoiceNumber: true, totalAmount: true, customer: { select: { name: true } } },
        },
      },
    }),
    prisma.payment.count({ where }),
    prisma.payment.aggregate({ where: { businessId }, _sum: { amount: true } }),
  ]);

  const data = payments.map((p) => ({
    ...p,
    amount: Number(p.amount),
    invoiceNumber: p.invoice.invoiceNumber,
    customerName: p.invoice.customer.name,
    invoiceTotalAmount: Number(p.invoice.totalAmount),
  }));

  res.json(ApiResponse.success('Payments', {
    items: data,
    summary: { totalCollected: Number(summary._sum.amount ?? 0) },
  }, { page, limit, total, totalPages: Math.ceil(total / limit) }));
}));

// GET /business/dashboard — real-time KPI summary
router.get('/dashboard', asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;

  const [invoiceSummary, customerCount, productCount, lowStockCount, recentInvoices] = await prisma.$transaction([
    prisma.invoice.aggregate({
      where: { businessId, status: { not: 'CANCELLED' } },
      _sum: { totalAmount: true, amountPaid: true, amountDue: true },
      _count: true,
    }),
    prisma.customer.count({ where: { businessId, deletedAt: null, isActive: true } }),
    prisma.product.count({ where: { businessId, deletedAt: null, isActive: true } }),
    prisma.$queryRaw<[{ count: bigint }]>`
      SELECT COUNT(*) FROM products
      WHERE business_id = ${businessId}::uuid
      AND deleted_at IS NULL
      AND is_active = true
      AND stock_quantity <= low_stock_threshold
    `,
    prisma.invoice.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: {
        id: true, invoiceNumber: true, invoiceDate: true, status: true,
        totalAmount: true, amountDue: true,
        customer: { select: { name: true } },
      },
    }),
  ]);

  res.json(ApiResponse.success('Dashboard', {
    totalInvoices: invoiceSummary._count,
    totalSales: Number(invoiceSummary._sum.totalAmount ?? 0),
    totalCollected: Number(invoiceSummary._sum.amountPaid ?? 0),
    totalOutstanding: Number(invoiceSummary._sum.amountDue ?? 0),
    customerCount,
    productCount,
    lowStockCount: Number(lowStockCount[0]?.count ?? 0),
    recentInvoices: recentInvoices.map((inv) => ({
      ...inv,
      totalAmount: Number(inv.totalAmount),
      amountDue: Number(inv.amountDue),
    })),
  }));
}));

export default router;

