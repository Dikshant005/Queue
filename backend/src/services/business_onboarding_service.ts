import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import {
  BusinessVerificationStatus,
  QueueEntryStatus,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { acquireBranchAppointmentLock } from "./appointment_scheduling_service.js";
import {
  acquireBusinessLock,
  acquireUserRegistrationLock,
  recordBusinessManagementEvent,
} from "./business_authorization_service.js";
import { isBusinessPubliclyVisible } from "./business_visibility.js";
import {
  acquireBranchQueueLock,
  activeSessionStatuses,
} from "./queue_lifecycle_helpers.js";
import type { PaginationQuery } from "../validators/discovery_validator.js";
import type {
  RegisterBusinessBody,
  UpdateBusinessProfileBody,
} from "../validators/business_management_validator.js";

const normalizeBusinessName = (value: string): string =>
  value.trim().replace(/\s+/g, " ").toLowerCase();

const computeRegistrationFingerprint = (input: {
  name: string;
  description: string | null;
  logo: string | null;
  categoryIds: string[];
}): string =>
  createHash("sha256")
    .update(
      JSON.stringify({
        name: normalizeBusinessName(input.name),
        description: input.description,
        logo: input.logo,
        categoryIds: [...input.categoryIds].map((id) => id.toLowerCase()).sort(),
      }),
    )
    .digest("hex");

const ownerBusinessSelect = {
  id: true,
  name: true,
  description: true,
  logo: true,
  status: true,
  verificationStatus: true,
  submittedForReviewAt: true,
  reviewedAt: true,
  rejectionReason: true,
  suspensionReason: true,
  createdAt: true,
  updatedAt: true,
  businessCategories: {
    orderBy: { category: { name: "asc" as const } },
    select: {
      category: { select: { id: true, name: true, icon: true } },
    },
  },
  branches: {
    orderBy: { name: "asc" as const },
    select: {
      id: true,
      name: true,
      city: true,
      isActive: true,
      _count: {
        select: { branchServices: true },
      },
    },
  },
  _count: {
    select: {
      services: true,
      branches: true,
    },
  },
} satisfies Prisma.BusinessSelect;

type OwnerBusinessRecord = Prisma.BusinessGetPayload<{
  select: typeof ownerBusinessSelect;
}>;

const buildProfileCompletion = (business: OwnerBusinessRecord) => {
  const hasName = business.name.trim().length >= 2;
  const hasDescription = Boolean(business.description?.trim());
  const hasCategories = business.businessCategories.length > 0;
  const activeBranches = business.branches.filter((b) => b.isActive);
  const hasActiveBranch = activeBranches.length > 0;
  const hasCatalogServices = business._count.services > 0;
  const hasAssignedBranchService = business.branches.some(
    (b) => b.isActive && b._count.branchServices > 0,
  );

  return {
    hasName,
    hasDescription,
    hasCategories,
    hasActiveBranch,
    hasCatalogServices,
    hasAssignedBranchService,
    isComplete:
      hasName &&
      hasCategories &&
      hasActiveBranch &&
      hasCatalogServices &&
      hasAssignedBranchService,
  };
};

const serializeOwnerBusiness = (business: OwnerBusinessRecord) => {
  const verificationStatus =
    business.verificationStatus ?? BusinessVerificationStatus.DRAFT;
  return {
    id: business.id,
    name: business.name,
    description: business.description,
    logo: business.logo,
    operationalStatus: business.status,
    verificationStatus,
    isVerified: verificationStatus === BusinessVerificationStatus.APPROVED,
    isPubliclyDiscoverable: isBusinessPubliclyVisible({
      status: business.status,
      verificationStatus: business.verificationStatus,
    }),
    submittedForReviewAt: business.submittedForReviewAt,
    reviewedAt: business.reviewedAt,
    rejectionReason: business.rejectionReason,
    suspensionReason: business.suspensionReason,
    categories: business.businessCategories.map(({ category }) => category),
    profileCompletion: buildProfileCompletion(business),
    counts: {
      branches: business._count.branches,
      activeBranches: business.branches.filter((b) => b.isActive).length,
      services: business._count.services,
    },
    createdAt: business.createdAt,
    updatedAt: business.updatedAt,
  };
};

export const registerBusiness = async (
  userId: string,
  input: RegisterBusinessBody,
): Promise<
  | { status: "CREATED" | "REPLAYED"; business: ReturnType<typeof serializeOwnerBusiness> }
  | {
      status:
        | "USER_NOT_FOUND"
        | "USER_INACTIVE"
        | "CATEGORY_NOT_FOUND"
        | "DUPLICATE_BUSINESS_NAME"
        | "IDEMPOTENCY_KEY_CONFLICT";
    }
> => {
  const categoryIds = input.categoryIds ?? [];
  const normalizedName = normalizeBusinessName(input.name);
  const fingerprint = computeRegistrationFingerprint({
    name: input.name,
    description: input.description ?? null,
    logo: input.logo ?? null,
    categoryIds,
  });

  return prisma.$transaction(async (transaction) => {
    await acquireUserRegistrationLock(transaction, userId);

    const user = await transaction.user.findUnique({
      where: { id: userId },
      select: { id: true, status: true },
    });
    if (!user) return { status: "USER_NOT_FOUND" };
    if (user.status !== "active") return { status: "USER_INACTIVE" };

    if (input.idempotencyKey) {
      const existingByKey = await transaction.business.findFirst({
        where: {
          createdByUserId: userId,
          registrationIdempotencyKey: input.idempotencyKey,
        },
        select: {
          registrationFingerprint: true,
          ...ownerBusinessSelect,
        },
      });
      if (existingByKey) {
        if (existingByKey.registrationFingerprint !== fingerprint) {
          return { status: "IDEMPOTENCY_KEY_CONFLICT" };
        }
        return {
          status: "REPLAYED",
          business: serializeOwnerBusiness(existingByKey),
        };
      }
    }

    if (categoryIds.length > 0) {
      const existingCategoryCount = await transaction.category.count({
        where: { id: { in: categoryIds } },
      });
      if (existingCategoryCount !== categoryIds.length) {
        return { status: "CATEGORY_NOT_FOUND" };
      }
    }

    const ownedBusinesses = await transaction.business.findMany({
      where: {
        ownerships: { some: { userId } },
      },
      select: { id: true, name: true },
    });
    const hasDuplicateName = ownedBusinesses.some(
      (existing) => normalizeBusinessName(existing.name) === normalizedName,
    );
    if (hasDuplicateName) {
      return { status: "DUPLICATE_BUSINESS_NAME" };
    }

    const businessId = randomUUID();
    const created = await transaction.business.create({
      data: {
        id: businessId,
        name: input.name.trim(),
        description: input.description ?? null,
        logo: input.logo ?? null,
        // Onboarding always starts non-discoverable & unverified (`DRAFT`).
        status: "inactive",
        verificationStatus: BusinessVerificationStatus.DRAFT,
        createdByUserId: userId,
        registrationIdempotencyKey: input.idempotencyKey ?? null,
        registrationFingerprint: input.idempotencyKey ? fingerprint : null,
        ownerships: {
          create: { userId },
        },
        ...(categoryIds.length > 0
          ? {
              businessCategories: {
                createMany: {
                  data: categoryIds.map((categoryId) => ({ categoryId })),
                },
              },
            }
          : {}),
      },
      select: ownerBusinessSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId: created.id,
      entityType: "BUSINESS",
      entityId: created.id,
      action: "BUSINESS_REGISTERED",
      actor: { userId, branchStaffId: null, isOwner: true },
      newState: {
        name: created.name,
        operationalStatus: created.status,
        verificationStatus: created.verificationStatus,
        categoryIds,
      },
    });

    return {
      status: "CREATED",
      business: serializeOwnerBusiness(created),
    };
  });
};

export const listOwnedBusinesses = async (
  userId: string,
  pagination: PaginationQuery,
) => {
  const where: Prisma.BusinessWhereInput = {
    ownerships: { some: { userId } },
  };
  const [total, rows] = await Promise.all([
    prisma.business.count({ where }),
    prisma.business.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: [{ createdAt: "desc" }, { name: "asc" }],
      select: ownerBusinessSelect,
    }),
  ]);

  const totalPages = Math.ceil(total / pagination.limit);
  return {
    items: rows.map(serializeOwnerBusiness),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages,
      hasNext: pagination.page < totalPages,
    },
  };
};

export const getOwnedBusinessDetails = async (businessId: string) => {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: ownerBusinessSelect,
  });
  if (!business) return null;
  return {
    ...serializeOwnerBusiness(business),
    branches: business.branches.map((branch) => ({
      id: branch.id,
      name: branch.name,
      city: branch.city,
      isActive: branch.isActive,
      assignedServicesCount: branch._count.branchServices,
    })),
  };
};

export const updateOwnedBusinessProfile = async (
  userId: string,
  businessId: string,
  input: UpdateBusinessProfileBody,
): Promise<
  | { status: "OK"; business: ReturnType<typeof serializeOwnerBusiness> }
  | {
      status:
        | "BUSINESS_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "DUPLICATE_BUSINESS_NAME";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const existing = await transaction.business.findUnique({
      where: { id: businessId },
      select: ownerBusinessSelect,
    });
    if (!existing) return { status: "BUSINESS_NOT_FOUND" };

    if (existing.verificationStatus === BusinessVerificationStatus.SUSPENDED) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    if (input.name !== undefined) {
      const normalizedNext = normalizeBusinessName(input.name);
      const otherOwned = await transaction.business.findMany({
        where: {
          id: { not: businessId },
          ownerships: { some: { userId } },
        },
        select: { name: true },
      });
      if (
        otherOwned.some(
          (row) => normalizeBusinessName(row.name) === normalizedNext,
        )
      ) {
        return { status: "DUPLICATE_BUSINESS_NAME" };
      }
    }

    const updated = await transaction.business.update({
      where: { id: businessId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.logo !== undefined ? { logo: input.logo } : {}),
      },
      select: ownerBusinessSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      entityType: "BUSINESS",
      entityId: businessId,
      action: "BUSINESS_UPDATED",
      actor: { userId, branchStaffId: null, isOwner: true },
      previousState: {
        name: existing.name,
        description: existing.description,
        logo: existing.logo,
      },
      newState: {
        name: updated.name,
        description: updated.description,
        logo: updated.logo,
      },
    });

    return {
      status: "OK",
      business: serializeOwnerBusiness(updated),
    };
  });

export const updateOwnedBusinessCategories = async (
  userId: string,
  businessId: string,
  categoryIds: string[],
): Promise<
  | { status: "OK"; business: ReturnType<typeof serializeOwnerBusiness> }
  | { status: "BUSINESS_NOT_FOUND" | "BUSINESS_SUSPENDED" | "CATEGORY_NOT_FOUND" }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const existing = await transaction.business.findUnique({
      where: { id: businessId },
      select: ownerBusinessSelect,
    });
    if (!existing) return { status: "BUSINESS_NOT_FOUND" };

    if (existing.verificationStatus === BusinessVerificationStatus.SUSPENDED) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    if (categoryIds.length > 0) {
      const foundCategories = await transaction.category.count({
        where: { id: { in: categoryIds } },
      });
      if (foundCategories !== categoryIds.length) {
        return { status: "CATEGORY_NOT_FOUND" };
      }
    }

    const previousCategoryIds = existing.businessCategories.map(
      ({ category }) => category.id,
    );

    await transaction.businessCategory.deleteMany({
      where: { businessId },
    });

    if (categoryIds.length > 0) {
      await transaction.businessCategory.createMany({
        data: categoryIds.map((categoryId) => ({ businessId, categoryId })),
      });
    }

    const updated = await transaction.business.findUniqueOrThrow({
      where: { id: businessId },
      select: ownerBusinessSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      entityType: "BUSINESS",
      entityId: businessId,
      action: "BUSINESS_CATEGORIES_UPDATED",
      actor: { userId, branchStaffId: null, isOwner: true },
      previousState: { categoryIds: previousCategoryIds },
      newState: { categoryIds },
    });

    return {
      status: "OK",
      business: serializeOwnerBusiness(updated),
    };
  });

const serializeVerificationSummary = (business: OwnerBusinessRecord) => {
  const status = business.verificationStatus ?? BusinessVerificationStatus.DRAFT;
  const canSubmitForReview =
    status === BusinessVerificationStatus.DRAFT ||
    status === BusinessVerificationStatus.REJECTED;

  return {
    businessId: business.id,
    verificationStatus: status,
    operationalStatus: business.status,
    isVerified: status === BusinessVerificationStatus.APPROVED,
    isPubliclyDiscoverable: isBusinessPubliclyVisible({
      status: business.status,
      verificationStatus: business.verificationStatus,
    }),
    submittedForReviewAt: business.submittedForReviewAt,
    reviewedAt: business.reviewedAt,
    rejectionReason: business.rejectionReason,
    suspensionReason: business.suspensionReason,
    profileCompletion: buildProfileCompletion(business),
    allowedOwnerTransitions: canSubmitForReview
      ? [BusinessVerificationStatus.PENDING_REVIEW]
      : [],
    adminApprovalDeferred: true,
  };
};

export const getOwnedBusinessVerificationStatus = async (businessId: string) => {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: ownerBusinessSelect,
  });
  if (!business) return null;
  return serializeVerificationSummary(business);
};

export const submitBusinessForVerification = async (
  userId: string,
  businessId: string,
): Promise<
  | {
      status: "OK";
      verification: ReturnType<typeof serializeVerificationSummary>;
    }
  | {
      status:
        | "BUSINESS_NOT_FOUND"
        | "INVALID_VERIFICATION_TRANSITION";
      currentStatus?: BusinessVerificationStatus;
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const existing = await transaction.business.findUnique({
      where: { id: businessId },
      select: ownerBusinessSelect,
    });
    if (!existing) return { status: "BUSINESS_NOT_FOUND" };

    const currentStatus =
      existing.verificationStatus ?? BusinessVerificationStatus.DRAFT;

    if (
      currentStatus !== BusinessVerificationStatus.DRAFT &&
      currentStatus !== BusinessVerificationStatus.REJECTED
    ) {
      return {
        status: "INVALID_VERIFICATION_TRANSITION",
        currentStatus,
      };
    }

    const updated = await transaction.business.update({
      where: { id: businessId },
      data: {
        verificationStatus: BusinessVerificationStatus.PENDING_REVIEW,
        submittedForReviewAt: new Date(),
        // Submission never auto-approves or publishes the business.
        status: "inactive",
      },
      select: ownerBusinessSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      entityType: "BUSINESS_VERIFICATION",
      entityId: businessId,
      action: "VERIFICATION_SUBMITTED",
      actor: { userId, branchStaffId: null, isOwner: true },
      previousState: {
        verificationStatus: currentStatus,
        operationalStatus: existing.status,
      },
      newState: {
        verificationStatus: updated.verificationStatus,
        operationalStatus: updated.status,
      },
    });

    return {
      status: "OK",
      verification: serializeVerificationSummary(updated),
    };
  });

export const updateOwnedBusinessStatus = async (
  userId: string,
  businessId: string,
  input: { status: "active" | "inactive"; reason?: string | null },
): Promise<
  | { status: "OK"; business: ReturnType<typeof serializeOwnerBusiness> }
  | {
      status:
        | "BUSINESS_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "BUSINESS_NOT_APPROVED"
        | "BUSINESS_PROFILE_INCOMPLETE"
        | "BUSINESS_HAS_ACTIVE_QUEUE_SESSION"
        | "BUSINESS_HAS_ACTIVE_QUEUE_ENTRIES"
        | "BUSINESS_HAS_FUTURE_APPOINTMENTS";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const existing = await transaction.business.findUnique({
      where: { id: businessId },
      select: ownerBusinessSelect,
    });
    if (!existing) return { status: "BUSINESS_NOT_FOUND" };

    if (existing.verificationStatus === BusinessVerificationStatus.SUSPENDED) {
      return { status: "BUSINESS_SUSPENDED" };
    }
    if (existing.verificationStatus !== BusinessVerificationStatus.APPROVED) {
      return { status: "BUSINESS_NOT_APPROVED" };
    }

    if (input.status === "active") {
      const completion = buildProfileCompletion(existing);
      if (!completion.isComplete) {
        return { status: "BUSINESS_PROFILE_INCOMPLETE" };
      }
    } else if (existing.status === "active") {
      const branchIds = existing.branches.map((b) => b.id).sort();
      for (const branchId of branchIds) {
        await acquireBranchQueueLock(transaction, branchId);
        await acquireBranchAppointmentLock(transaction, branchId);
      }

      if (branchIds.length > 0) {
        const [activeSession, activeEntry, futureAppointment] =
          await Promise.all([
            transaction.queueSession.findFirst({
              where: {
                branchId: { in: branchIds },
                status: { in: [...activeSessionStatuses] },
              },
              select: { id: true },
            }),
            transaction.queueEntry.findFirst({
              where: {
                branchId: { in: branchIds },
                status: {
                  in: [
                    QueueEntryStatus.PENDING_APPROVAL,
                    QueueEntryStatus.WAITING,
                    QueueEntryStatus.CALLED,
                    QueueEntryStatus.READY_FOR_SERVICE,
                    QueueEntryStatus.IN_SERVICE,
                  ],
                },
              },
              select: { id: true },
            }),
            transaction.appointment.findFirst({
              where: {
                branchId: { in: branchIds },
                status: "confirmed",
                scheduledEnd: { gt: new Date() },
              },
              select: { id: true },
            }),
          ]);

        if (activeSession) return { status: "BUSINESS_HAS_ACTIVE_QUEUE_SESSION" };
        if (activeEntry) return { status: "BUSINESS_HAS_ACTIVE_QUEUE_ENTRIES" };
        if (futureAppointment) return { status: "BUSINESS_HAS_FUTURE_APPOINTMENTS" };
      }
    }

    const updated = await transaction.business.update({
      where: { id: businessId },
      data: { status: input.status },
      select: ownerBusinessSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      entityType: "BUSINESS",
      entityId: businessId,
      action:
        input.status === "active"
          ? "BUSINESS_ACTIVATED"
          : "BUSINESS_DEACTIVATED",
      actor: { userId, branchStaffId: null, isOwner: true },
      reason: input.reason ?? null,
      previousState: { status: existing.status },
      newState: { status: updated.status },
    });

    return {
      status: "OK",
      business: serializeOwnerBusiness(updated),
    };
  });
