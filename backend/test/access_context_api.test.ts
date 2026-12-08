import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  BusinessVerificationStatus,
  PlatformAdminRole,
  QueuePermission,
  QueueStaffRole,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const resolveTestDatabaseUrl = (): string => {
  const explicit =
    process.env.ACCESS_CONTEXT_TEST_DATABASE_URL ??
    process.env.BUSINESS_MANAGEMENT_TEST_DATABASE_URL ??
    process.env.ADMIN_VERIFICATION_TEST_DATABASE_URL;
  if (explicit) return explicit;
  const fallback = new URL(process.env.DATABASE_URL ?? "");
  fallback.pathname = "/flowguard_test";
  return fallback.toString();
};

const testDatabaseUrl = resolveTestDatabaseUrl();
const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "Access context tests must run against a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");
const { provisionSuperAdmin, revokeSuperAdmin } = await import(
  "../src/services/platform_admin_identity_service.js"
);

const prefix = `access-ctx-${randomUUID().slice(0, 8)}`;
const createdUserIds: string[] = [];
const createdBusinessIds: string[] = [];
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const uniquePhone = (seedNum: number): string => {
  const num = String(610000000 + seedNum + Math.floor(Math.random() * 900000))
    .slice(0, 9)
    .padStart(9, "0");
  return `9${num}`;
};

const createUser = async (
  label: string,
  status: "active" | "inactive" = "active",
): Promise<{ id: string; phone: string; token: string }> => {
  const phone = uniquePhone(createdUserIds.length * 19 + 7);
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix}-${label}`,
      phone,
      status,
    },
    select: { id: true, phone: true },
  });
  createdUserIds.push(user.id);
  const token = await generateAccessToken(user.id);
  return { id: user.id, phone: user.phone, token };
};

const getJson = async (path: string, token?: string) => {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;

  const response = await fetch(`${baseUrl}${path}`, { method: "GET", headers });
  const text = await response.text();
  const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return { status: response.status, body };
};

before(async () => {
  server = app.listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (createdBusinessIds.length > 0) {
    await prisma.business.deleteMany({
      where: { id: { in: createdBusinessIds } },
    });
  }
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
  }
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server!.close((err) => (err ? reject(err) : resolve()));
    });
  }
  await prisma.$disconnect();
});

test("rejects unauthenticated access-context requests with 401", async () => {
  const res = await getJson("/api/v1/auth/access-context");
  assert.equal(res.status, 401);
  assert.equal(res.body.status, "UNAUTHORIZED");
});

test("discovers owned businesses, multiple branch staff roles, overrides, and excludes revoked/inactive/suspended", async () => {
  const owner = await createUser("owner");
  const multiStaff = await createUser("multi-staff");
  const operatorUser = await createUser("operator");
  const serviceStaffUser = await createUser("service-staff");

  const bizA = await prisma.business.create({
    data: {
      name: `${prefix}-Clinic-A`,
      status: "active",
      verificationStatus: BusinessVerificationStatus.APPROVED,
      createdByUserId: owner.id,
      ownerships: { create: { userId: owner.id } },
      branches: {
        create: [
          {
            name: "Main Branch",
            address: "10 MG Road",
            city: "Bengaluru",
            latitude: 12.9716,
            longitude: 77.5946,
            isActive: true,
          },
          {
            name: "Closed Branch",
            address: "20 Brigade Road",
            city: "Bengaluru",
            latitude: 12.9719,
            longitude: 77.6066,
            isActive: false,
          },
        ],
      },
    },
    include: { branches: true },
  });
  createdBusinessIds.push(bizA.id);

  const bizB = await prisma.business.create({
    data: {
      name: `${prefix}-Salon-B`,
      status: "active",
      verificationStatus: BusinessVerificationStatus.APPROVED,
      createdByUserId: owner.id,
      ownerships: { create: { userId: owner.id } },
      branches: {
        create: [
          {
            name: "North Branch",
            address: "50 Indiranagar",
            city: "Bengaluru",
            latitude: 12.9784,
            longitude: 77.6408,
            isActive: true,
          },
        ],
      },
    },
    include: { branches: true },
  });
  createdBusinessIds.push(bizB.id);

  const suspendedBiz = await prisma.business.create({
    data: {
      name: `${prefix}-Suspended-C`,
      status: "inactive",
      verificationStatus: BusinessVerificationStatus.SUSPENDED,
      createdByUserId: owner.id,
      ownerships: { create: { userId: owner.id } },
      branches: {
        create: [
          {
            name: "Suspended Branch",
            address: "99 Park St",
            city: "Kolkata",
            latitude: 22.5535,
            longitude: 88.3521,
            isActive: true,
          },
        ],
      },
    },
    include: { branches: true },
  });
  createdBusinessIds.push(suspendedBiz.id);

  const mainBranch = bizA.branches.find((b) => b.name === "Main Branch")!;
  const closedBranch = bizA.branches.find((b) => b.name === "Closed Branch")!;
  const northBranch = bizB.branches[0];
  const suspendedBranch = suspendedBiz.branches[0];

  // Give multiStaff a personal owned business too (verifies mixed owner + staff)
  const personalBiz = await prisma.business.create({
    data: {
      name: `${prefix}-Personal-D`,
      status: "inactive",
      verificationStatus: BusinessVerificationStatus.DRAFT,
      createdByUserId: multiStaff.id,
      ownerships: { create: { userId: multiStaff.id } },
    },
  });
  createdBusinessIds.push(personalBiz.id);

  // multiStaff: active BRANCH_MANAGER on Main Branch, active QUEUE_OPERATOR+SERVICE_STAFF on North Branch,
  // active staff on Closed Branch (must be excluded), active staff on Suspended Biz (must be excluded)
  const memberA = await prisma.businessMember.create({
    data: { userId: multiStaff.id, businessId: bizA.id, role: "manager" },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: mainBranch.id,
      memberId: memberA.id,
      status: "active",
      queueRoles: {
        create: [
          { role: QueueStaffRole.BRANCH_MANAGER },
          // Revoked SERVICE_STAFF role must not interfere
          { role: QueueStaffRole.SERVICE_STAFF, revokedAt: new Date() },
        ],
      },
    },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: closedBranch.id,
      memberId: memberA.id,
      status: "active",
      queueRoles: { create: [{ role: QueueStaffRole.QUEUE_OPERATOR }] },
    },
  });

  const memberB = await prisma.businessMember.create({
    data: { userId: multiStaff.id, businessId: bizB.id, role: "operator" },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: northBranch.id,
      memberId: memberB.id,
      status: "active",
      queueRoles: {
        create: [
          { role: QueueStaffRole.QUEUE_OPERATOR },
          { role: QueueStaffRole.SERVICE_STAFF },
        ],
      },
    },
  });

  const memberSuspended = await prisma.businessMember.create({
    data: { userId: multiStaff.id, businessId: suspendedBiz.id, role: "staff" },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: suspendedBranch.id,
      memberId: memberSuspended.id,
      status: "active",
      queueRoles: { create: [{ role: QueueStaffRole.SERVICE_STAFF }] },
    },
  });

  // operatorUser: QUEUE_OPERATOR with granted MANAGE_REVIEWS and denied SKIP_TOKENS
  const opMember = await prisma.businessMember.create({
    data: { userId: operatorUser.id, businessId: bizA.id, role: "operator" },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: mainBranch.id,
      memberId: opMember.id,
      status: "active",
      queueRoles: { create: [{ role: QueueStaffRole.QUEUE_OPERATOR }] },
      permissionOverrides: {
        create: [
          { permission: QueuePermission.MANAGE_REVIEWS, granted: true },
          { permission: QueuePermission.SKIP_TOKENS, granted: false },
          // Revoked override must be ignored
          {
            permission: QueuePermission.CANCEL_ENTRIES,
            granted: true,
            revokedAt: new Date(),
          },
        ],
      },
    },
  });

  // serviceStaffUser: active SERVICE_STAFF on Main Branch, inactive on North Branch
  const svcMemberA = await prisma.businessMember.create({
    data: { userId: serviceStaffUser.id, businessId: bizA.id, role: "staff" },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: mainBranch.id,
      memberId: svcMemberA.id,
      status: "active",
      queueRoles: { create: [{ role: QueueStaffRole.SERVICE_STAFF }] },
    },
  });
  const svcMemberB = await prisma.businessMember.create({
    data: { userId: serviceStaffUser.id, businessId: bizB.id, role: "staff" },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: northBranch.id,
      memberId: svcMemberB.id,
      status: "inactive",
      queueRoles: { create: [{ role: QueueStaffRole.SERVICE_STAFF }] },
    },
  });

  // 1. Owner discovery (even with spoofed ?userId= query param, must use JWT user)
  const ownerRes = await getJson(
    `/api/v1/auth/access-context?userId=${serviceStaffUser.id}`,
    owner.token,
  );
  assert.equal(ownerRes.status, 200);
  const ownerData = ownerRes.body.data as {
    user: { id: string };
    platformAdmin: unknown;
    ownedBusinesses: Array<{ businessId: string; branches: Array<{ branchId: string }> }>;
    staffMemberships: unknown[];
  };
  assert.equal(ownerData.user.id, owner.id);
  assert.equal(ownerData.platformAdmin, null);
  assert.equal(ownerData.ownedBusinesses.length, 3);
  assert.equal(ownerData.staffMemberships.length, 0);

  // 2. Multi-role, multi-branch, mixed owner+staff discovery
  const multiRes = await getJson("/api/v1/auth/access-context", multiStaff.token);
  assert.equal(multiRes.status, 200);
  const multiData = multiRes.body.data as {
    ownedBusinesses: Array<{ businessId: string }>;
    staffMemberships: Array<{
      branchId: string;
      roles: string[];
      effectivePermissions: string[];
    }>;
  };
  assert.equal(multiData.ownedBusinesses.length, 1);
  assert.equal(multiData.ownedBusinesses[0].businessId, personalBiz.id);
  // Closed branch & suspended business excluded -> only Main Branch & North Branch
  assert.equal(multiData.staffMemberships.length, 2);
  const mainMembership = multiData.staffMemberships.find(
    (m) => m.branchId === mainBranch.id,
  )!;
  const northMembership = multiData.staffMemberships.find(
    (m) => m.branchId === northBranch.id,
  )!;
  assert.deepEqual(mainMembership.roles, [QueueStaffRole.BRANCH_MANAGER]);
  assert.ok(
    mainMembership.effectivePermissions.includes(QueuePermission.MANAGE_CAPACITY),
  );
  assert.deepEqual(northMembership.roles, [
    QueueStaffRole.QUEUE_OPERATOR,
    QueueStaffRole.SERVICE_STAFF,
  ]);
  assert.ok(
    northMembership.effectivePermissions.includes(QueuePermission.EXECUTE_SERVICE),
  );
  assert.ok(
    northMembership.effectivePermissions.includes(QueuePermission.CALL_TOKENS),
  );

  // 3. Operator with permission overrides
  const opRes = await getJson("/api/v1/auth/access-context", operatorUser.token);
  assert.equal(opRes.status, 200);
  const opData = opRes.body.data as {
    staffMemberships: Array<{
      roles: string[];
      effectivePermissions: string[];
    }>;
  };
  assert.equal(opData.staffMemberships.length, 1);
  assert.deepEqual(opData.staffMemberships[0].roles, [
    QueueStaffRole.QUEUE_OPERATOR,
  ]);
  assert.ok(
    opData.staffMemberships[0].effectivePermissions.includes(
      QueuePermission.MANAGE_REVIEWS,
    ),
  );
  assert.ok(
    !opData.staffMemberships[0].effectivePermissions.includes(
      QueuePermission.SKIP_TOKENS,
    ),
  );
  assert.ok(
    !opData.staffMemberships[0].effectivePermissions.includes(
      QueuePermission.CANCEL_ENTRIES,
    ),
  );

  // 4. Service staff excludes inactive branch membership
  const svcRes = await getJson(
    "/api/v1/auth/access-context",
    serviceStaffUser.token,
  );
  assert.equal(svcRes.status, 200);
  const svcData = svcRes.body.data as {
    staffMemberships: Array<{
      branchId: string;
      roles: string[];
      effectivePermissions: string[];
    }>;
  };
  assert.equal(svcData.staffMemberships.length, 1);
  assert.equal(svcData.staffMemberships[0].branchId, mainBranch.id);
  assert.deepEqual(svcData.staffMemberships[0].roles, [
    QueueStaffRole.SERVICE_STAFF,
  ]);
  assert.deepEqual(svcData.staffMemberships[0].effectivePermissions, [
    QueuePermission.EXECUTE_SERVICE,
  ]);
});

test("excludes fully revoked/removed staff memberships and inactive users", async () => {
  const owner = await createUser("rev-owner");
  const removedUser = await createUser("removed-staff");
  const revokedRolesUser = await createUser("revoked-roles-staff");
  const inactiveUser = await createUser("inactive-user", "inactive");

  const biz = await prisma.business.create({
    data: {
      name: `${prefix}-Rev-Biz`,
      status: "active",
      verificationStatus: BusinessVerificationStatus.APPROVED,
      createdByUserId: owner.id,
      ownerships: { create: { userId: owner.id } },
      branches: {
        create: {
          name: "Alpha Branch",
          address: "1 Test St",
          latitude: 12.9,
          longitude: 77.6,
          isActive: true,
        },
      },
    },
    include: { branches: true },
  });
  createdBusinessIds.push(biz.id);
  const branch = biz.branches[0];

  const removedMember = await prisma.businessMember.create({
    data: { userId: removedUser.id, businessId: biz.id, role: "staff" },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: branch.id,
      memberId: removedMember.id,
      status: "removed",
      queueRoles: { create: [{ role: QueueStaffRole.QUEUE_OPERATOR }] },
    },
  });

  const revokedMember = await prisma.businessMember.create({
    data: { userId: revokedRolesUser.id, businessId: biz.id, role: "staff" },
  });
  await prisma.branchStaff.create({
    data: {
      branchId: branch.id,
      memberId: revokedMember.id,
      status: "active",
      queueRoles: {
        create: [{ role: QueueStaffRole.SERVICE_STAFF, revokedAt: new Date() }],
      },
    },
  });

  const inactiveOwned = await prisma.business.create({
    data: {
      name: `${prefix}-Inactive-Owner-Biz`,
      status: "active",
      verificationStatus: BusinessVerificationStatus.APPROVED,
      createdByUserId: inactiveUser.id,
      ownerships: { create: { userId: inactiveUser.id } },
    },
  });
  createdBusinessIds.push(inactiveOwned.id);

  const removedRes = await getJson("/api/v1/auth/access-context", removedUser.token);
  assert.equal(removedRes.status, 200);
  assert.deepEqual(
    (removedRes.body.data as { staffMemberships: unknown[] }).staffMemberships,
    [],
  );

  const revokedRes = await getJson(
    "/api/v1/auth/access-context",
    revokedRolesUser.token,
  );
  assert.equal(revokedRes.status, 200);
  assert.deepEqual(
    (revokedRes.body.data as { staffMemberships: unknown[] }).staffMemberships,
    [],
  );

  const inactiveRes = await getJson(
    "/api/v1/auth/access-context",
    inactiveUser.token,
  );
  assert.equal(inactiveRes.status, 200);
  const inactiveData = inactiveRes.body.data as {
    platformAdmin: unknown;
    ownedBusinesses: unknown[];
    staffMemberships: unknown[];
  };
  assert.equal(inactiveData.platformAdmin, null);
  assert.deepEqual(inactiveData.ownedBusinesses, []);
  assert.deepEqual(inactiveData.staffMemberships, []);
});

test("identifies active SUPER_ADMIN independently of business ownership and drops revoked admin", async () => {
  const adminUser = await createUser("super-admin");

  const provisioned = await provisionSuperAdmin({
    userId: adminUser.id,
    note: "test super admin",
  });
  assert.equal(provisioned.status, "OK");

  const activeRes = await getJson("/api/v1/auth/access-context", adminUser.token);
  assert.equal(activeRes.status, 200);
  const activeData = activeRes.body.data as {
    platformAdmin: { id: string; role: string } | null;
    ownedBusinesses: unknown[];
    staffMemberships: unknown[];
  };
  assert.equal(activeData.platformAdmin?.role, PlatformAdminRole.SUPER_ADMIN);
  assert.equal(activeData.ownedBusinesses.length, 0);
  assert.equal(activeData.staffMemberships.length, 0);

  const revoked = await revokeSuperAdmin({
    userId: adminUser.id,
    reason: "test revocation",
  });
  assert.equal(revoked.status, "OK");

  const revokedRes = await getJson("/api/v1/auth/access-context", adminUser.token);
  assert.equal(revokedRes.status, 200);
  assert.equal(
    (revokedRes.body.data as { platformAdmin: unknown }).platformAdmin,
    null,
  );
});
