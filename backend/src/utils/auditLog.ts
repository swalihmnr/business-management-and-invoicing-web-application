import type { Request } from 'express';
import prisma from '../config/database';
import type { AuditAction, Prisma } from '@prisma/client';

interface AuditLogParams {
  userId?: string;
  businessId?: string;
  action: AuditAction;
  resourceType?: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
  req?: Request;
}

export async function auditLog(params: AuditLogParams): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: params.userId ?? null,
        businessId: params.businessId ?? null,
        action: params.action,
        resourceType: params.resourceType ?? null,
        resourceId: params.resourceId ?? null,
        metadata: params.metadata ? (params.metadata as Prisma.InputJsonValue) : undefined,
        ipAddress: params.req?.ip ?? null,
        userAgent: params.req?.headers['user-agent'] ?? null,
      },
    });
  } catch {
    // Audit log failure must never crash the main request
  }
}

