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
import { auditLog } from '../../utils/auditLog';
import { meaningfulName, optionalTrimmedString, optionalEmail, optionalPhone } from '../../utils/validation';

const router = Router();
router.use(authenticate, requireBusiness);

const customerSchema = z.object({
  name: meaningfulName(2, 200, 'Customer name'),
  phone: optionalPhone(),
  email: optionalEmail(),
  addressLine1: optionalTrimmedString(300),
  city: optionalTrimmedString(100),
  state: optionalTrimmedString(100),
  pincode: optionalTrimmedString(20),
  taxNumber: optionalTrimmedString(50),
  notes: optionalTrimmedString(1000),
});

const listSchema = z.object({
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(5000).default(50),
  active: z.enum(['true', 'false', 'all']).default('all'),
});

// GET /customers
router.get('/', requirePermission('customers.view'), validate(listSchema, 'query'), asyncHandler(async (req, res) => {
  const { search, page, limit, active } = req.query as any;
  const businessId = req.user!.businessId!;
  const skip = (page - 1) * limit;

  const where: any = {
    businessId,
    deletedAt: null,
  };
  if (active === 'true') where.isActive = true;
  if (active === 'false') where.isActive = false;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [customers, total] = await prisma.$transaction([
    prisma.customer.findMany({
      where,
      skip,
      take: limit,
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { invoices: true } },
        invoices: {
          where: { status: { not: 'CANCELLED' } },
          select: { totalAmount: true, amountDue: true },
        },
      },
    }),
    prisma.customer.count({ where }),
  ]);

  const data = customers.map((c) => ({
    ...c,
    invoiceCount: c._count.invoices,
    totalBilled: c.invoices.reduce((s, i) => s + Number(i.totalAmount), 0),
    totalDue: c.invoices.reduce((s, i) => s + Number(i.amountDue), 0),
    _count: undefined,
    invoices: undefined,
  }));

  res.json(ApiResponse.success('Customers fetched', data, { page, limit, total, totalPages: Math.ceil(total / limit) }));
}));

// GET /customers/:id
router.get('/:id', requirePermission('customers.view'), asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const customer = await prisma.customer.findFirst({
    where: { id, businessId: req.user!.businessId!, deletedAt: null },
    include: {
      invoices: {
        where: { status: { not: 'CANCELLED' } },
        orderBy: { invoiceDate: 'desc' },
        select: {
          id: true, invoiceNumber: true, invoiceDate: true, dueDate: true,
          status: true, totalAmount: true, amountPaid: true, amountDue: true,
        },
      },
    },
  });
  if (!customer) throw ApiError.notFound('Customer not found');
  res.json(ApiResponse.success('Customer', customer));
}));

// POST /customers
router.post('/', requirePermission('customers.create'), validate(customerSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const dup = await prisma.customer.findFirst({
    where: { businessId, deletedAt: null, name: { equals: req.body.name, mode: 'insensitive' } },
  });
  if (dup) throw ApiError.conflict(`A customer named "${dup.name}" already exists`);
  const customer = await prisma.customer.create({ data: { ...req.body, businessId } });
  await auditLog({ userId: req.user!.id, businessId, action: 'CUSTOMER_CREATED', resourceType: 'Customer', resourceId: customer.id, req });
  res.status(201).json(ApiResponse.success('Customer created', customer));
}));

// PUT /customers/:id
router.put('/:id', requirePermission('customers.update'), validate(customerSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const existing = await prisma.customer.findFirst({ where: { id, businessId, deletedAt: null } });
  if (!existing) throw ApiError.notFound('Customer not found');
  const customer = await prisma.customer.update({ where: { id }, data: req.body });
  await auditLog({ userId: req.user!.id, businessId, action: 'CUSTOMER_UPDATED', resourceType: 'Customer', resourceId: customer.id, req });
  res.json(ApiResponse.success('Customer updated', customer));
}));

// DELETE /customers/:id  (soft delete)
router.delete('/:id', requirePermission('customers.delete'), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const existing = await prisma.customer.findFirst({ where: { id, businessId, deletedAt: null } });
  if (!existing) throw ApiError.notFound('Customer not found');
  // Check for active invoices
  const activeInvoices = await prisma.invoice.count({ where: { customerId: id, status: { notIn: ['PAID', 'CANCELLED'] } } });
  if (activeInvoices > 0) throw ApiError.badRequest(`Cannot delete customer with ${activeInvoices} active invoice(s)`);
  await prisma.customer.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
  await auditLog({ userId: req.user!.id, businessId, action: 'CUSTOMER_DELETED', resourceType: 'Customer', resourceId: id, req });
  res.json(ApiResponse.success('Customer deleted', null));
}));

export default router;

