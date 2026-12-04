import type { Request, Response, NextFunction } from 'express';
import type { UserRole } from '@prisma/client';
import { ApiError } from '../utils/ApiError';

export type Permission =
  | 'sales.view'
  | 'sales.create'
  | 'sales.update'
  | 'sales.delete'
  | 'sales.print'
  | 'customers.view'
  | 'customers.create'
  | 'customers.update'
  | 'customers.delete'
  | 'products.view'
  | 'products.create'
  | 'products.update'
  | 'products.delete'
  | 'categories.view'
  | 'categories.create'
  | 'categories.update'
  | 'categories.delete'
  | 'inventory.view'
  | 'inventory.adjust'
  | 'payments.view'
  | 'payments.create'
  | 'reports.view'
  | 'reports.export'
  | 'settings.view'
  | 'settings.update'
  | 'users.view'
  | 'users.create'
  | 'users.update'
  | 'users.suspend'
  | 'users.assign_roles'
  | 'audit.view';

const ALL_PERMISSIONS: Permission[] = [
  'sales.view', 'sales.create', 'sales.update', 'sales.delete', 'sales.print',
  'customers.view', 'customers.create', 'customers.update', 'customers.delete',
  'products.view', 'products.create', 'products.update', 'products.delete',
  'categories.view', 'categories.create', 'categories.update', 'categories.delete',
  'inventory.view', 'inventory.adjust',
  'payments.view', 'payments.create',
  'reports.view', 'reports.export',
  'settings.view', 'settings.update',
  'users.view', 'users.create', 'users.update', 'users.suspend', 'users.assign_roles',
  'audit.view',
];

export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  SUPER_ADMIN: ALL_PERMISSIONS,
  ADMIN: ALL_PERMISSIONS,
  MANAGER: [
    'sales.view', 'sales.create', 'sales.update', 'sales.delete', 'sales.print',
    'customers.view', 'customers.create', 'customers.update', 'customers.delete',
    'products.view', 'products.create', 'products.update', 'products.delete',
    'categories.view', 'categories.create', 'categories.update', 'categories.delete',
    'inventory.view', 'inventory.adjust',
    'payments.view', 'payments.create',
    'reports.view', 'reports.export',
    'settings.view',
  ],
  ACCOUNTANT: [
    'sales.view', 'sales.create', 'sales.update', 'sales.print',
    'customers.view', 'customers.create', 'customers.update',
    'products.view', 'categories.view', 'inventory.view',
    'payments.view', 'payments.create',
    'reports.view', 'reports.export',
    'settings.view',
  ],
  EMPLOYEE: [
    'sales.view', 'sales.create', 'sales.print',
    'customers.view', 'customers.create',
    'products.view', 'categories.view', 'inventory.view',
    'payments.view', 'payments.create',
  ],
  READONLY: [
    'sales.view', 'sales.print',
    'customers.view',
    'products.view', 'categories.view', 'inventory.view',
    'payments.view',
    'reports.view',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(ApiError.unauthorized('Authentication required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(ApiError.forbidden('You do not have the required role for this action'));
      return;
    }
    next();
  };
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(ApiError.unauthorized('Authentication required'));
      return;
    }
    if (!hasPermission(req.user.role, permission)) {
      next(ApiError.forbidden(`Missing required permission: ${permission}`));
      return;
    }
    next();
  };
}

