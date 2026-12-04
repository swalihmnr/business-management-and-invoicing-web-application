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
import { meaningfulName, optionalTrimmedString } from '../../utils/validation';

const router = Router();
router.use(authenticate, requireBusiness);

const categorySchema = z.object({
  name: meaningfulName(2, 100, 'Category name'),
  description: optionalTrimmedString(500),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/, 'Invalid hex color').optional().nullable(),
});

// GET /categories
router.get('/', requirePermission('categories.view'), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const categories = await prisma.category.findMany({
    where: { businessId, isActive: true },
    orderBy: { name: 'asc' },
    include: { _count: { select: { products: { where: { deletedAt: null } } } } },
  });
  const data = categories.map((c) => ({ ...c, productCount: c._count.products, _count: undefined }));
  res.json(ApiResponse.success('Categories', data));
}));

// POST /categories
router.post('/', requirePermission('categories.create'), validate(categorySchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const existing = await prisma.category.findUnique({ where: { businessId_name: { businessId, name: req.body.name } } });
  if (existing) throw ApiError.conflict('A category with this name already exists');
  const category = await prisma.category.create({ data: { ...req.body, businessId } });
  await auditLog({ userId: req.user!.id, businessId, action: 'CATEGORY_CREATED', resourceType: 'Category', resourceId: category.id, req });
  res.status(201).json(ApiResponse.success('Category created', category));
}));

// PUT /categories/:id
router.put('/:id', requirePermission('categories.update'), validate(categorySchema), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const existing = await prisma.category.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound('Category not found');
  if (req.body.name !== existing.name) {
    const dup = await prisma.category.findUnique({ where: { businessId_name: { businessId, name: req.body.name } } });
    if (dup) throw ApiError.conflict('A category with this name already exists');
  }
  const category = await prisma.category.update({ where: { id }, data: req.body });
  await auditLog({ userId: req.user!.id, businessId, action: 'CATEGORY_UPDATED', resourceType: 'Category', resourceId: category.id, req });
  res.json(ApiResponse.success('Category updated', category));
}));

// DELETE /categories/:id
router.delete('/:id', requirePermission('categories.delete'), asyncHandler(async (req, res) => {
  const businessId = req.user!.businessId!;
  const id = String(req.params.id);
  const existing = await prisma.category.findFirst({ where: { id, businessId } });
  if (!existing) throw ApiError.notFound('Category not found');
  const usedCount = await prisma.product.count({ where: { categoryId: id, deletedAt: null } });
  if (usedCount > 0) throw ApiError.badRequest(`Cannot delete category used by ${usedCount} product(s). Reassign products first.`);
  await prisma.category.update({ where: { id }, data: { isActive: false } });
  await auditLog({ userId: req.user!.id, businessId, action: 'CATEGORY_DELETED', resourceType: 'Category', resourceId: id, req });
  res.json(ApiResponse.success('Category deleted', null));
}));

export default router;

