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
import { meaningfulName, skuString, trimmedString, optionalTrimmedString, finiteMoney, positiveMoney, percentageNumber } from '../../utils/validation';

const router = Router();
router.use(authenticate, requireBusiness);

const productSchema = z.object({
  name: meaningfulName(2, 200, 'Product name'),
  sku: skuString(),
  description: optionalTrimmedString(1000),
  categoryId: z.string().uuid().optional().nullable(),
  sellingPrice: positiveMoney('Selling price'),
  purchasePrice: finiteMoney().optional().nullable(),
  taxRate: percentageNumber().default(0),
  unit: trimmedString(1, 20, 'Unit').default('pcs'),
  stockQuantity: z.coerce.number().int('Stock quantity must be a whole number').min(0, 'Stock cannot be negative').max(1_000_000_000).default(0),
  lowStockThreshold: z.coerce.number().int('Low stock threshold must be a whole number').min(0, 'Threshold cannot be negative').max(1_000_000_000).default(10),
});

const listSchema = z.object({
  search: z.string().optional(),
  categoryId: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(5000).default(50),
  lowStock: z.enum(['true', 'false']).optional(),
});

// GET /products
router.get('/', requirePermission('products.view'), validate(listSchema, 'query'), asyncHandler(async (req, res) => {
  const { search, categoryId, page, limit, lowStock } = req.query as any;
  const businessId = req.user!.businessId!;
  const skip = (page - 1) * limit;

  const where: any = { businessId, deletedAt: null, isActive: true };
  if (categoryId) where.categoryId = categoryId;
  if (search) where.OR = [
    { name: { contains: search, mode: 'insensitive' } },
    { sku: { contains: search, mode: 'insensitive' } },
    { description: { contains: search, mode: 'insensitive' } },
  ];

  const [products, total] = await prisma.$transaction([
    prisma.product.findMany({
      where,
      skip,
      take: limit,
      orderBy: { name: 'asc' },
      include: { category: { select: { id: true, name: true, color: true } } },
    }),
    prisma.product.count({ where }),
  ]);

  let data = products.map((p) => ({
    ...p,
    sellingPrice: Number(p.sellingPrice),
    purchasePrice: p.purchasePrice ? Number(p.purchasePrice) : null,
    taxRate: Number(p.taxRate),
    isLowStock: p.stockQuantity <= p.lowStockThreshold,
  }));

  if (lowStock === 'true') data = data.filter((p) => p.isLowStock);

  res.json(ApiResponse.success('Products', data, { page, limit, total, totalPages: Math.ceil(total / limit) }));
}));

// GET /products/:id
router.get('/:id', requirePermission('products.view'), asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const p = await prisma.product.findFirst({
    where: { id, businessId: req.user!.businessId!, deletedAt: null },
    include: {
      category: { select: { id: true, name: true } },
      inventoryTransactions: { orderBy: { createdAt: 'desc' }, take: 20 },
    },
  });
  if (!p) throw ApiError.notFound('Product not found');
  res.json(ApiResponse.success('Product', { ...p, sellingPrice: Number(p.sellingPrice), taxRate: Number(p.taxRate) }));
}));

// POST /products
router.post('/', requirePermission('products.create'), validate(productSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  if (req.body.categoryId) {
    const cat = await prisma.category.findFirst({ where: { id: req.body.categoryId, businessId, isActive: true } });
    if (!cat) throw ApiError.badRequest('Selected category does not exist');
  }
  const dupSku = await prisma.product.findFirst({ where: { businessId, sku: req.body.sku, deletedAt: null } });
  if (dupSku) throw ApiError.conflict('A product with this SKU already exists');
  const product = await prisma.product.create({ data: { ...req.body, businessId } });
  await auditLog({ userId: req.user!.id, businessId, action: 'PRODUCT_CREATED', resourceType: 'Product', resourceId: product.id, req });
  res.status(201).json(ApiResponse.success('Product created', { ...product, sellingPrice: Number(product.sellingPrice) }));
}));

// PUT /products/:id
router.put('/:id', requirePermission('products.update'), validate(productSchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const existing = await prisma.product.findFirst({ where: { id, businessId, deletedAt: null } });
  if (!existing) throw ApiError.notFound('Product not found');
  if (req.body.sku !== existing.sku) {
    const dup = await prisma.product.findFirst({ where: { businessId, sku: req.body.sku, deletedAt: null, NOT: { id } } });
    if (dup) throw ApiError.conflict('SKU already in use by another product');
  }
  const product = await prisma.product.update({ where: { id }, data: req.body });
  await auditLog({ userId: req.user!.id, businessId, action: 'PRODUCT_UPDATED', resourceType: 'Product', resourceId: product.id, req });
  res.json(ApiResponse.success('Product updated', { ...product, sellingPrice: Number(product.sellingPrice) }));
}));

// DELETE /products/:id  (soft delete)
router.delete('/:id', requirePermission('products.delete'), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const existing = await prisma.product.findFirst({ where: { id, businessId, deletedAt: null } });
  if (!existing) throw ApiError.notFound('Product not found');
  await prisma.product.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
  await auditLog({ userId: req.user!.id, businessId, action: 'PRODUCT_DELETED', resourceType: 'Product', resourceId: id, req });
  res.json(ApiResponse.success('Product deleted', null));
}));

export default router;

