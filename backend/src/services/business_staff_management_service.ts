import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import {
  BusinessVerificationStatus,
  QueuePermission,
  QueueStaffRole,
  StaffInvitationStatus,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { acquireBranchAppointmentLock } from "./appointment_scheduling_service.js";
import {
  recordBusinessManagementEvent,
  type BusinessAuditActor,
} from "./business_authorization_service.js";
import { acquireBranchQueueLock } from "./queue_lifecycle_helpers.js";
import type { PaginationQuery } from "../validators/discovery_validator.js";
import type {
  AddBranchStaffBody,
  CreateStaffInvitationBody,
  UpdateBranchStaffBody,
} from "../validators/business_management_validator.js";

type PermissionOverrideInput = {
  permission: QueuePermission;
  granted: boolean;
};

const ACTIVE_QUEUE_ENTRY_STATUSES = [
  "PENDING_APPROVAL",
  "WAITING",
  "CALLED",
  "READY_FOR_SERVICE",
  "IN_SERVICE",
] as const;

const hashInvitationToken = (rawToken: string): string =>
  createHash("sha256").update(rawToken).digest("hex");

const normalizePhone = (value: string): string => value.trim();

const staffMemberSelect = {
  id: true,
  branchId: true,
  memberId: true,
  status: true,
  member: {
    select: {
      id: true,
      businessId: true,
      userId: true,
      role: true,
      user: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          status: true,
        },
      },
    },
  },
  queueRoles: {
    where: { revokedAt: null },
    orderBy: { role: "asc" as const },
    select: { role: true, grantedAt: true },
  },
  permissionOverrides: {
    where: { revokedAt: null },
    orderBy: { permission: "asc" as const },
    select: { permission: true, granted: true, configuredAt: true },
  },
} satisfies Prisma.BranchStaffSelect;

type StaffMemberRecord = Prisma.BranchStaffGetPayload<{
  select: typeof staffMemberSelect;
}>;

const serializeManagedStaff = (staff: StaffMemberRecord) => ({
  id: staff.id,
  branchStaffId: staff.id,
  memberId: staff.memberId,
  branchId: staff.branchId,
  businessId: staff.member.businessId,
  status: staff.status,
  businessRole: staff.member.role,
  user: staff.member.user,
  roles: staff.queueRoles.map((r) => r.role),
  permissionOverrides: staff.permissionOverrides.map((p) => ({
    permission: p.permission,
    granted: p.granted,
  })),
});

const serializeInvitation = (invitation: {
  id: string;
  businessId: string;
  branchId: string;
  invitedPhone: string;
  invitedUserId: string | null;
  businessRole: string;
  roles: QueueStaffRole[];
  permissionOverrides: Prisma.JsonValue | null;
  status: StaffInvitationStatus;
  expiresAt: Date;
  acceptedAt: Date | null;
  acceptedByUserId: string | null;
  revokedAt: Date | null;
  createdByUserId: string;
  createdAt: Date;
}) => ({
  id: invitation.id,
  businessId: invitation.businessId,
  branchId: invitation.branchId,
  invitedPhone: invitation.invitedPhone,
  invitedUserId: invitation.invitedUserId,
  businessRole: invitation.businessRole,
  roles: invitation.roles,
  permissionOverrides: Array.isArray(invitation.permissionOverrides)
    ? invitation.permissionOverrides
    : [],
  status: invitation.status,
  expiresAt: invitation.expiresAt,
  acceptedAt: invitation.acceptedAt,
  acceptedByUserId: invitation.acceptedByUserId,
  revokedAt: invitation.revokedAt,
  createdByUserId: invitation.createdByUserId,
  createdAt: invitation.createdAt,
});

const parseStoredOverrides = (
  raw: Prisma.JsonValue | null,
): PermissionOverrideInput[] => {
  if (!Array.isArray(raw)) return [];
  const validPermissions = new Set<string>(Object.values(QueuePermission));
  const result: PermissionOverrideInput[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      "permission" in item &&
      "granted" in item &&
      typeof item.permission === "string" &&
      validPermissions.has(item.permission) &&
      item.permission !== QueuePermission.MANAGE_CAPACITY &&
      typeof item.granted === "boolean"
    ) {
      result.push({
        permission: item.permission as QueuePermission,
        granted: item.granted,
      });
    }
  }
  return result;
};

const syncBranchStaffRolesAndOverrides = async (
  transaction: Prisma.TransactionClient,
  branchStaffId: string,
  grantedByStaffId: string | null,
  roles?: QueueStaffRole[],
  permissionOverrides?: PermissionOverrideInput[],
) => {
  const now = new Date();

  if (roles !== undefined) {
    const desiredRoles = new Set(roles);
    const existingRoles = await transaction.branchStaffRole.findMany({
      where: { branchStaffId },
      select: { id: true, role: true, revokedAt: true },
    });

    const rolesToRevoke = existingRoles
      .filter((r) => !desiredRoles.has(r.role) && r.revokedAt === null)
      .map((r) => r.id);
    if (rolesToRevoke.length > 0) {
      await transaction.branchStaffRole.updateMany({
        where: { id: { in: rolesToRevoke } },
        data: { revokedAt: now },
      });
    }

    for (const role of desiredRoles) {
      await transaction.branchStaffRole.upsert({
        where: {
          branchStaffId_role: { branchStaffId, role },
        },
        create: {
          id: randomUUID(),
          branchStaffId,
          role,
          grantedByStaffId,
          grantedAt: now,
          revokedAt: null,
        },
        update: {
          grantedByStaffId,
          grantedAt: now,
          revokedAt: null,
        },
      });
    }
  }

  if (permissionOverrides !== undefined) {
    const desiredMap = new Map(
      permissionOverrides.map((o) => [o.permission, o.granted]),
    );
    const existingOverrides = await transaction.branchPermissionOverride.findMany(
      {
        where: { branchStaffId },
        select: { id: true, permission: true, revokedAt: true },
      },
    );

    const overridesToRevoke = existingOverrides
      .filter((o) => !desiredMap.has(o.permission) && o.revokedAt === null)
      .map((o) => o.id);
    if (overridesToRevoke.length > 0) {
      await transaction.branchPermissionOverride.updateMany({
        where: { id: { in: overridesToRevoke } },
        data: { revokedAt: now },
      });
    }

    for (const [permission, granted] of desiredMap) {
      if (permission === QueuePermission.MANAGE_CAPACITY) {
        continue;
      }
      await transaction.branchPermissionOverride.upsert({
        where: {
          branchStaffId_permission: { branchStaffId, permission },
        },
        create: {
          id: randomUUID(),
          branchStaffId,
          permission,
          granted,
          configuredByStaffId: grantedByStaffId,
          configuredAt: now,
          revokedAt: null,
        },
        update: {
          granted,
          configuredByStaffId: grantedByStaffId,
          configuredAt: now,
          revokedAt: null,
        },
      });
    }
  }
};

const hasActiveStaffWork = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  staffId: string,
): Promise<
  | null
  | "STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS"
  | "STAFF_HAS_ACTIVE_QUEUE_ENTRIES"
> => {
  const apptConflicts = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT appt_svc."id"
    FROM "appointment_services" AS appt_svc
    INNER JOIN "appointments" AS appt
      ON appt."id" = appt_svc."appointment_id"
    WHERE appt."branch_id" = ${branchId}::uuid
      AND appt."status" = 'confirmed'
      AND appt_svc."is_active_slot" = true
      AND appt_svc."assigned_staff_id" = ${staffId}::uuid
      AND appt_svc."scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
    LIMIT 1
  `;
  if (apptConflicts.length > 0) {
    return "STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS";
  }

  const activeQueueCount = await transaction.queueEntry.count({
    where: {
      branchId,
      assignedStaffId: staffId,
      status: { in: [...ACTIVE_QUEUE_ENTRY_STATUSES] },
    },
  });
  if (activeQueueCount > 0) {
    return "STAFF_HAS_ACTIVE_QUEUE_ENTRIES";
  }
  return null;
};

const hasHistoricalStaffAuditReferences = async (
  transaction: Prisma.TransactionClient,
  staffId: string,
): Promise<boolean> => {
  const [
    entryEvents,
    sessionEvents,
    laneEvents,
    capHistory,
    queueConfigEvents,
    apptConfigEvents,
  ] = await Promise.all([
    transaction.queueEntryEvent.findFirst({
      where: { actorStaffId: staffId },
      select: { id: true },
    }),
    transaction.queueSessionEvent.findFirst({
      where: { actorStaffId: staffId },
      select: { id: true },
    }),
    transaction.queueLaneEvent.findFirst({
      where: { actorStaffId: staffId },
      select: { id: true },
    }),
    transaction.queueLaneCapacityHistory.findFirst({
      where: { actorStaffId: staffId },
      select: { id: true },
    }),
    transaction.queueConfigurationEvent.findFirst({
      where: { actorStaffId: staffId },
      select: { id: true },
    }),
    transaction.appointmentConfigurationEvent.findFirst({
      where: { actorStaffId: staffId },
      select: { id: true },
    }),
  ]);
  return Boolean(
    entryEvents ||
      sessionEvents ||
      laneEvents ||
      capHistory ||
      queueConfigEvents ||
      apptConfigEvents,
  );
};

export const listManagedBranchStaff = async (
  businessId: string,
  branchId: string,
  pagination: PaginationQuery,
) => {
  const where: Prisma.BranchStaffWhereInput = {
    branchId,
    branch: { businessId },
    status: { in: ["active", "inactive"] },
  };
  const [total, rows] = await Promise.all([
    prisma.branchStaff.count({ where }),
    prisma.branchStaff.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: [{ status: "asc" }, { member: { user: { fullName: "asc" } } }],
      select: staffMemberSelect,
    }),
  ]);

  const totalPages = Math.ceil(total / pagination.limit);
  return {
    items: rows.map(serializeManagedStaff),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages,
      hasNext: pagination.page < totalPages,
    },
  };
};

export const addBranchStaffMember = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  input: AddBranchStaffBody,
): Promise<
  | { status: "OK"; staff: ReturnType<typeof serializeManagedStaff> }
  | {
      status:
        | "BRANCH_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "OWNER_REQUIRED_FOR_BRANCH_MANAGER"
        | "USER_NOT_FOUND"
        | "USER_INACTIVE"
        | "TARGET_IS_BUSINESS_OWNER"
        | "STAFF_MEMBER_ALREADY_EXISTS";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await transaction.branch.findFirst({
      where: { id: branchId, businessId },
      select: {
        id: true,
        business: { select: { verificationStatus: true } },
      },
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };
    if (
      branch.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    const assigningManager =
      input.roles.includes(QueueStaffRole.BRANCH_MANAGER) ||
      input.businessRole === "manager";
    if (assigningManager && !actor.isOwner) {
      return { status: "OWNER_REQUIRED_FOR_BRANCH_MANAGER" };
    }

    const targetUser = await transaction.user.findUnique({
      where: input.userId
        ? { id: input.userId }
        : { phone: normalizePhone(input.phone!) },
      select: { id: true, status: true },
    });
    if (!targetUser) return { status: "USER_NOT_FOUND" };
    if (targetUser.status !== "active") return { status: "USER_INACTIVE" };

    const targetOwnership = await transaction.businessOwnership.findUnique({
      where: {
        businessId_userId: { businessId, userId: targetUser.id },
      },
      select: { userId: true },
    });
    if (targetOwnership) return { status: "TARGET_IS_BUSINESS_OWNER" };

    const desiredBusinessRole =
      input.businessRole ??
      (input.roles.includes(QueueStaffRole.BRANCH_MANAGER)
        ? "manager"
        : input.roles.includes(QueueStaffRole.QUEUE_OPERATOR)
          ? "operator"
          : "staff");

    const member = await transaction.businessMember.upsert({
      where: {
        userId_businessId: { userId: targetUser.id, businessId },
      },
      create: {
        id: randomUUID(),
        userId: targetUser.id,
        businessId,
        role: desiredBusinessRole,
      },
      update: {},
      select: { id: true, role: true },
    });

    const existingStaff = await transaction.branchStaff.findUnique({
      where: {
        branchId_memberId: { branchId, memberId: member.id },
      },
      select: { id: true, status: true },
    });

    if (existingStaff && existingStaff.status !== "removed") {
      return { status: "STAFF_MEMBER_ALREADY_EXISTS" };
    }

    const branchStaffId = existingStaff
      ? existingStaff.id
      : randomUUID();
    if (existingStaff) {
      await transaction.branchStaff.update({
        where: { id: branchStaffId },
        data: { status: "active" },
      });
    } else {
      await transaction.branchStaff.create({
        data: {
          id: branchStaffId,
          branchId,
          memberId: member.id,
          status: "active",
        },
      });
    }

    await syncBranchStaffRolesAndOverrides(
      transaction,
      branchStaffId,
      actor.branchStaffId,
      input.roles,
      input.permissionOverrides,
    );

    const saved = await transaction.branchStaff.findUniqueOrThrow({
      where: { id: branchStaffId },
      select: staffMemberSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "BRANCH_STAFF",
      entityId: branchStaffId,
      action: "STAFF_ADDED",
      actor,
      targetUserId: targetUser.id,
      reason: input.reason ?? null,
      newState: {
        branchStaffId,
        memberId: member.id,
        businessRole: saved.member.role,
        roles: saved.queueRoles.map((r) => r.role),
        permissionOverrides: saved.permissionOverrides.map((p) => ({
          permission: p.permission,
          granted: p.granted,
        })),
      },
    });

    return {
      status: "OK",
      staff: serializeManagedStaff(saved),
    };
  });

export const updateManagedBranchStaff = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  staffId: string,
  input: UpdateBranchStaffBody,
): Promise<
  | { status: "OK"; staff: ReturnType<typeof serializeManagedStaff> }
  | {
      status:
        | "BRANCH_NOT_FOUND"
        | "STAFF_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "OWNER_REQUIRED_FOR_BRANCH_MANAGER"
        | "CANNOT_MODIFY_SELF_MEMBERSHIP"
        | "USER_INACTIVE"
        | "STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS"
        | "STAFF_HAS_ACTIVE_QUEUE_ENTRIES";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await transaction.branch.findFirst({
      where: { id: branchId, businessId },
      select: {
        id: true,
        business: { select: { verificationStatus: true } },
      },
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };
    if (
      branch.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    const existing = await transaction.branchStaff.findFirst({
      where: {
        id: staffId,
        branchId,
        status: { in: ["active", "inactive"] },
        member: { businessId },
      },
      select: staffMemberSelect,
    });
    if (!existing) return { status: "STAFF_NOT_FOUND" };

    if (!actor.isOwner) {
      if (existing.member.userId === actor.userId) {
        return { status: "CANNOT_MODIFY_SELF_MEMBERSHIP" };
      }
      const targetCurrentlyManager = existing.queueRoles.some(
        (r) => r.role === QueueStaffRole.BRANCH_MANAGER,
      );
      const assigningManager =
        input.roles?.includes(QueueStaffRole.BRANCH_MANAGER) === true ||
        input.businessRole === "manager";
      if (targetCurrentlyManager || assigningManager) {
        return { status: "OWNER_REQUIRED_FOR_BRANCH_MANAGER" };
      }
    }

    if (input.status === "active" && existing.member.user.status !== "active") {
      return { status: "USER_INACTIVE" };
    }
    if (input.status === "inactive" && existing.status !== "inactive") {
      const conflict = await hasActiveStaffWork(transaction, branchId, staffId);
      if (conflict) return { status: conflict };
    }

    if (input.businessRole !== undefined) {
      await transaction.businessMember.update({
        where: { id: existing.memberId },
        data: { role: input.businessRole },
      });
    }

    if (input.status !== undefined) {
      await transaction.branchStaff.update({
        where: { id: staffId },
        data: { status: input.status },
      });
    }

    await syncBranchStaffRolesAndOverrides(
      transaction,
      staffId,
      actor.branchStaffId,
      input.roles,
      input.permissionOverrides,
    );

    const updated = await transaction.branchStaff.findUniqueOrThrow({
      where: { id: staffId },
      select: staffMemberSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "BRANCH_STAFF",
      entityId: staffId,
      action: "STAFF_MEMBERSHIP_UPDATED",
      actor,
      targetUserId: existing.member.userId,
      reason: input.reason ?? null,
      previousState: {
        status: existing.status,
        businessRole: existing.member.role,
        roles: existing.queueRoles.map((r) => r.role),
        permissionOverrides: existing.permissionOverrides.map((p) => ({
          permission: p.permission,
          granted: p.granted,
        })),
      },
      newState: {
        status: updated.status,
        businessRole: updated.member.role,
        roles: updated.queueRoles.map((r) => r.role),
        permissionOverrides: updated.permissionOverrides.map((p) => ({
          permission: p.permission,
          granted: p.granted,
        })),
      },
    });

    return {
      status: "OK",
      staff: serializeManagedStaff(updated),
    };
  });

export const removeManagedBranchStaff = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  staffId: string,
  reason?: string | null,
): Promise<
  | { status: "OK"; data: { branchStaffId: string; removalMode: "REMOVED" | "REVOKED" } }
  | {
      status:
        | "BRANCH_NOT_FOUND"
        | "STAFF_NOT_FOUND"
        | "OWNER_REQUIRED_FOR_BRANCH_MANAGER"
        | "CANNOT_MODIFY_SELF_MEMBERSHIP"
        | "STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS"
        | "STAFF_HAS_ACTIVE_QUEUE_ENTRIES";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await transaction.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const existing = await transaction.branchStaff.findFirst({
      where: {
        id: staffId,
        branchId,
        status: { in: ["active", "inactive"] },
        member: { businessId },
      },
      select: staffMemberSelect,
    });
    if (!existing) return { status: "STAFF_NOT_FOUND" };

    if (!actor.isOwner) {
      if (existing.member.userId === actor.userId) {
        return { status: "CANNOT_MODIFY_SELF_MEMBERSHIP" };
      }
      if (
        existing.queueRoles.some(
          (r) => r.role === QueueStaffRole.BRANCH_MANAGER,
        )
      ) {
        return { status: "OWNER_REQUIRED_FOR_BRANCH_MANAGER" };
      }
    }

    const conflict = await hasActiveStaffWork(transaction, branchId, staffId);
    if (conflict) return { status: conflict };

    const hasAuditHistory = await hasHistoricalStaffAuditReferences(
      transaction,
      staffId,
    );

    const previousSnapshot = {
      status: existing.status,
      businessRole: existing.member.role,
      roles: existing.queueRoles.map((r) => r.role),
      permissionOverrides: existing.permissionOverrides.map((p) => ({
        permission: p.permission,
        granted: p.granted,
      })),
    };

    let removalMode: "REMOVED" | "REVOKED" = "REMOVED";
    if (hasAuditHistory) {
      removalMode = "REVOKED";
      const now = new Date();
      await Promise.all([
        transaction.branchStaff.update({
          where: { id: staffId },
          data: { status: "removed" },
        }),
        transaction.branchStaffRole.updateMany({
          where: { branchStaffId: staffId, revokedAt: null },
          data: { revokedAt: now },
        }),
        transaction.branchPermissionOverride.updateMany({
          where: { branchStaffId: staffId, revokedAt: null },
          data: { revokedAt: now },
        }),
        transaction.staffService.deleteMany({
          where: { branchStaffId: staffId },
        }),
        transaction.staffSchedule.deleteMany({
          where: { branchStaffId: staffId },
        }),
      ]);
    } else {
      await transaction.branchStaff.delete({
        where: { id: staffId },
      });
      const remainingBranches = await transaction.branchStaff.count({
        where: { memberId: existing.memberId },
      });
      if (remainingBranches === 0) {
        await transaction.businessMember.delete({
          where: { id: existing.memberId },
        });
      }
    }

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "BRANCH_STAFF",
      entityId: staffId,
      action: "STAFF_REMOVED",
      actor,
      targetUserId: existing.member.userId,
      reason: reason ?? null,
      previousState: previousSnapshot,
      newState: { removalMode },
    });

    return {
      status: "OK",
      data: { branchStaffId: staffId, removalMode },
    };
  });

export const createBranchStaffInvitation = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  input: CreateStaffInvitationBody,
): Promise<
  | {
      status: "OK";
      invitation: ReturnType<typeof serializeInvitation>;
      invitationToken: string;
      deliveryStatus: "NOT_SENT";
    }
  | {
      status:
        | "BRANCH_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "OWNER_REQUIRED_FOR_BRANCH_MANAGER"
        | "TARGET_IS_BUSINESS_OWNER"
        | "STAFF_MEMBER_ALREADY_EXISTS"
        | "INVITATION_ALREADY_PENDING";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

    const branch = await transaction.branch.findFirst({
      where: { id: branchId, businessId },
      select: {
        id: true,
        business: { select: { verificationStatus: true } },
      },
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };
    if (
      branch.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    const assigningManager =
      input.roles.includes(QueueStaffRole.BRANCH_MANAGER) ||
      input.businessRole === "manager";
    if (assigningManager && !actor.isOwner) {
      return { status: "OWNER_REQUIRED_FOR_BRANCH_MANAGER" };
    }

    const invitedPhone = normalizePhone(input.invitedPhone);
    const existingUser = await transaction.user.findUnique({
      where: { phone: invitedPhone },
      select: { id: true },
    });

    if (existingUser) {
      const isOwner = await transaction.businessOwnership.findUnique({
        where: {
          businessId_userId: { businessId, userId: existingUser.id },
        },
        select: { userId: true },
      });
      if (isOwner) return { status: "TARGET_IS_BUSINESS_OWNER" };

      const existingStaff = await transaction.branchStaff.findFirst({
        where: {
          branchId,
          status: { in: ["active", "inactive"] },
          member: { is: { userId: existingUser.id, businessId } },
        },
        select: { id: true },
      });
      if (existingStaff) return { status: "STAFF_MEMBER_ALREADY_EXISTS" };
    }

    // Auto-expire any stale pending invitation for the same phone before checking uniqueness.
    const now = new Date();
    await transaction.branchStaffInvitation.updateMany({
      where: {
        branchId,
        invitedPhone,
        status: StaffInvitationStatus.PENDING,
        expiresAt: { lte: now },
      },
      data: { status: StaffInvitationStatus.EXPIRED },
    });

    const pendingExisting = await transaction.branchStaffInvitation.findFirst({
      where: {
        branchId,
        invitedPhone,
        status: StaffInvitationStatus.PENDING,
      },
      select: { id: true },
    });
    if (pendingExisting) {
      return { status: "INVITATION_ALREADY_PENDING" };
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = hashInvitationToken(rawToken);
    const expiresAt = new Date(
      now.getTime() + input.expiresInHours * 60 * 60 * 1000,
    );

    const created = await transaction.branchStaffInvitation.create({
      data: {
        id: randomUUID(),
        businessId,
        branchId,
        invitedPhone,
        invitedUserId: existingUser?.id ?? null,
        businessRole: input.businessRole,
        roles: input.roles,
        permissionOverrides:
          input.permissionOverrides as unknown as Prisma.InputJsonValue,
        tokenHash,
        status: StaffInvitationStatus.PENDING,
        expiresAt,
        createdByUserId: actor.userId,
      },
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "STAFF_INVITATION",
      entityId: created.id,
      action: "STAFF_INVITATION_CREATED",
      actor,
      targetUserId: existingUser?.id ?? null,
      reason: input.reason ?? null,
      newState: {
        invitationId: created.id,
        invitedPhone,
        businessRole: created.businessRole,
        roles: created.roles,
        expiresAt: created.expiresAt.toISOString(),
        deliveryStatus: "NOT_SENT",
      },
    });

    return {
      status: "OK",
      invitation: serializeInvitation(created),
      invitationToken: rawToken,
      deliveryStatus: "NOT_SENT",
    };
  });

export const listBranchStaffInvitations = async (
  businessId: string,
  branchId: string,
  pagination: PaginationQuery,
) => {
  await prisma.branchStaffInvitation.updateMany({
    where: {
      branchId,
      businessId,
      status: StaffInvitationStatus.PENDING,
      expiresAt: { lte: new Date() },
    },
    data: { status: StaffInvitationStatus.EXPIRED },
  });

  const where = { branchId, businessId };
  const [total, rows] = await Promise.all([
    prisma.branchStaffInvitation.count({ where }),
    prisma.branchStaffInvitation.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ]);

  const totalPages = Math.ceil(total / pagination.limit);
  return {
    items: rows.map(serializeInvitation),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages,
      hasNext: pagination.page < totalPages,
    },
  };
};

export const revokeBranchStaffInvitation = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  invitationId: string,
): Promise<
  | { status: "OK"; invitation: ReturnType<typeof serializeInvitation> }
  | {
      status:
        | "INVITATION_NOT_FOUND"
        | "INVITATION_NOT_PENDING"
        | "OWNER_REQUIRED_FOR_BRANCH_MANAGER";
    }
> =>
  prisma.$transaction(async (transaction) => {
    const existing = await transaction.branchStaffInvitation.findFirst({
      where: { id: invitationId, branchId, businessId },
    });
    if (!existing) return { status: "INVITATION_NOT_FOUND" };

    if (
      !actor.isOwner &&
      (existing.roles.includes(QueueStaffRole.BRANCH_MANAGER) ||
        existing.businessRole === "manager")
    ) {
      return { status: "OWNER_REQUIRED_FOR_BRANCH_MANAGER" };
    }

    if (existing.status !== StaffInvitationStatus.PENDING) {
      return { status: "INVITATION_NOT_PENDING" };
    }

    const updated = await transaction.branchStaffInvitation.update({
      where: { id: existing.id },
      data: {
        status: StaffInvitationStatus.REVOKED,
        revokedAt: new Date(),
      },
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "STAFF_INVITATION",
      entityId: existing.id,
      action: "STAFF_INVITATION_REVOKED",
      actor,
      targetUserId: existing.invitedUserId,
      previousState: { status: existing.status },
      newState: { status: updated.status },
    });

    return { status: "OK", invitation: serializeInvitation(updated) };
  });

export const acceptBranchStaffInvitation = async (
  userId: string,
  rawToken: string,
): Promise<
  | {
      status: "OK";
      data: {
        invitation: ReturnType<typeof serializeInvitation>;
        staff: ReturnType<typeof serializeManagedStaff>;
      };
    }
  | {
      status:
        | "USER_NOT_FOUND"
        | "USER_INACTIVE"
        | "INVITATION_NOT_FOUND"
        | "INVITATION_EXPIRED"
        | "INVITATION_REVOKED"
        | "INVITATION_ALREADY_USED"
        | "INVITATION_IDENTITY_MISMATCH"
        | "BUSINESS_SUSPENDED"
        | "TARGET_IS_BUSINESS_OWNER"
        | "STAFF_MEMBER_ALREADY_EXISTS";
    }
> => {
  const tokenHash = hashInvitationToken(rawToken);

  return prisma.$transaction(async (transaction) => {
    const lockedInvitations = await transaction.$queryRaw<
      Array<{ id: string }>
    >`
      SELECT "id"
      FROM "branch_staff_invitations"
      WHERE "token_hash" = ${tokenHash}
      FOR UPDATE
    `;
    const locked = lockedInvitations[0];
    if (!locked) return { status: "INVITATION_NOT_FOUND" };

    const invitation = await transaction.branchStaffInvitation.findUnique({
      where: { id: locked.id },
      include: {
        business: { select: { id: true, verificationStatus: true } },
      },
    });
    if (!invitation) return { status: "INVITATION_NOT_FOUND" };

    if (invitation.status === StaffInvitationStatus.REVOKED) {
      return { status: "INVITATION_REVOKED" };
    }
    if (invitation.status === StaffInvitationStatus.ACCEPTED) {
      return { status: "INVITATION_ALREADY_USED" };
    }
    if (invitation.status === StaffInvitationStatus.EXPIRED) {
      return { status: "INVITATION_EXPIRED" };
    }

    const now = new Date();
    if (invitation.expiresAt <= now) {
      await transaction.branchStaffInvitation.update({
        where: { id: invitation.id },
        data: { status: StaffInvitationStatus.EXPIRED },
      });
      return { status: "INVITATION_EXPIRED" };
    }

    const user = await transaction.user.findUnique({
      where: { id: userId },
      select: { id: true, phone: true, status: true },
    });
    if (!user) return { status: "USER_NOT_FOUND" };
    if (user.status !== "active") return { status: "USER_INACTIVE" };

    if (
      normalizePhone(user.phone) !== normalizePhone(invitation.invitedPhone) ||
      (invitation.invitedUserId !== null && invitation.invitedUserId !== user.id)
    ) {
      return { status: "INVITATION_IDENTITY_MISMATCH" };
    }

    if (
      invitation.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    const isOwner = await transaction.businessOwnership.findUnique({
      where: {
        businessId_userId: { businessId: invitation.businessId, userId: user.id },
      },
      select: { userId: true },
    });
    if (isOwner) return { status: "TARGET_IS_BUSINESS_OWNER" };

    await acquireBranchQueueLock(transaction, invitation.branchId);
    await acquireBranchAppointmentLock(transaction, invitation.branchId);

    const member = await transaction.businessMember.upsert({
      where: {
        userId_businessId: {
          userId: user.id,
          businessId: invitation.businessId,
        },
      },
      create: {
        id: randomUUID(),
        userId: user.id,
        businessId: invitation.businessId,
        role: invitation.businessRole,
      },
      update: {},
      select: { id: true },
    });

    const existingStaff = await transaction.branchStaff.findUnique({
      where: {
        branchId_memberId: {
          branchId: invitation.branchId,
          memberId: member.id,
        },
      },
      select: { id: true, status: true },
    });
    if (existingStaff && existingStaff.status !== "removed") {
      return { status: "STAFF_MEMBER_ALREADY_EXISTS" };
    }

    const branchStaffId = existingStaff ? existingStaff.id : randomUUID();
    if (existingStaff) {
      await transaction.branchStaff.update({
        where: { id: branchStaffId },
        data: { status: "active" },
      });
    } else {
      await transaction.branchStaff.create({
        data: {
          id: branchStaffId,
          branchId: invitation.branchId,
          memberId: member.id,
          status: "active",
        },
      });
    }

    const overrides = parseStoredOverrides(invitation.permissionOverrides);
    await syncBranchStaffRolesAndOverrides(
      transaction,
      branchStaffId,
      null,
      invitation.roles,
      overrides,
    );

    const updatedInvitation = await transaction.branchStaffInvitation.update({
      where: { id: invitation.id },
      data: {
        status: StaffInvitationStatus.ACCEPTED,
        acceptedAt: now,
        acceptedByUserId: user.id,
      },
    });

    const staff = await transaction.branchStaff.findUniqueOrThrow({
      where: { id: branchStaffId },
      select: staffMemberSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId: invitation.businessId,
      branchId: invitation.branchId,
      entityType: "STAFF_INVITATION",
      entityId: invitation.id,
      action: "STAFF_INVITATION_ACCEPTED",
      actor: { userId: user.id, branchStaffId, isOwner: false },
      targetUserId: user.id,
      previousState: { status: StaffInvitationStatus.PENDING },
      newState: {
        status: StaffInvitationStatus.ACCEPTED,
        branchStaffId,
        roles: staff.queueRoles.map((r) => r.role),
      },
    });

    return {
      status: "OK",
      data: {
        invitation: serializeInvitation(updatedInvitation),
        staff: serializeManagedStaff(staff),
      },
    };
  });
};
