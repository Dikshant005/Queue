import {
  BusinessVerificationStatus,
  PlatformAdminRole,
  QueuePermission,
  QueueStaffRole,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import {
  allPermissions,
  resolveStaffRolesAndPermissions,
} from "./branch_staff_authorization_service.js";
import { isBusinessPubliclyVisible } from "./business_visibility.js";
import { resolveActivePlatformAdmin } from "./platform_admin_identity_service.js";

export interface OwnedBusinessAccessSummary {
  businessId: string;
  name: string;
  operationalStatus: string;
  verificationStatus: BusinessVerificationStatus;
  isVerified: boolean;
  isPubliclyDiscoverable: boolean;
  branches: Array<{
    branchId: string;
    name: string;
    city: string | null;
    isActive: boolean;
  }>;
  effectivePermissions: QueuePermission[];
}

export interface StaffMembershipAccessSummary {
  branchStaffId: string;
  businessId: string;
  businessName: string;
  businessOperationalStatus: string;
  businessVerificationStatus: BusinessVerificationStatus;
  branchId: string;
  branchName: string;
  branchCity: string | null;
  branchIsActive: boolean;
  businessRole: string;
  roles: QueueStaffRole[];
  effectivePermissions: QueuePermission[];
}

export interface UserAccessContext {
  user: {
    id: string;
    fullName: string;
    phone: string;
    status: string;
  };
  platformAdmin: {
    id: string;
    role: PlatformAdminRole;
  } | null;
  ownedBusinesses: OwnedBusinessAccessSummary[];
  staffMemberships: StaffMembershipAccessSummary[];
}

export type GetUserAccessContextResult =
  | { status: "OK"; data: UserAccessContext }
  | { status: "USER_NOT_FOUND" };

export const getUserAccessContext = async (
  userId: string,
): Promise<GetUserAccessContextResult> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      fullName: true,
      phone: true,
      status: true,
    },
  });

  if (!user) {
    return { status: "USER_NOT_FOUND" };
  }

  if (user.status !== "active") {
    return {
      status: "OK",
      data: {
        user,
        platformAdmin: null,
        ownedBusinesses: [],
        staffMemberships: [],
      },
    };
  }

  const [adminResolution, ownedRows, staffRows] = await Promise.all([
    resolveActivePlatformAdmin(userId),
    prisma.business.findMany({
      where: {
        ownerships: { some: { userId } },
      },
      orderBy: [{ createdAt: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        status: true,
        verificationStatus: true,
        branches: {
          orderBy: [{ name: "asc" }, { id: "asc" }],
          select: {
            id: true,
            name: true,
            city: true,
            isActive: true,
          },
        },
      },
    }),
    prisma.branchStaff.findMany({
      where: {
        status: "active",
        member: {
          is: { userId },
        },
        branch: {
          is: {
            isActive: true,
            business: {
              is: {
                OR: [
                  { verificationStatus: null },
                  {
                    verificationStatus: {
                      not: BusinessVerificationStatus.SUSPENDED,
                    },
                  },
                ],
              },
            },
          },
        },
      },
      orderBy: [
        { branch: { business: { name: "asc" } } },
        { branch: { name: "asc" } },
      ],
      select: {
        id: true,
        branchId: true,
        member: {
          select: {
            businessId: true,
            role: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            city: true,
            isActive: true,
            business: {
              select: {
                id: true,
                name: true,
                status: true,
                verificationStatus: true,
              },
            },
          },
        },
        queueRoles: {
          where: { revokedAt: null },
          orderBy: { role: "asc" },
          select: { role: true },
        },
        permissionOverrides: {
          where: { revokedAt: null },
          select: { permission: true, granted: true },
        },
      },
    }),
  ]);

  const ownerPermissions = [...allPermissions].sort();
  const ownedBusinessIds = new Set(ownedRows.map((business) => business.id));

  const ownedBusinesses: OwnedBusinessAccessSummary[] = ownedRows.map(
    (business) => {
      const verificationStatus =
        business.verificationStatus ?? BusinessVerificationStatus.DRAFT;
      return {
        businessId: business.id,
        name: business.name,
        operationalStatus: business.status,
        verificationStatus,
        isVerified: verificationStatus === BusinessVerificationStatus.APPROVED,
        isPubliclyDiscoverable: isBusinessPubliclyVisible({
          status: business.status,
          verificationStatus: business.verificationStatus,
        }),
        branches: business.branches.map((branch) => ({
          branchId: branch.id,
          name: branch.name,
          city: branch.city,
          isActive: branch.isActive,
        })),
        effectivePermissions: ownerPermissions,
      };
    },
  );

  const staffMemberships: StaffMembershipAccessSummary[] = [];
  for (const staff of staffRows) {
    // Owners already hold full business authority through `ownedBusinesses`.
    if (ownedBusinessIds.has(staff.branch.business.id)) {
      continue;
    }

    const { roles, permissions } = resolveStaffRolesAndPermissions(
      staff.queueRoles,
      staff.permissionOverrides,
    );
    if (roles.size === 0 && permissions.size === 0) {
      continue;
    }

    const verificationStatus =
      staff.branch.business.verificationStatus ??
      BusinessVerificationStatus.DRAFT;

    staffMemberships.push({
      branchStaffId: staff.id,
      businessId: staff.branch.business.id,
      businessName: staff.branch.business.name,
      businessOperationalStatus: staff.branch.business.status,
      businessVerificationStatus: verificationStatus,
      branchId: staff.branch.id,
      branchName: staff.branch.name,
      branchCity: staff.branch.city,
      branchIsActive: staff.branch.isActive,
      businessRole: staff.member.role,
      roles: Array.from(roles).sort(),
      effectivePermissions: Array.from(permissions).sort(),
    });
  }

  return {
    status: "OK",
    data: {
      user,
      platformAdmin:
        adminResolution.status === "AUTHORIZED"
          ? {
              id: adminResolution.admin.id,
              role: adminResolution.admin.role,
            }
          : null,
      ownedBusinesses,
      staffMemberships,
    },
  };
};
