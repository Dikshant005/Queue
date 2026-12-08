import type { Prisma } from "../../generated/prisma/client.js";
import {
  BusinessVerificationStatus,
  PlatformAdminAuditAction,
  QueueEntryStatus,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { acquireBranchAppointmentLock } from "./appointment_scheduling_service.js";
import { acquireBusinessLock } from "./business_authorization_service.js";
import { isBusinessPubliclyVisible } from "./business_visibility.js";
import {
  appendPlatformAdminAuditEvent,
  type PlatformAdminActor,
} from "./platform_admin_identity_service.js";
import {
  acquireBranchQueueLock,
  activeSessionStatuses,
} from "./queue_lifecycle_helpers.js";
import type {
  AdminAuditEventsQuery,
  AdminVerificationQueueQuery,
  ApproveVerificationBody,
  ReinstateBusinessBody,
  RejectVerificationBody,
  SuspendBusinessBody,
} from "../validators/admin_business_validator.js";

const ACTIVE_QUEUE_ENTRY_STATUSES: QueueEntryStatus[] = [
  QueueEntryStatus.PENDING_APPROVAL,
  QueueEntryStatus.WAITING,
  QueueEntryStatus.CALLED,
  QueueEntryStatus.READY_FOR_SERVICE,
  QueueEntryStatus.IN_SERVICE,
];

const adminBusinessSummarySelect = {
  id: true,
  name: true,
  description: true,
  logo: true,
  status: true,
  verificationStatus: true,
  submittedForReviewAt: true,
  reviewedAt: true,
  reviewedByAdminId: true,
  rejectionReason: true,
  suspensionReason: true,
  suspendedAt: true,
  suspendedByAdminId: true,
  reinstatedAt: true,
  reinstatedByAdminId: true,
  createdAt: true,
  updatedAt: true,
  businessCategories: {
    orderBy: { category: { name: "asc" as const } },
    select: {
      category: { select: { id: true, name: true, icon: true } },
    },
  },
  ownerships: {
    orderBy: { createdAt: "asc" as const },
    select: {
      createdAt: true,
      user: {
        select: {
          id: true,
          fullName: true,
        },
      },
    },
  },
  branches: {
    orderBy: [{ name: "asc" as const }, { id: "asc" as const }],
    select: {
      id: true,
      name: true,
      address: true,
      city: true,
      latitude: true,
      longitude: true,
      isActive: true,
      queueConfiguration: {
        select: { operatingModel: true, timezone: true },
      },
      appointmentConfiguration: {
        select: { acceptsAppointments: true, timezone: true },
      },
      _count: {
        select: { branchServices: true },
      },
    },
  },
  services: {
    orderBy: [{ name: "asc" as const }, { id: "asc" as const }],
    select: {
      id: true,
      name: true,
      description: true,
      branchServices: {
        orderBy: { id: "asc" as const },
        select: {
          id: true,
          branchId: true,
          price: true,
          durationMinutes: true,
          queueEnabled: true,
          appointmentEnabled: true,
          isActive: true,
        },
      },
    },
  },
  _count: {
    select: {
      branches: true,
      services: true,
    },
  },
} satisfies Prisma.BusinessSelect;

type AdminBusinessRecord = Prisma.BusinessGetPayload<{
  select: typeof adminBusinessSummarySelect;
}>;

const buildAdminProfileCompletion = (business: AdminBusinessRecord) => {
  const hasName = business.name.trim().length >= 2;
  const hasDescription = Boolean(business.description?.trim());
  const hasCategories = business.businessCategories.length > 0;
  const activeBranches = business.branches.filter((b) => b.isActive);
  const hasActiveBranch = activeBranches.length > 0;
  const hasCatalogServices = business._count.services > 0;
  const hasAssignedBranchService = business.branches.some(
    (b) => b.isActive && b._count.branchServices > 0,
  );

  const missingRequirements: string[] = [];
  if (!hasName) missingRequirements.push("BUSINESS_NAME");
  if (!hasCategories) missingRequirements.push("BUSINESS_CATEGORY");
  if (!hasActiveBranch) missingRequirements.push("ACTIVE_BRANCH");
  if (!hasCatalogServices) missingRequirements.push("CATALOG_SERVICE");
  if (!hasAssignedBranchService) missingRequirements.push("ACTIVE_BRANCH_SERVICE");

  return {
    hasName,
    hasDescription,
    hasCategories,
    hasActiveBranch,
    hasCatalogServices,
    hasAssignedBranchService,
    isComplete: missingRequirements.length === 0,
    missingRequirements,
  };
};

const serializeAdminBusinessSummary = (business: AdminBusinessRecord) => {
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
    reviewedByAdminId: business.reviewedByAdminId,
    rejectionReason: business.rejectionReason,
    suspensionReason: business.suspensionReason,
    suspendedAt: business.suspendedAt,
    suspendedByAdminId: business.suspendedByAdminId,
    reinstatedAt: business.reinstatedAt,
    reinstatedByAdminId: business.reinstatedByAdminId,
    categories: business.businessCategories.map(({ category }) => category),
    owners: business.ownerships.map((ownership) => ({
      userId: ownership.user.id,
      fullName: ownership.user.fullName,
      assignedAt: ownership.createdAt,
    })),
    profileCompletion: buildAdminProfileCompletion(business),
    counts: {
      branches: business._count.branches,
      activeBranches: business.branches.filter((b) => b.isActive).length,
      services: business._count.services,
    },
    createdAt: business.createdAt,
    updatedAt: business.updatedAt,
  };
};

const serializeAdminBusinessDetail = async (business: AdminBusinessRecord) => {
  const [ownerSubmissions, adminReviews] = await Promise.all([
    prisma.businessManagementEvent.findMany({
      where: {
        businessId: business.id,
        action: "VERIFICATION_SUBMITTED",
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 25,
      select: {
        id: true,
        action: true,
        actorUserId: true,
        previousState: true,
        newState: true,
        createdAt: true,
      },
    }),
    prisma.platformAdminAuditEvent.findMany({
      where: { businessId: business.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 25,
      select: {
        id: true,
        action: true,
        actorAdminId: true,
        actorUserId: true,
        previousVerificationStatus: true,
        newVerificationStatus: true,
        previousOperationalStatus: true,
        newOperationalStatus: true,
        reason: true,
        correlationId: true,
        createdAt: true,
      },
    }),
  ]);

  return {
    ...serializeAdminBusinessSummary(business),
    branches: business.branches.map((branch) => ({
      id: branch.id,
      name: branch.name,
      address: branch.address,
      city: branch.city,
      latitude: branch.latitude.toNumber(),
      longitude: branch.longitude.toNumber(),
      isActive: branch.isActive,
      queueConfigured: branch.queueConfiguration !== null,
      appointmentsConfigured:
        branch.appointmentConfiguration?.acceptsAppointments ?? false,
      assignedServicesCount: branch._count.branchServices,
    })),
    services: business.services.map((service) => ({
      id: service.id,
      serviceId: service.id,
      name: service.name,
      description: service.description,
      branchAssignments: service.branchServices.map((bs) => ({
        branchServiceId: bs.id,
        branchId: bs.branchId,
        price: bs.price.toNumber(),
        durationMinutes: bs.durationMinutes,
        queueEnabled: bs.queueEnabled,
        appointmentEnabled: bs.appointmentEnabled,
        isActive: bs.isActive,
      })),
    })),
    submissionHistory: {
      ownerSubmissions,
      adminReviews,
    },
  };
};

export const listAdminVerificationQueue = async (
  query: AdminVerificationQueueQuery,
) => {
  const submittedRange: Prisma.DateTimeNullableFilter | undefined =
    query.submittedFrom || query.submittedTo
      ? {
          ...(query.submittedFrom ? { gte: query.submittedFrom } : {}),
          ...(query.submittedTo ? { lte: query.submittedTo } : {}),
        }
      : undefined;

  const where: Prisma.BusinessWhereInput = {
    verificationStatus: query.status,
    ...(query.categoryId
      ? { businessCategories: { some: { categoryId: query.categoryId } } }
      : {}),
    ...(submittedRange ? { submittedForReviewAt: submittedRange } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.business.count({ where }),
    prisma.business.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: [
        { submittedForReviewAt: { sort: "asc", nulls: "last" } },
        { createdAt: "asc" },
        { id: "asc" },
      ],
      select: adminBusinessSummarySelect,
    }),
  ]);

  const totalPages = Math.ceil(total / query.limit);
  return {
    items: rows.map(serializeAdminBusinessSummary),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
    },
  };
};

export const getAdminBusinessDetail = async (businessId: string) => {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: adminBusinessSummarySelect,
  });
  if (!business) return null;
  return serializeAdminBusinessDetail(business);
};

export const approveBusinessVerification = async (
  actor: PlatformAdminActor,
  businessId: string,
  input: ApproveVerificationBody,
): Promise<
  | {
      status: "OK";
      business: ReturnType<typeof serializeAdminBusinessSummary>;
    }
  | {
      status:
        | "BUSINESS_NOT_FOUND"
        | "INVALID_VERIFICATION_TRANSITION"
        | "BUSINESS_PROFILE_INCOMPLETE";
      currentStatus?: BusinessVerificationStatus | null;
      missingRequirements?: string[];
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const lockedRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "businesses" WHERE "id" = ${businessId}::uuid FOR UPDATE
    `;
    if (lockedRows.length === 0) {
      return { status: "BUSINESS_NOT_FOUND" };
    }

    const current = await transaction.business.findUnique({
      where: { id: businessId },
      select: adminBusinessSummarySelect,
    });
    if (!current) return { status: "BUSINESS_NOT_FOUND" };

    if (current.verificationStatus !== BusinessVerificationStatus.PENDING_REVIEW) {
      return {
        status: "INVALID_VERIFICATION_TRANSITION",
        currentStatus: current.verificationStatus,
      };
    }

    const completion = buildAdminProfileCompletion(current);
    if (!completion.isComplete) {
      return {
        status: "BUSINESS_PROFILE_INCOMPLETE",
        missingRequirements: completion.missingRequirements,
      };
    }

    const nextOperationalStatus = input.activateBusiness ? "active" : current.status;
    const now = new Date();

    const updated = await transaction.business.update({
      where: { id: businessId },
      data: {
        verificationStatus: BusinessVerificationStatus.APPROVED,
        status: nextOperationalStatus,
        reviewedAt: now,
        reviewedByAdminId: actor.adminId,
        rejectionReason: null,
      },
      select: adminBusinessSummarySelect,
    });

    await appendPlatformAdminAuditEvent(transaction, {
      actorAdminId: actor.adminId,
      actorUserId: actor.userId,
      businessId,
      action: PlatformAdminAuditAction.VERIFICATION_APPROVED,
      previousVerificationStatus: current.verificationStatus,
      newVerificationStatus: updated.verificationStatus,
      previousOperationalStatus: current.status,
      newOperationalStatus: updated.status,
      reason: input.note ?? null,
      correlationId: actor.correlationId,
      metadata: { activateBusiness: input.activateBusiness },
    });

    return {
      status: "OK",
      business: serializeAdminBusinessSummary(updated),
    };
  });

export const rejectBusinessVerification = async (
  actor: PlatformAdminActor,
  businessId: string,
  input: RejectVerificationBody,
): Promise<
  | {
      status: "OK";
      business: ReturnType<typeof serializeAdminBusinessSummary>;
    }
  | {
      status: "BUSINESS_NOT_FOUND" | "INVALID_VERIFICATION_TRANSITION";
      currentStatus?: BusinessVerificationStatus | null;
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const lockedRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "businesses" WHERE "id" = ${businessId}::uuid FOR UPDATE
    `;
    if (lockedRows.length === 0) {
      return { status: "BUSINESS_NOT_FOUND" };
    }

    const current = await transaction.business.findUnique({
      where: { id: businessId },
      select: adminBusinessSummarySelect,
    });
    if (!current) return { status: "BUSINESS_NOT_FOUND" };

    if (current.verificationStatus !== BusinessVerificationStatus.PENDING_REVIEW) {
      return {
        status: "INVALID_VERIFICATION_TRANSITION",
        currentStatus: current.verificationStatus,
      };
    }

    const now = new Date();
    const updated = await transaction.business.update({
      where: { id: businessId },
      data: {
        verificationStatus: BusinessVerificationStatus.REJECTED,
        status: "inactive",
        rejectionReason: input.reason,
        reviewedAt: now,
        reviewedByAdminId: actor.adminId,
      },
      select: adminBusinessSummarySelect,
    });

    await appendPlatformAdminAuditEvent(transaction, {
      actorAdminId: actor.adminId,
      actorUserId: actor.userId,
      businessId,
      action: PlatformAdminAuditAction.VERIFICATION_REJECTED,
      previousVerificationStatus: current.verificationStatus,
      newVerificationStatus: updated.verificationStatus,
      previousOperationalStatus: current.status,
      newOperationalStatus: updated.status,
      reason: input.reason,
      correlationId: actor.correlationId,
    });

    return {
      status: "OK",
      business: serializeAdminBusinessSummary(updated),
    };
  });

export const suspendBusinessByAdmin = async (
  actor: PlatformAdminActor,
  businessId: string,
  input: SuspendBusinessBody,
): Promise<
  | {
      status: "OK";
      business: ReturnType<typeof serializeAdminBusinessSummary>;
    }
  | {
      status:
        | "BUSINESS_NOT_FOUND"
        | "INVALID_VERIFICATION_TRANSITION"
        | "BUSINESS_HAS_ACTIVE_QUEUE_SESSION"
        | "BUSINESS_HAS_ACTIVE_QUEUE_ENTRIES"
        | "BUSINESS_HAS_FUTURE_APPOINTMENTS";
      currentStatus?: BusinessVerificationStatus | null;
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const lockedRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "businesses" WHERE "id" = ${businessId}::uuid FOR UPDATE
    `;
    if (lockedRows.length === 0) {
      return { status: "BUSINESS_NOT_FOUND" };
    }

    const current = await transaction.business.findUnique({
      where: { id: businessId },
      select: adminBusinessSummarySelect,
    });
    if (!current) return { status: "BUSINESS_NOT_FOUND" };

    if (current.verificationStatus !== BusinessVerificationStatus.APPROVED) {
      return {
        status: "INVALID_VERIFICATION_TRANSITION",
        currentStatus: current.verificationStatus,
      };
    }

    const branchIds = [...current.branches].map((b) => b.id).sort();
    for (const branchId of branchIds) {
      await acquireBranchQueueLock(transaction, branchId);
      await acquireBranchAppointmentLock(transaction, branchId);
    }

    if (branchIds.length > 0) {
      const [activeSession, activeEntry, futureAppointment] = await Promise.all([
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
            status: { in: ACTIVE_QUEUE_ENTRY_STATUSES },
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

    const now = new Date();
    const updated = await transaction.business.update({
      where: { id: businessId },
      data: {
        verificationStatus: BusinessVerificationStatus.SUSPENDED,
        status: "inactive",
        suspensionReason: input.reason,
        suspendedAt: now,
        suspendedByAdminId: actor.adminId,
        reviewedAt: now,
        reviewedByAdminId: actor.adminId,
      },
      select: adminBusinessSummarySelect,
    });

    await appendPlatformAdminAuditEvent(transaction, {
      actorAdminId: actor.adminId,
      actorUserId: actor.userId,
      businessId,
      action: PlatformAdminAuditAction.BUSINESS_SUSPENDED,
      previousVerificationStatus: current.verificationStatus,
      newVerificationStatus: updated.verificationStatus,
      previousOperationalStatus: current.status,
      newOperationalStatus: updated.status,
      reason: input.reason,
      correlationId: actor.correlationId,
    });

    return {
      status: "OK",
      business: serializeAdminBusinessSummary(updated),
    };
  });

export const reinstateBusinessByAdmin = async (
  actor: PlatformAdminActor,
  businessId: string,
  input: ReinstateBusinessBody,
): Promise<
  | {
      status: "OK";
      business: ReturnType<typeof serializeAdminBusinessSummary>;
    }
  | {
      status: "BUSINESS_NOT_FOUND" | "INVALID_VERIFICATION_TRANSITION";
      currentStatus?: BusinessVerificationStatus | null;
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const lockedRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "businesses" WHERE "id" = ${businessId}::uuid FOR UPDATE
    `;
    if (lockedRows.length === 0) {
      return { status: "BUSINESS_NOT_FOUND" };
    }

    const current = await transaction.business.findUnique({
      where: { id: businessId },
      select: adminBusinessSummarySelect,
    });
    if (!current) return { status: "BUSINESS_NOT_FOUND" };

    if (current.verificationStatus !== BusinessVerificationStatus.SUSPENDED) {
      return {
        status: "INVALID_VERIFICATION_TRANSITION",
        currentStatus: current.verificationStatus,
      };
    }

    const now = new Date();
    // Reinstatement restores APPROVED status while keeping operational status inactive until explicit activation.
    const updated = await transaction.business.update({
      where: { id: businessId },
      data: {
        verificationStatus: BusinessVerificationStatus.APPROVED,
        status: "inactive",
        suspensionReason: null,
        reinstatedAt: now,
        reinstatedByAdminId: actor.adminId,
        reviewedAt: now,
        reviewedByAdminId: actor.adminId,
      },
      select: adminBusinessSummarySelect,
    });

    await appendPlatformAdminAuditEvent(transaction, {
      actorAdminId: actor.adminId,
      actorUserId: actor.userId,
      businessId,
      action: PlatformAdminAuditAction.BUSINESS_REINSTATED,
      previousVerificationStatus: current.verificationStatus,
      newVerificationStatus: updated.verificationStatus,
      previousOperationalStatus: current.status,
      newOperationalStatus: updated.status,
      reason: input.note ?? null,
      correlationId: actor.correlationId,
      metadata: {
        previousSuspensionReason: current.suspensionReason,
      },
    });

    return {
      status: "OK",
      business: serializeAdminBusinessSummary(updated),
    };
  });

export const listPlatformAdminAuditEvents = async (
  query: AdminAuditEventsQuery,
) => {
  const where: Prisma.PlatformAdminAuditEventWhereInput = {
    ...(query.businessId ? { businessId: query.businessId } : {}),
    ...(query.actorAdminId ? { actorAdminId: query.actorAdminId } : {}),
    ...(query.action ? { action: query.action } : {}),
  };

  const [total, events] = await Promise.all([
    prisma.platformAdminAuditEvent.count({ where }),
    prisma.platformAdminAuditEvent.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        actorAdminId: true,
        actorUserId: true,
        targetUserId: true,
        businessId: true,
        action: true,
        previousVerificationStatus: true,
        newVerificationStatus: true,
        previousOperationalStatus: true,
        newOperationalStatus: true,
        reason: true,
        correlationId: true,
        metadata: true,
        createdAt: true,
      },
    }),
  ]);

  const totalPages = Math.ceil(total / query.limit);
  return {
    items: events,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
    },
  };
};
