import {
  QueuePermission,
  QueueStaffRole,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";

type Permission = (typeof QueuePermission)[keyof typeof QueuePermission];
type StaffRole = (typeof QueueStaffRole)[keyof typeof QueueStaffRole];

const allPermissions = [
  QueuePermission.MANAGE_SESSIONS,
  QueuePermission.MANAGE_LANES,
  QueuePermission.MANAGE_CAPACITY,
  QueuePermission.REVIEW_REQUESTS,
  QueuePermission.APPROVE_REQUESTS,
  QueuePermission.DECLINE_REQUESTS,
  QueuePermission.CALL_TOKENS,
  QueuePermission.ISSUE_TOKENS,
  QueuePermission.SKIP_TOKENS,
  QueuePermission.CONFIRM_PRESENCE,
  QueuePermission.ASSIGN_STAFF,
  QueuePermission.REASSIGN_STAFF,
  QueuePermission.EXECUTE_SERVICE,
  QueuePermission.CANCEL_ENTRIES,
  QueuePermission.CHECK_IN_APPOINTMENTS,
  QueuePermission.MANAGE_APPOINTMENTS,
] as const satisfies readonly Permission[];

const rolePermissions = {
  [QueueStaffRole.BRANCH_MANAGER]: allPermissions,
  [QueueStaffRole.QUEUE_OPERATOR]: [
    QueuePermission.MANAGE_SESSIONS,
    QueuePermission.MANAGE_LANES,
    QueuePermission.REVIEW_REQUESTS,
    QueuePermission.APPROVE_REQUESTS,
    QueuePermission.DECLINE_REQUESTS,
    QueuePermission.CALL_TOKENS,
    QueuePermission.ISSUE_TOKENS,
    QueuePermission.SKIP_TOKENS,
    QueuePermission.CONFIRM_PRESENCE,
  ],
  [QueueStaffRole.SERVICE_STAFF]: [QueuePermission.EXECUTE_SERVICE],
} satisfies Record<StaffRole, readonly Permission[]>;

export type BranchStaffAuthorization =
  | {
      status: "AUTHORIZED";
      branchId: string;
      branchStaffId: string | null;
      isOwner: boolean;
      roles: ReadonlySet<StaffRole>;
      permissions: ReadonlySet<Permission>;
    }
  | { status: "BRANCH_NOT_FOUND" }
  | { status: "STAFF_MEMBERSHIP_REQUIRED" };

export const resolveBranchStaffAuthorization = async (
  userId: string,
  branchId: string,
): Promise<BranchStaffAuthorization> => {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, businessId: true },
  });
  if (!branch) return { status: "BRANCH_NOT_FOUND" };

  const ownership = await prisma.businessOwnership.findUnique({
    where: {
      businessId_userId: { businessId: branch.businessId, userId },
    },
    select: { businessId: true },
  });
  if (ownership) {
    return {
      status: "AUTHORIZED",
      branchId,
      branchStaffId: null,
      isOwner: true,
      roles: new Set<StaffRole>(),
      permissions: new Set(allPermissions),
    };
  }

  const staff = await prisma.branchStaff.findFirst({
    where: {
      branchId,
      status: "active",
      member: {
        is: { userId, businessId: branch.businessId },
      },
    },
    select: {
      id: true,
      queueRoles: {
        where: { revokedAt: null },
        select: { role: true },
      },
      permissionOverrides: {
        where: { revokedAt: null },
        select: { permission: true, granted: true },
      },
    },
  });
  if (!staff) return { status: "STAFF_MEMBERSHIP_REQUIRED" };

  const roles = new Set(staff.queueRoles.map(({ role }) => role));
  const isBranchManager = roles.has(QueueStaffRole.BRANCH_MANAGER);
  if (isBranchManager) {
    return {
      status: "AUTHORIZED",
      branchId,
      branchStaffId: staff.id,
      isOwner: false,
      roles,
      permissions: new Set(allPermissions),
    };
  }

  const permissions = new Set<Permission>();
  for (const role of roles) {
    for (const permission of rolePermissions[role]) {
      permissions.add(permission);
    }
  }
  for (const override of staff.permissionOverrides) {
    if (override.granted) {
      permissions.add(override.permission);
    } else {
      permissions.delete(override.permission);
    }
  }

  return {
    status: "AUTHORIZED",
    branchId,
    branchStaffId: staff.id,
    isOwner: false,
    roles,
    permissions,
  };
};
