import type { Prisma } from "../../generated/prisma/client.js";
import {
  QueueAuditActorType,
  QueueStaffRole,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { resolveBranchStaffAuthorization } from "./branch_staff_authorization_service.js";

export type BusinessAuditActor = {
  userId: string;
  branchStaffId: string | null;
  isOwner: boolean;
};

export type BusinessOwnerAuthorization =
  | {
      status: "AUTHORIZED";
      businessId: string;
      userId: string;
      isOwner: true;
    }
  | { status: "BUSINESS_NOT_FOUND" }
  | { status: "BUSINESS_OWNERSHIP_REQUIRED" };

export type BranchManagementAuthorization =
  | {
      status: "AUTHORIZED";
      businessId: string;
      branchId: string;
      userId: string;
      branchStaffId: string | null;
      isOwner: boolean;
    }
  | { status: "BUSINESS_NOT_FOUND" }
  | { status: "BRANCH_NOT_FOUND" }
  | { status: "INSUFFICIENT_PERMISSION" };

export const acquireBusinessLock = async (
  transaction: Prisma.TransactionClient,
  businessId: string,
): Promise<void> => {
  const lockKey = `business:${businessId.toLowerCase()}`;
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}::text, 0))
  `;
};

export const acquireUserRegistrationLock = async (
  transaction: Prisma.TransactionClient,
  userId: string,
): Promise<void> => {
  const lockKey = `business_register:${userId.toLowerCase()}`;
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}::text, 0))
  `;
};

export const resolveBusinessOwnerAuthorization = async (
  userId: string,
  businessId: string,
): Promise<BusinessOwnerAuthorization> => {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { id: true },
  });
  if (!business) {
    return { status: "BUSINESS_NOT_FOUND" };
  }

  const ownership = await prisma.businessOwnership.findUnique({
    where: {
      businessId_userId: { businessId, userId },
    },
    select: { businessId: true },
  });
  if (!ownership) {
    return { status: "BUSINESS_OWNERSHIP_REQUIRED" };
  }

  return {
    status: "AUTHORIZED",
    businessId,
    userId,
    isOwner: true,
  };
};

export type BusinessReadAuthorization =
  | {
      status: "AUTHORIZED";
      businessId: string;
      userId: string;
      isOwner: boolean;
    }
  | { status: "BUSINESS_NOT_FOUND" }
  | { status: "INSUFFICIENT_PERMISSION" };

/** Authorizes Business Owners or active `BRANCH_MANAGER`s on at least one branch of `businessId`. */
export const resolveBusinessOwnerOrManagerAuthorization = async (
  userId: string,
  businessId: string,
): Promise<BusinessReadAuthorization> => {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { id: true },
  });
  if (!business) {
    return { status: "BUSINESS_NOT_FOUND" };
  }

  const ownership = await prisma.businessOwnership.findUnique({
    where: { businessId_userId: { businessId, userId } },
    select: { businessId: true },
  });
  if (ownership) {
    return { status: "AUTHORIZED", businessId, userId, isOwner: true };
  }

  const branchManager = await prisma.branchStaff.findFirst({
    where: {
      status: "active",
      branch: { businessId },
      member: { is: { userId, businessId } },
      queueRoles: {
        some: { role: QueueStaffRole.BRANCH_MANAGER, revokedAt: null },
      },
    },
    select: { id: true },
  });
  if (!branchManager) {
    return { status: "INSUFFICIENT_PERMISSION" };
  }

  return { status: "AUTHORIZED", businessId, userId, isOwner: false };
};

/**
 * Authorizes Business Owners or active `BRANCH_MANAGER`s scoped to `branchId`
 * inside `businessId`. Cross-business branch guesses never leak existence.
 */
export const resolveBranchManagementAuthorization = async (
  userId: string,
  businessId: string,
  branchId: string,
): Promise<BranchManagementAuthorization> => {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { id: true },
  });
  if (!business) {
    return { status: "BUSINESS_NOT_FOUND" };
  }

  const ownership = await prisma.businessOwnership.findUnique({
    where: {
      businessId_userId: { businessId, userId },
    },
    select: { businessId: true },
  });

  if (ownership) {
    const ownedBranch = await prisma.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    if (!ownedBranch) {
      return { status: "BRANCH_NOT_FOUND" };
    }

    return {
      status: "AUTHORIZED",
      businessId,
      branchId,
      userId,
      branchStaffId: null,
      isOwner: true,
    };
  }

  const staffAuth = await resolveBranchStaffAuthorization(userId, branchId);
  if (staffAuth.status === "AUTHORIZED") {
    const scopedBranch = await prisma.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    if (!scopedBranch) {
      return { status: "INSUFFICIENT_PERMISSION" };
    }

    if (!staffAuth.roles.has(QueueStaffRole.BRANCH_MANAGER)) {
      return { status: "INSUFFICIENT_PERMISSION" };
    }

    return {
      status: "AUTHORIZED",
      businessId,
      branchId,
      userId,
      branchStaffId: staffAuth.branchStaffId,
      isOwner: false,
    };
  }

  const callerManagesOtherBranchInBusiness = await prisma.branchStaff.findFirst({
    where: {
      status: "active",
      branch: { businessId },
      member: { is: { userId, businessId } },
      queueRoles: {
        some: { role: QueueStaffRole.BRANCH_MANAGER, revokedAt: null },
      },
    },
    select: { id: true },
  });

  if (callerManagesOtherBranchInBusiness) {
    const branchInBusiness = await prisma.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    return branchInBusiness
      ? { status: "INSUFFICIENT_PERMISSION" }
      : { status: "BRANCH_NOT_FOUND" };
  }

  return { status: "INSUFFICIENT_PERMISSION" };
};

export const recordBusinessManagementEvent = async (
  transaction: Prisma.TransactionClient,
  input: {
    businessId: string;
    branchId?: string | null;
    entityType: string;
    entityId: string;
    action: string;
    actor: BusinessAuditActor;
    targetUserId?: string | null;
    reason?: string | null;
    previousState?: Prisma.InputJsonValue;
    newState?: Prisma.InputJsonValue;
  },
): Promise<void> => {
  await transaction.businessManagementEvent.create({
    data: {
      businessId: input.businessId,
      ...(input.branchId ? { branchId: input.branchId } : {}),
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      actorType: input.actor.isOwner
        ? QueueAuditActorType.BUSINESS_OWNER
        : QueueAuditActorType.BRANCH_STAFF,
      actorUserId: input.actor.userId,
      actorStaffId: input.actor.branchStaffId,
      ...(input.targetUserId ? { targetUserId: input.targetUserId } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.previousState !== undefined
        ? { previousState: input.previousState }
        : {}),
      ...(input.newState !== undefined ? { newState: input.newState } : {}),
    },
  });
};
