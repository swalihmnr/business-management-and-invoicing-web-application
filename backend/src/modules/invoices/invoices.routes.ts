import { Router } from 'express';
import { z } from 'zod';
import prisma from '../../config/database';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiError } from '../../utils/ApiError';
import { ApiResponse } from '../../utils/ApiResponse';
import { validate } from '../../middleware/validate.middleware';
import { authenticate } from '../../middleware/auth.middleware';
import { requireBusiness } from '../../middleware/business.middleware';
import { requirePermission } from '../../middleware/rbac.middleware';
import { calculateInvoiceTotals } from '../../utils/calculations';
import { generateInvoiceNumber } from '../../utils/invoiceNumber';
import { enforceInvoiceCreationInTransaction } from '../../services/entitlement.service';
import { auditLog } from '../../utils/auditLog';
import {
  trimmedString,
  optionalTrimmedString,
  validDateString,
  optionalDateString,
  finiteMoney,
  percentageNumber,
} from '../../utils/validation';

const router = Router();
router.use(authenticate, requireBusiness);

// ─── Schemas ──────────────────────────────────────────────────
const lineItemSchema = z
  .object({
    productId: z.string().uuid().optional().nullable(),
    productName: trimmedString(1, 200, 'Item name'),
    productSku: trimmedString(1, 100, 'Item SKU').default('CUSTOM'),
    unitPrice: finiteMoney(),
    purchaseCostSnapshot: finiteMoney().default(0),
    taxRate: percentageNumber().default(0),
    unit: trimmedString(1, 20, 'Unit').default('pcs'),
    quantity: z.coerce.number().int('Quantity must be a whole number').min(1, 'Quantity must be at least 1').max(1_000_000),
    discountType: z.enum(['FLAT', 'PERCENTAGE']).nullable().optional(),
    discountValue: finiteMoney().default(0),
  })
  .refine(
    (item) => item.discountType !== 'PERCENTAGE' || item.discountValue <= 100,
    { message: 'Item percentage discount cannot exceed 100%', path: ['discountValue'] }
  );

const invoiceSchema = z
  .object({
    customerId: z.string().uuid('Valid customer is required'),
    documentType: z.enum(['INVOICE', 'QUOTATION', 'PROFORMA', 'CREDIT_INVOICE']).default('INVOICE'),
    invoiceDate: validDateString('Invoice date'),
    dueDate: optionalDateString('Due date'),
    status: z.enum(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED']).default('ISSUED'),
    notes: optionalTrimmedString(2000),
    salesperson: optionalTrimmedString(100),
    purchaseOrder: optionalTrimmedString(100),
    shippingRecipient: optionalTrimmedString(200),
    shippingPhone: optionalTrimmedString(30),
    shippingAddress: optionalTrimmedString(500),
    shippingCity: optionalTrimmedString(100),
    shippingState: optionalTrimmedString(100),
    shippingPincode: optionalTrimmedString(20),
    shippingCharge: finiteMoney().default(0),
    discountType: z.enum(['FLAT', 'PERCENTAGE']).nullable().optional(),
    discountValue: finiteMoney().default(0),
    items: z.array(lineItemSchema).min(1, 'At least one line item is required'),
    amountPaid: finiteMoney().default(0),
    invoiceNumber: optionalTrimmedString(50),
  })
  .refine(
    (inv) => !inv.dueDate || new Date(inv.dueDate).getTime() >= new Date(inv.invoiceDate).getTime(),
    { message: 'Due date cannot be earlier than invoice date', path: ['dueDate'] }
  )
  .refine(
    (inv) => inv.discountType !== 'PERCENTAGE' || inv.discountValue <= 100,
    { message: 'Invoice percentage discount cannot exceed 100%', path: ['discountValue'] }
  );

const listSchema = z.object({
  search: z.string().optional(),
  status: z.enum(['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED', 'ALL']).default('ALL'),
  documentType: z.enum(['INVOICE', 'QUOTATION', 'PROFORMA', 'CREDIT_INVOICE', 'ALL']).default('ALL'),
  customerId: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(5000).default(50),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
});

const paymentSchema = z.object({
  amount: z.coerce.number().finite('Invalid payment amount').positive('Payment amount must be greater than zero').max(999_999_999.99),
  paymentDate: validDateString('Payment date'),
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']),
  referenceNumber: optionalTrimmedString(100),
  notes: optionalTrimmedString(500),
});

// ─── Helper: format invoice for response ─────────────────────
function formatInvoice(inv: any) {
  return {
    ...inv,
    subtotal: Number(inv.subtotal),
    discountAmount: Number(inv.discountAmount),
    taxAmount: Number(inv.taxAmount),
    totalAmount: Number(inv.totalAmount),
    amountPaid: Number(inv.amountPaid),
    amountDue: Number(inv.amountDue),
    shippingCharge: Number(inv.shippingCharge ?? 0),
    discountValue: Number(inv.discountValue ?? 0),
    items: inv.items?.map((item: any) => ({
      ...item,
      unitPrice: Number(item.unitPrice),
      purchaseCostSnapshot: Number(item.purchaseCostSnapshot ?? 0),
      taxRate: Number(item.taxRate),
      discountValue: Number(item.discountValue ?? 0),
      discountAmount: Number(item.discountAmount ?? 0),
      taxAmount: Number(item.taxAmount ?? 0),
      lineTotal: Number(item.lineTotal),
    })),
    payments: inv.payments?.map((p: any) => ({
      ...p,
      amount: Number(p.amount),
    })),
  };
}

const INVOICE_INCLUDE = {
  customer: { select: { id: true, name: true, phone: true, email: true, taxNumber: true, addressLine1: true, city: true, state: true, pincode: true } },
  items: { orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { paymentDate: 'desc' as const } },
};

// ─── GET /invoices ────────────────────────────────────────────
router.get('/', requirePermission('sales.view'), validate(listSchema, 'query'), asyncHandler(async (req, res) => {
  const { search, status, documentType, customerId, page, limit, dateFrom, dateTo } = req.query as any;
  const businessId = req.user!.businessId!;
  const skip = (page - 1) * limit;

  const where: any = { businessId };
  if (status && status !== 'ALL') where.status = status;
  if (documentType && documentType !== 'ALL') where.documentType = documentType;
  if (customerId) where.customerId = customerId;
  if (dateFrom || dateTo) {
    where.invoiceDate = {};
    if (dateFrom) where.invoiceDate.gte = new Date(dateFrom);
    if (dateTo) where.invoiceDate.lte = new Date(dateTo + 'T23:59:59');
  }
  if (search) {
    where.OR = [
      { invoiceNumber: { contains: search, mode: 'insensitive' } },
      { customer: { name: { contains: search, mode: 'insensitive' } } },
      { notes: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [invoices, total, summary] = await prisma.$transaction([
    prisma.invoice.findMany({
      where,
      skip,
      take: limit,
      orderBy: { invoiceDate: 'desc' },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        payments: { select: { id: true, amount: true, paymentDate: true, paymentMethod: true } },
        _count: { select: { items: true } },
      },
    }),
    prisma.invoice.count({ where }),
    prisma.invoice.aggregate({
      where: { businessId },
      _sum: { totalAmount: true, amountPaid: true, amountDue: true },
      _count: true,
    }),
  ]);

  res.json(ApiResponse.success('Invoices', {
    items: invoices.map(formatInvoice),
    summary: {
      totalInvoices: summary._count,
      totalAmount: Number(summary._sum.totalAmount ?? 0),
      totalPaid: Number(summary._sum.amountPaid ?? 0),
      totalDue: Number(summary._sum.amountDue ?? 0),
    },
  }, { page, limit, total, totalPages: Math.ceil(total / limit) }));
}));

// ─── GET /invoices/:id ────────────────────────────────────────
router.get('/:id', requirePermission('sales.view'), asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const inv = await prisma.invoice.findFirst({
    where: { id, businessId: req.user!.businessId! },
    include: INVOICE_INCLUDE,
  });
  if (!inv) throw ApiError.notFound('Invoice not found');
  res.json(ApiResponse.success('Invoice', formatInvoice(inv)));
}));

// ─── POST /invoices ───────────────────────────────────────────
router.post('/', requirePermission('sales.create'), validate(invoiceSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const data = req.body;

  // Verify customer belongs to business
  const customer = await prisma.customer.findFirst({ where: { id: data.customerId, businessId, deletedAt: null } });
  if (!customer) throw ApiError.badRequest('Customer not found');

  // Calculate totals
  const totals = calculateInvoiceTotals(
    data.items,
    data.discountType,
    data.discountValue ?? 0,
    data.shippingCharge ?? 0,
    data.amountPaid ?? 0
  );

  if (data.status !== 'DRAFT' && totals.totalAmount <= 0) {
    throw ApiError.badRequest('Invoice total must be greater than ₹0.00');
  }

  if ((data.amountPaid ?? 0) > totals.totalAmount + 0.01) {
    throw ApiError.badRequest(`Amount paid (₹${data.amountPaid}) cannot exceed invoice total (₹${totals.totalAmount.toFixed(2)})`);
  }

  // Check duplicate custom invoice number if provided
  if (data.invoiceNumber) {
    const dupInv = await prisma.invoice.findFirst({
      where: { businessId, invoiceNumber: data.invoiceNumber },
    });
    if (dupInv) throw ApiError.conflict(`Invoice number "${data.invoiceNumber}" already exists`);
  }

  // Determine status
  let status = data.status;
  if (status !== 'DRAFT' && status !== 'CANCELLED') {
    if (totals.amountDue === 0) status = 'PAID';
    else if ((data.amountPaid ?? 0) > 0) status = 'PARTIALLY_PAID';
    else status = 'ISSUED';
  }

  const invoice = await prisma.$transaction(async (tx) => {
    // Atomic license & invoice-limit verification before allocating invoice counter
    await enforceInvoiceCreationInTransaction(businessId, tx);

    // Generate invoice number if not provided
    let invoiceNumber = data.invoiceNumber?.trim();
    if (!invoiceNumber) {
      invoiceNumber = await generateInvoiceNumber(businessId, tx, data.documentType);
    }

    const inv = await tx.invoice.create({
      data: {
        businessId,
        customerId: data.customerId,
        documentType: data.documentType,
        invoiceNumber,
        invoiceDate: new Date(data.invoiceDate),
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        status,
        notes: data.notes,
        salesperson: data.salesperson,
        purchaseOrder: data.purchaseOrder,
        shippingRecipient: data.shippingRecipient,
        shippingPhone: data.shippingPhone,
        shippingAddress: data.shippingAddress,
        shippingCity: data.shippingCity,
        shippingState: data.shippingState,
        shippingPincode: data.shippingPincode,
        shippingCharge: data.shippingCharge ?? 0,
        discountType: data.discountType,
        discountValue: data.discountValue ?? 0,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        amountPaid: data.amountPaid ?? 0,
        amountDue: totals.amountDue,
        items: {
          create: totals.items.map((item) => ({
            productId: item.productId ?? null,
            productName: item.productName,
            productSku: item.productSku,
            unitPrice: item.unitPrice,
            purchaseCostSnapshot: item.purchaseCostSnapshot ?? 0,
            taxRate: item.taxRate,
            unit: item.unit,
            quantity: item.quantity,
            discountType: item.discountType ?? null,
            discountValue: item.discountValue ?? 0,
            discountAmount: item.discountAmount,
            taxAmount: item.taxAmount,
            lineTotal: item.lineTotal,
          })),
        },
      },
      include: INVOICE_INCLUDE,
    });

    // Record initial payment if any
    if ((data.amountPaid ?? 0) > 0) {
      await tx.payment.create({
        data: {
          invoiceId: inv.id,
          businessId,
          amount: data.amountPaid,
          paymentDate: new Date(data.invoiceDate),
          paymentMethod: 'CASH',
          notes: 'Initial payment at invoice creation',
        },
      });
    }

    return inv;
  });

  await auditLog({ userId: req.user!.id, businessId, action: 'INVOICE_CREATED', resourceType: 'Invoice', resourceId: invoice.id, metadata: { invoiceNumber: invoice.invoiceNumber, totalAmount: totals.totalAmount }, req });
  res.status(201).json(ApiResponse.success('Invoice created', formatInvoice(invoice)));
}));

// ─── PUT /invoices/:id ────────────────────────────────────────
router.put('/:id', requirePermission('sales.update'), validate(invoiceSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const data = req.body;

  const existing = await prisma.invoice.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound('Invoice not found');
  if (existing.status === 'CANCELLED') throw ApiError.badRequest('Cannot edit a cancelled invoice');

  const customer = await prisma.customer.findFirst({ where: { id: data.customerId, businessId, deletedAt: null } });
  if (!customer) throw ApiError.badRequest('Customer not found');

  const totals = calculateInvoiceTotals(data.items, data.discountType, data.discountValue ?? 0, data.shippingCharge ?? 0, data.amountPaid ?? 0);
  if ((data.amountPaid ?? 0) > totals.totalAmount + 0.01) {
    throw ApiError.badRequest(`Amount paid (₹${data.amountPaid}) cannot exceed invoice total (₹${totals.totalAmount.toFixed(2)})`);
  }

  let status = data.status;
  if (status !== 'DRAFT' && status !== 'CANCELLED') {
    if (totals.amountDue === 0) status = 'PAID';
    else if ((data.amountPaid ?? 0) > 0) status = 'PARTIALLY_PAID';
    else status = 'ISSUED';
  }

  const invoice = await prisma.$transaction(async (tx) => {
    // Delete existing items and recreate
    await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });

    return tx.invoice.update({
      where: { id },
      data: {
        customerId: data.customerId,
        documentType: data.documentType,
        invoiceDate: new Date(data.invoiceDate),
        dueDate: data.dueDate ? new Date(data.dueDate) : null,
        status,
        notes: data.notes,
        salesperson: data.salesperson,
        purchaseOrder: data.purchaseOrder,
        shippingRecipient: data.shippingRecipient,
        shippingPhone: data.shippingPhone,
        shippingAddress: data.shippingAddress,
        shippingCity: data.shippingCity,
        shippingState: data.shippingState,
        shippingPincode: data.shippingPincode,
        shippingCharge: data.shippingCharge ?? 0,
        discountType: data.discountType,
        discountValue: data.discountValue ?? 0,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        amountPaid: data.amountPaid ?? 0,
        amountDue: totals.amountDue,
        items: {
          create: totals.items.map((item) => ({
            productId: item.productId ?? null,
            productName: item.productName,
            productSku: item.productSku,
            unitPrice: item.unitPrice,
            purchaseCostSnapshot: item.purchaseCostSnapshot ?? 0,
            taxRate: item.taxRate,
            unit: item.unit,
            quantity: item.quantity,
            discountType: item.discountType ?? null,
            discountValue: item.discountValue ?? 0,
            discountAmount: item.discountAmount,
            taxAmount: item.taxAmount,
            lineTotal: item.lineTotal,
          })),
        },
      },
      include: INVOICE_INCLUDE,
    });
  });

  await auditLog({ userId: req.user!.id, businessId, action: 'INVOICE_UPDATED', resourceType: 'Invoice', resourceId: invoice.id, req });
  res.json(ApiResponse.success('Invoice updated', formatInvoice(invoice)));
}));

// ─── DELETE /invoices/:id ─────────────────────────────────────
router.delete('/:id', requirePermission('sales.delete'), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const existing = await prisma.invoice.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound('Invoice not found');
  if (existing.status === 'PAID') throw ApiError.badRequest('Cannot delete a fully paid invoice. Cancel it instead.');

  await prisma.$transaction([
    prisma.payment.deleteMany({ where: { invoiceId: id } }),
    prisma.invoiceItem.deleteMany({ where: { invoiceId: id } }),
    prisma.invoice.delete({ where: { id } }),
  ]);

  await auditLog({ userId: req.user!.id, businessId, action: 'INVOICE_DELETED', resourceType: 'Invoice', resourceId: id, req });
  res.json(ApiResponse.success('Invoice deleted', null));
}));

// ─── POST /invoices/:id/payments ──────────────────────────────
router.post('/:id/payments', requirePermission('payments.create'), validate(paymentSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const inv = await prisma.invoice.findFirst({ where: { id, businessId } });
  if (!inv) throw ApiError.notFound('Invoice not found');
  if (inv.status === 'PAID') throw ApiError.badRequest('Invoice is already fully paid');
  if (inv.status === 'CANCELLED') throw ApiError.badRequest('Cannot record payment on a cancelled invoice');

  const { amount, paymentDate, paymentMethod, referenceNumber, notes } = req.body;
  const currentDue = Number(inv.amountDue);
  if (amount > currentDue + 0.01) {
    throw ApiError.badRequest(`Payment amount (₹${amount}) exceeds outstanding balance (₹${currentDue.toFixed(2)})`);
  }

  const payment = await prisma.$transaction(async (tx) => {
    const p = await tx.payment.create({
      data: {
        invoiceId: inv.id,
        businessId,
        amount,
        paymentDate: new Date(paymentDate),
        paymentMethod,
        referenceNumber: referenceNumber ?? null,
        notes: notes ?? null,
      },
    });

    const newPaid = Number(inv.amountPaid) + amount;
    const newDue = Math.max(0, Number(inv.totalAmount) - newPaid);
    const newStatus = newDue <= 0 ? 'PAID' : 'PARTIALLY_PAID';

    await tx.invoice.update({
      where: { id: inv.id },
      data: { amountPaid: newPaid, amountDue: newDue, status: newStatus },
    });

    return p;
  });

  await auditLog({ userId: req.user!.id, businessId, action: 'PAYMENT_RECORDED', resourceType: 'Payment', resourceId: payment.id, metadata: { invoiceId: inv.id, amount }, req });
  res.status(201).json(ApiResponse.success('Payment recorded', { ...payment, amount: Number(payment.amount) }));
}));

// ─── GET /invoices/:id/payments ───────────────────────────────
router.get('/:id/payments', requirePermission('payments.view'), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const inv = await prisma.invoice.findFirst({ where: { id, businessId } });
  if (!inv) throw ApiError.notFound('Invoice not found');
  const payments = await prisma.payment.findMany({
    where: { invoiceId: id },
    orderBy: { paymentDate: 'desc' },
  });
  res.json(ApiResponse.success('Payments', payments.map((p) => ({ ...p, amount: Number(p.amount) }))));
}));

export default router;

