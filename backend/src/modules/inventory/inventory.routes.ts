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
import { trimmedString } from '../../utils/validation';

const router = Router();
router.use(authenticate, requireBusiness);

const adjustSchema = z.object({
  productId: z.string().uuid(),
  type: z.enum(['MANUAL_ADD', 'MANUAL_SUBTRACT']),
  quantity: z.coerce.number().int('Quantity must be a whole number').positive('Quantity must be greater than zero').max(1_000_000),
  reason: trimmedString(1, 300, 'Reason'),
});

// GET /inventory/transactions
router.get(
  '/transactions',
  requirePermission('inventory.view'),
  asyncHandler(async (req, res) => {
    const businessId = req.user!.businessId!;
    const productId = req.query.productId ? String(req.query.productId) : undefined;
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
    const skip = (page - 1) * limit;

    const where: { businessId: string; productId?: string } = { businessId };
    if (productId) where.productId = productId;

    const [transactions, total] = await prisma.$transaction([
      prisma.inventoryTransaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          product: { select: { id: true, name: true, sku: true, unit: true } },
          user: { select: { id: true, name: true } },
        },
      }),
      prisma.inventoryTransaction.count({ where }),
    ]);

    res.json(
      ApiResponse.success('Inventory transactions', transactions, {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      })
    );
  })
);

// POST /inventory/adjust
router.post(
  '/adjust',
  requirePermission('inventory.adjust'),
  validate(adjustSchema),
  asyncHandler(async (req, res) => {
    const businessId = req.user!.businessId!;
    const { productId, type, quantity, reason } = req.body;

    const product = await prisma.product.findFirst({
      where: { id: productId, businessId, deletedAt: null },
    });
    if (!product) throw ApiError.notFound('Product not found');

    const delta = type === 'MANUAL_ADD' ? quantity : -quantity;
    const quantityBefore = product.stockQuantity;
    const quantityAfter = quantityBefore + delta;

    if (quantityAfter < 0) {
      throw ApiError.badRequest(`Insufficient stock. Current stock is ${quantityBefore}`);
    }

    const result = await prisma.$transaction(async (tx) => {
      const updatedProduct = await tx.product.update({
        where: { id: productId },
        data: { stockQuantity: quantityAfter },
      });

      const txRecord = await tx.inventoryTransaction.create({
        data: {
          businessId,
          productId,
          transactionType: type,
          quantityChange: delta,
          quantityBefore,
          quantityAfter,
          referenceType: 'MANUAL',
          reason,
          createdBy: req.user!.id,
        },
        include: {
          product: { select: { id: true, name: true, sku: true, unit: true } },
          user: { select: { id: true, name: true } },
        },
      });

      return { updatedProduct, txRecord };
    });

    await auditLog({
      userId: req.user!.id,
      businessId,
      action: 'INVENTORY_ADJUSTED',
      resourceType: 'Product',
      resourceId: productId,
      metadata: { type, quantity, quantityBefore, quantityAfter, reason },
      req,
    });

    res.status(201).json(ApiResponse.success('Stock adjusted', result));
  })
);

export default router;

