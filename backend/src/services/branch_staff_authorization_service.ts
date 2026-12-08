import {
  QueuePermission,
  QueueStaffRole,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";

type Permission = (typeof QueuePermission)[keyof typeof QueuePermission];
type StaffRole = (typeof QueueStaffRole)[keyof typeof QueueStaffRole];

export const allPermissions = [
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
  QueuePermission.MANAGE_REVIEWS,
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

export const resolveStaffRolesAndPermissions = (
  queueRoles: Array<{ role: StaffRole }>,
  permissionOverrides: Array<{ permission: Permission; granted: boolean }>,
): { roles: ReadonlySet<StaffRole>; permissions: ReadonlySet<Permission> } => {
  const roles = new Set(queueRoles.map(({ role }) => role));
  if (roles.has(QueueStaffRole.BRANCH_MANAGER)) {
    return { roles, permissions: new Set(allPermissions) };
  }

  const permissions = new Set<Permission>();
  for (const role of roles) {
    for (const permission of rolePermissions[role]) {
      permissions.add(permission);
    }
  }
  for (const override of permissionOverrides) {
    if (override.granted) {
      permissions.add(override.permission);
    } else {
      permissions.delete(override.permission);
    }
  }

  return { roles, permissions };
};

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

  const { roles, permissions } = resolveStaffRolesAndPermissions(
    staff.queueRoles,
    staff.permissionOverrides,
  );

  return {
    status: "AUTHORIZED",
    branchId,
    branchStaffId: staff.id,
    isOwner: false,
    roles,
    permissions,
  };
};

export type BusinessPermissionAuthorization =
  | {
      status: "AUTHORIZED";
      businessId: string;
      isOwner: boolean;
      branchActors: ReadonlyMap<
        string,
        {
          branchStaffId: string | null;
          isOwner: boolean;
          roles: ReadonlySet<StaffRole>;
          permissions: ReadonlySet<Permission>;
        }
      >;
    }
  | { status: "BUSINESS_NOT_FOUND" }
  | { status: "STAFF_MEMBERSHIP_REQUIRED" }
  | { status: "INSUFFICIENT_PERMISSION" };

export const resolveBusinessPermissionAuthorization = async (
  userId: string,
  businessId: string,
  requiredPermission: Permission,
): Promise<BusinessPermissionAuthorization> => {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: {
      id: true,
      branches: { select: { id: true } },
    },
  });
  if (!business) return { status: "BUSINESS_NOT_FOUND" };

  const ownership = await prisma.businessOwnership.findUnique({
    where: {
      businessId_userId: { businessId, userId },
    },
    select: { businessId: true },
  });
  if (ownership) {
    const ownerSet = new Set(allPermissions);
    const emptyRoles = new Set<StaffRole>();
    const branchActors = new Map(
      business.branches.map((branch) => [
        branch.id,
        {
          branchStaffId: null,
          isOwner: true,
          roles: emptyRoles,
          permissions: ownerSet,
        },
      ]),
    );
    return {
      status: "AUTHORIZED",
      businessId,
      isOwner: true,
      branchActors,
    };
  }

  const staffRows = await prisma.branchStaff.findMany({
    where: {
      branch: { businessId },
      status: "active",
      member: {
        is: { userId, businessId },
      },
    },
    select: {
      id: true,
      branchId: true,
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
  if (staffRows.length === 0) {
    return { status: "STAFF_MEMBERSHIP_REQUIRED" };
  }

  const branchActors = new Map<
    string,
    {
      branchStaffId: string | null;
      isOwner: boolean;
      roles: ReadonlySet<StaffRole>;
      permissions: ReadonlySet<Permission>;
    }
  >();
  for (const staff of staffRows) {
    const { roles, permissions } = resolveStaffRolesAndPermissions(
      staff.queueRoles,
      staff.permissionOverrides,
    );
    if (permissions.has(requiredPermission)) {
      branchActors.set(staff.branchId, {
        branchStaffId: staff.id,
        isOwner: false,
        roles,
        permissions,
      });
    }
  }
  if (branchActors.size === 0) {
    return { status: "INSUFFICIENT_PERMISSION" };
  }

  return {
    status: "AUTHORIZED",
    businessId,
    isOwner: false,
    branchActors,
  };
};
