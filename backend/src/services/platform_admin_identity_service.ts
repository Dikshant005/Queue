import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import {
  PlatformAdminAuditAction,
  PlatformAdminRole,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";

export type PlatformAdminActor = {
  adminId: string;
  userId: string;
  role: PlatformAdminRole;
  correlationId: string | null;
};

export type ActivePlatformAdminResolution =
  | {
      status: "AUTHORIZED";
      admin: { id: string; userId: string; role: PlatformAdminRole };
    }
  | { status: "SUPER_ADMIN_REQUIRED" };

export const resolveActivePlatformAdmin = async (
  userId: string,
): Promise<ActivePlatformAdminResolution> => {
  const admin = await prisma.platformAdmin.findUnique({
    where: { userId },
    select: {
      id: true,
      userId: true,
      role: true,
      isActive: true,
      revokedAt: true,
      user: { select: { status: true } },
    },
  });

  if (
    !admin ||
    !admin.isActive ||
    admin.revokedAt !== null ||
    admin.user.status !== "active"
  ) {
    return { status: "SUPER_ADMIN_REQUIRED" };
  }

  return {
    status: "AUTHORIZED",
    admin: { id: admin.id, userId: admin.userId, role: admin.role },
  };
};

export const appendPlatformAdminAuditEvent = async (
  transaction: Prisma.TransactionClient,
  input: {
    actorAdminId: string | null;
    actorUserId: string | null;
    targetUserId?: string | null;
    businessId?: string | null;
    action: PlatformAdminAuditAction;
    previousVerificationStatus?:
      | "DRAFT"
      | "PENDING_REVIEW"
      | "APPROVED"
      | "REJECTED"
      | "SUSPENDED"
      | null;
    newVerificationStatus?:
      | "DRAFT"
      | "PENDING_REVIEW"
      | "APPROVED"
      | "REJECTED"
      | "SUSPENDED"
      | null;
    previousOperationalStatus?: string | null;
    newOperationalStatus?: string | null;
    reason?: string | null;
    correlationId?: string | null;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> => {
  await transaction.platformAdminAuditEvent.create({
    data: {
      id: randomUUID(),
      actorAdminId: input.actorAdminId,
      actorUserId: input.actorUserId,
      targetUserId: input.targetUserId ?? null,
      businessId: input.businessId ?? null,
      action: input.action,
      previousVerificationStatus: input.previousVerificationStatus ?? null,
      newVerificationStatus: input.newVerificationStatus ?? null,
      previousOperationalStatus: input.previousOperationalStatus ?? null,
      newOperationalStatus: input.newOperationalStatus ?? null,
      reason: input.reason ?? null,
      correlationId: input.correlationId ?? null,
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    },
  });
};

export type AdminProvisioningInput = {
  userId?: string;
  phone?: string;
  grantedByUserId?: string | null;
  note?: string | null;
  correlationId?: string | null;
};

export const provisionSuperAdmin = async (
  input: AdminProvisioningInput,
): Promise<
  | {
      status: "OK";
      admin: {
        id: string;
        userId: string;
        role: PlatformAdminRole;
        isActive: boolean;
        grantedAt: Date;
      };
    }
  | { status: "USER_NOT_FOUND" | "USER_INACTIVE" | "ALREADY_ACTIVE" }
> => {
  if (!input.userId && !input.phone) {
    throw new Error("Either userId or phone is required.");
  }

  return prisma.$transaction(async (transaction) => {
    const user = await transaction.user.findUnique({
      where: input.userId
        ? { id: input.userId }
        : { phone: input.phone!.trim() },
      select: { id: true, status: true },
    });
    if (!user) return { status: "USER_NOT_FOUND" };
    if (user.status !== "active") return { status: "USER_INACTIVE" };

    const existing = await transaction.platformAdmin.findUnique({
      where: { userId: user.id },
      select: { id: true, isActive: true, revokedAt: true },
    });
    if (existing && existing.isActive && existing.revokedAt === null) {
      return { status: "ALREADY_ACTIVE" };
    }

    let actorAdminId: string | null = null;
    if (input.grantedByUserId) {
      const granter = await transaction.platformAdmin.findUnique({
        where: { userId: input.grantedByUserId },
        select: { id: true, isActive: true, revokedAt: true },
      });
      if (granter && granter.isActive && granter.revokedAt === null) {
        actorAdminId = granter.id;
      }
    }

    const now = new Date();
    const admin = await transaction.platformAdmin.upsert({
      where: { userId: user.id },
      create: {
        id: randomUUID(),
        userId: user.id,
        role: PlatformAdminRole.SUPER_ADMIN,
        isActive: true,
        note: input.note?.trim() ?? null,
        grantedAt: now,
        grantedByUserId: input.grantedByUserId ?? null,
        revokedAt: null,
        revokedByUserId: null,
      },
      update: {
        role: PlatformAdminRole.SUPER_ADMIN,
        isActive: true,
        note: input.note?.trim() ?? null,
        grantedAt: now,
        grantedByUserId: input.grantedByUserId ?? null,
        revokedAt: null,
        revokedByUserId: null,
      },
      select: {
        id: true,
        userId: true,
        role: true,
        isActive: true,
        grantedAt: true,
      },
    });

    await appendPlatformAdminAuditEvent(transaction, {
      actorAdminId: actorAdminId ?? admin.id,
      actorUserId: input.grantedByUserId ?? null,
      targetUserId: user.id,
      action: PlatformAdminAuditAction.ADMIN_PROVISIONED,
      reason: input.note?.trim() ?? null,
      correlationId: input.correlationId ?? null,
      metadata: {
        role: PlatformAdminRole.SUPER_ADMIN,
        provisioningSource: input.grantedByUserId
          ? "ADMIN_COMMAND"
          : "BOOTSTRAP_CLI",
      },
    });

    return { status: "OK", admin };
  });
};

export const revokeSuperAdmin = async (input: {
  userId?: string;
  phone?: string;
  revokedByUserId?: string | null;
  reason?: string | null;
  correlationId?: string | null;
}): Promise<
  | { status: "OK"; data: { id: string; userId: string; revokedAt: Date } }
  | { status: "ADMIN_NOT_FOUND" | "ALREADY_REVOKED" }
> => {
  if (!input.userId && !input.phone) {
    throw new Error("Either userId or phone is required.");
  }

  return prisma.$transaction(async (transaction) => {
    const user = await transaction.user.findUnique({
      where: input.userId
        ? { id: input.userId }
        : { phone: input.phone!.trim() },
      select: { id: true },
    });
    if (!user) return { status: "ADMIN_NOT_FOUND" };

    const existing = await transaction.platformAdmin.findUnique({
      where: { userId: user.id },
      select: { id: true, isActive: true, revokedAt: true },
    });
    if (!existing) return { status: "ADMIN_NOT_FOUND" };
    if (!existing.isActive || existing.revokedAt !== null) {
      return { status: "ALREADY_REVOKED" };
    }

    let actorAdminId: string | null = null;
    if (input.revokedByUserId) {
      const revoker = await transaction.platformAdmin.findUnique({
        where: { userId: input.revokedByUserId },
        select: { id: true, isActive: true, revokedAt: true },
      });
      if (revoker && revoker.isActive && revoker.revokedAt === null) {
        actorAdminId = revoker.id;
      }
    }

    const now = new Date();
    const updated = await transaction.platformAdmin.update({
      where: { id: existing.id },
      data: {
        isActive: false,
        revokedAt: now,
        revokedByUserId: input.revokedByUserId ?? null,
      },
      select: { id: true, userId: true, revokedAt: true },
    });

    await appendPlatformAdminAuditEvent(transaction, {
      actorAdminId: actorAdminId ?? existing.id,
      actorUserId: input.revokedByUserId ?? null,
      targetUserId: user.id,
      action: PlatformAdminAuditAction.ADMIN_REVOKED,
      reason: input.reason?.trim() ?? null,
      correlationId: input.correlationId ?? null,
      metadata: {
        revocationSource: input.revokedByUserId
          ? "ADMIN_COMMAND"
          : "CONTROLLED_CLI",
      },
    });

    return {
      status: "OK",
      data: {
        id: updated.id,
        userId: updated.userId,
        revokedAt: updated.revokedAt!,
      },
    };
  });
};
