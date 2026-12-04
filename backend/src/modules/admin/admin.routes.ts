import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import prisma from '../../config/database';
import { asyncHandler } from '../../utils/asyncHandler';
import { ApiError } from '../../utils/ApiError';
import { ApiResponse } from '../../utils/ApiResponse';
import { validate } from '../../middleware/validate.middleware';
import { authenticate } from '../../middleware/auth.middleware';
import { requireRole, ROLE_PERMISSIONS } from '../../middleware/rbac.middleware';
import { requireEntitlementFeature } from '../../middleware/entitlement.middleware';
import { auditLog } from '../../utils/auditLog';
import { meaningfulName } from '../../utils/validation';

const router = Router();
router.use(authenticate, requireRole('SUPER_ADMIN', 'ADMIN'));

const createUserSchema = z.object({
  name: meaningfulName(2, 100, 'Full name'),
  email: z.string().trim().toLowerCase().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'ACCOUNTANT', 'EMPLOYEE', 'READONLY']).default('EMPLOYEE'),
  businessName: meaningfulName(2, 200, 'Business name').optional(),
});

const updateUserSchema = z.object({
  name: meaningfulName(2, 100, 'Full name').optional(),
  role: z.enum(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'ACCOUNTANT', 'EMPLOYEE', 'READONLY']).optional(),
  isActive: z.boolean().optional(),
  isSuspended: z.boolean().optional(),
});

// GET /admin/overview
router.get('/overview', asyncHandler(async (_req, res) => {
  const [totalUsers, activeUsers, suspendedUsers, totalBusinesses, totalInvoices, totalPayments, recentAuditLogs] =
    await prisma.$transaction([
      prisma.user.count(),
      prisma.user.count({ where: { isActive: true, isSuspended: false } }),
      prisma.user.count({ where: { isSuspended: true } }),
      prisma.business.count(),
      prisma.invoice.count(),
      prisma.payment.count(),
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { user: { select: { id: true, name: true, email: true } } },
      }),
    ]);

  res.json(
    ApiResponse.success('Admin overview', {
      totalUsers,
      activeUsers,
      suspendedUsers,
      inactiveUsers: totalUsers - activeUsers,
      totalBusinesses,
      totalInvoices,
      totalPayments,
      recentAuditLogs,
    })
  );
}));

// GET /admin/roles
router.get('/roles', asyncHandler(async (_req, res) => {
  res.json(ApiResponse.success('Roles and permissions matrix', ROLE_PERMISSIONS));
}));

// GET /admin/users
router.get('/users', asyncHandler(async (req, res) => {
  const search = req.query.search ? String(req.query.search) : '';
  const status = req.query.status ? String(req.query.status) : 'all';
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '25'), 10) || 25));
  const skip = (page - 1) * limit;

  const where: any = {};
  if (status === 'active') {
    where.isActive = true;
    where.isSuspended = false;
  } else if (status === 'suspended') {
    where.isSuspended = true;
  } else if (status === 'inactive') {
    where.isActive = false;
  }
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [users, total] = await prisma.$transaction([
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        isSuspended: true,
        lastLoginAt: true,
        createdAt: true,
        business: { select: { id: true, name: true } },
        _count: { select: { refreshTokens: { where: { revokedAt: null } } } },
      },
    }),
    prisma.user.count({ where }),
  ]);

  res.json(
    ApiResponse.success(
      'Users fetched',
      users.map((u) => ({ ...u, activeSessions: u._count.refreshTokens, _count: undefined })),
      { page, limit, total, totalPages: Math.ceil(total / limit) }
    )
  );
}));

// POST /admin/users
router.post('/users', requireEntitlementFeature('multipleUsers'), validate(createUserSchema), asyncHandler(async (req, res) => {
  const { name, email, password, role, businessName } = req.body;
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw ApiError.conflict('User with this email already exists');

  const passwordHash = await bcrypt.hash(password, 12);
  const created = await prisma.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: { name, email, passwordHash, role },
      select: { id: true, name: true, email: true, role: true, isActive: true, isSuspended: true, createdAt: true },
    });
    if (businessName) {
      await tx.business.create({
        data: { userId: u.id, name: businessName, invoicePrefix: 'INV', invoiceCounter: 0 },
      });
    }
    return u;
  });

  await auditLog({
    userId: req.user!.id,
    businessId: req.user!.businessId,
    action: 'USER_CREATED',
    resourceType: 'User',
    resourceId: created.id,
    metadata: { email, role },
    req,
  });

  res.status(201).json(ApiResponse.success('User created', created));
}));

// PATCH /admin/users/:id
router.patch('/users/:id', validate(updateUserSchema), asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw ApiError.notFound('User not found');

  if (id === req.user!.id && (req.body.isActive === false || req.body.isSuspended === true)) {
    throw ApiError.badRequest('You cannot deactivate or suspend your own account');
  }

  const updated = await prisma.user.update({
    where: { id },
    data: req.body,
    select: { id: true, name: true, email: true, role: true, isActive: true, isSuspended: true, lastLoginAt: true },
  });

  if (req.body.isSuspended === true || req.body.isActive === false) {
    await prisma.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  const action = req.body.isSuspended === true
    ? 'USER_SUSPENDED'
    : req.body.isActive === false
    ? 'USER_DEACTIVATED'
    : req.body.isActive === true
    ? 'USER_ACTIVATED'
    : req.body.role && req.body.role !== existing.role
    ? 'ROLE_CHANGED'
    : 'USER_UPDATED';

  await auditLog({
    userId: req.user!.id,
    businessId: req.user!.businessId,
    action,
    resourceType: 'User',
    resourceId: id,
    metadata: req.body,
    req,
  });

  res.json(ApiResponse.success('User updated', updated));
}));

// POST /admin/users/:id/revoke-sessions
router.post('/users/:id/revoke-sessions', asyncHandler(async (req, res) => {
  const id = String(req.params.id);
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw ApiError.notFound('User not found');

  const result = await prisma.refreshToken.updateMany({
    where: { userId: id, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  await auditLog({
    userId: req.user!.id,
    businessId: req.user!.businessId,
    action: 'USER_UPDATED',
    resourceType: 'User',
    resourceId: id,
    metadata: { revokedSessions: result.count },
    req,
  });

  res.json(ApiResponse.success(`Revoked ${result.count} active session(s)`, { count: result.count }));
}));

// GET /admin/audit-logs
router.get('/audit-logs', asyncHandler(async (req, res) => {
  const action = req.query.action ? String(req.query.action) : undefined;
  const userId = req.query.userId ? String(req.query.userId) : undefined;
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
  const skip = (page - 1) * limit;

  const where: any = {};
  if (action) where.action = action;
  if (userId) where.userId = userId;

  const [logs, total] = await prisma.$transaction([
    prisma.auditLog.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    }),
    prisma.auditLog.count({ where }),
  ]);

  res.json(
    ApiResponse.success('Audit logs', logs, { page, limit, total, totalPages: Math.ceil(total / limit) })
  );
}));

export default router;

