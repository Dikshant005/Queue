import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  QueuePermission,
  QueueStaffRole,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.QUEUE_STAFF_TEST_DATABASE_URL ??
  process.env.QUEUE_INFO_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_STAFF_TEST_DATABASE_URL or QUEUE_INFO_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The queue staff test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

type QueueFixture = {
  businessId: string;
  branchId: string;
  branchServiceId: string;
  laneId: string;
  sessionId: string;
  sessionLaneId: string;
};

type StaffOptions = {
  status?: string;
  roles?: Array<{
    role: (typeof QueueStaffRole)[keyof typeof QueueStaffRole];
    revokedAt?: Date | null;
  }>;
  overrides?: Array<{
    permission: (typeof QueuePermission)[keyof typeof QueuePermission];
    granted: boolean;
    revokedAt?: Date | null;
  }>;
};

type StaffFixture = {
  userId: string;
  branchStaffId: string;
};

const prefix = `queue-staff-test-${randomUUID()}`;
const fixtures: QueueFixture[] = [];
const branchIds: string[] = [];
const businessIds: string[] = [];
const serviceIds: string[] = [];
const userIds: string[] = [];
const tokens = new Map<string, string>();
let branchA: QueueFixture;
let branchB: QueueFixture;
let branchBEntryId: string;
let queueOperator: StaffFixture;
let otherBranchOperator: StaffFixture;
let inactiveStaff: StaffFixture;
let serviceStaff: StaffFixture;
let serviceStaffWithGrant: StaffFixture;
let serviceStaffWithRevokedGrant: StaffFixture;
let operatorWithRevoke: StaffFixture;
let operatorWithRevokedRole: StaffFixture;
let multipleRoles: StaffFixture;
let managerWithRevoke: StaffFixture;
let owner: StaffFixture;
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const createUser = async (label: string): Promise<string> => {
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix}-${label}`,
      phone: `${prefix}-${label}`,
    },
    select: { id: true },
  });
  userIds.push(user.id);
  return user.id;
};

const createQueueFixture = async (label: string): Promise<QueueFixture> => {
  const businessId = randomUUID();
  const branchId = randomUUID();
  const serviceId = randomUUID();
  const branchServiceId = randomUUID();
  const laneId = randomUUID();
  const sessionId = randomUUID();
  const sessionLaneId = randomUUID();
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  await prisma.$transaction(async (transaction) => {
    await transaction.business.create({
      data: {
        id: businessId,
        name: `${prefix}-${label}-business`,
        status: "active",
      },
    });
    await transaction.branch.create({
      data: {
        id: branchId,
        businessId,
        name: `${prefix}-${label}-branch`,
        address: "Queue staff test",
        latitude: 0,
        longitude: 0,
        isActive: true,
      },
    });
    await transaction.service.create({
      data: {
        id: serviceId,
        businessId,
        name: `${prefix}-${label}-service`,
      },
    });
    await transaction.branchService.create({
      data: {
        id: branchServiceId,
        branchId,
        serviceId,
        price: 27.5,
        durationMinutes: 25,
        queueEnabled: true,
        isActive: true,
      },
    });
    await transaction.queueBranchConfiguration.create({
      data: {
        id: randomUUID(),
        branchId,
        operatingModel: "VISIT",
        timezone: "UTC",
        closingTime: new Date("1970-01-01T22:00:00.000Z"),
      },
    });
    await transaction.queueLane.create({
      data: {
        id: laneId,
        branchId,
        kind: "VISIT",
        name: `${prefix}-${label}-lane`,
        capacity: 10,
        tokenPrefix: `Q${label.toUpperCase()}`,
      },
    });
    await transaction.queueSession.create({
      data: {
        id: sessionId,
        branchId,
        sessionDate,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 60 * 60_000),
        openedAt: now,
        status: "open",
      },
    });
    await transaction.queueSessionLane.create({
      data: {
        id: sessionLaneId,
        sessionId,
        laneId,
        branchId,
        capacity: 10,
        tokenPrefix: `Q${label.toUpperCase()}`,
      },
    });
  });

  const fixture = {
    businessId,
    branchId,
    branchServiceId,
    laneId,
    sessionId,
    sessionLaneId,
  };
  fixtures.push(fixture);
  branchIds.push(branchId);
  businessIds.push(businessId);
  serviceIds.push(serviceId);
  return fixture;
};

const createPendingEntry = async (
  fixture: QueueFixture,
  label: string,
  id: string,
  createdAt: Date,
) => {
  const customerId = await createUser(`${label}-customer`);
  const entry = await prisma.queueEntry.create({
    data: {
      id,
      branchId: fixture.branchId,
      queueLaneId: fixture.laneId,
      sessionLaneId: fixture.sessionLaneId,
      customerId,
      entryType: "CUSTOMER_VISIT",
      status: "PENDING_APPROVAL",
      capacityReserved: false,
      createdAt,
      services: {
        create: {
          branchService: {
            connect: {
              branchId_id: {
                branchId: fixture.branchId,
                id: fixture.branchServiceId,
              },
            },
          },
          serviceNameSnapshot: `${prefix}-${label}-snapshot`,
          servicePriceSnapshot: 27.5,
          durationMinutesSnapshot: 25,
          serviceOrder: 0,
        },
      },
    },
    select: { id: true },
  });
  return entry.id;
};

const createStaff = async (
  fixture: QueueFixture,
  label: string,
  options: StaffOptions = {},
): Promise<StaffFixture> => {
  const userId = await createUser(`${label}-staff`);
  const member = await prisma.businessMember.create({
    data: {
      userId,
      businessId: fixture.businessId,
      role: "STAFF",
    },
    select: { id: true },
  });
  const staff = await prisma.branchStaff.create({
    data: {
      branchId: fixture.branchId,
      memberId: member.id,
      status: options.status ?? "active",
    },
    select: { id: true },
  });

  if (options.roles?.length) {
    await prisma.branchStaffRole.createMany({
      data: options.roles.map(({ role, revokedAt }) => ({
        branchStaffId: staff.id,
        role,
        revokedAt: revokedAt ?? null,
      })),
    });
  }
  if (options.overrides?.length) {
    await prisma.branchPermissionOverride.createMany({
      data: options.overrides.map(({ permission, granted, revokedAt }) => ({
        branchStaffId: staff.id,
        permission,
        granted,
        revokedAt: revokedAt ?? null,
      })),
    });
  }

  return { userId, branchStaffId: staff.id };
};

const request = async (
  path: string,
  userId?: string,
): Promise<Response> => {
  const headers: Record<string, string> = {};
  if (userId) {
    let token = tokens.get(userId);
    if (!token) {
      token = await generateAccessToken(userId);
      tokens.set(userId, token);
    }
    headers.authorization = `Bearer ${token}`;
  }
  return fetch(`${baseUrl}${path}`, { headers });
};

const listPath = (branchId: string, query = "") =>
  `/api/v1/staff/branches/${branchId}/queue/entries${query}`;

before(async () => {
  branchA = await createQueueFixture("alpha");
  branchB = await createQueueFixture("beta");
  const createdAt = new Date("2026-01-01T12:00:00.000Z");
  await createPendingEntry(
    branchA,
    "alpha-third",
    "00000000-0000-4000-8000-000000000003",
    createdAt,
  );
  await createPendingEntry(
    branchA,
    "alpha-first",
    "00000000-0000-4000-8000-000000000001",
    createdAt,
  );
  await createPendingEntry(
    branchA,
    "alpha-second",
    "00000000-0000-4000-8000-000000000002",
    createdAt,
  );
  branchBEntryId = await createPendingEntry(
    branchB,
    "beta-first",
    "00000000-0000-4000-8000-000000000004",
    createdAt,
  );

  queueOperator = await createStaff(branchA, "queue-operator", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  otherBranchOperator = await createStaff(branchB, "other-branch-operator", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  inactiveStaff = await createStaff(branchA, "inactive", {
    status: "inactive",
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  serviceStaff = await createStaff(branchA, "service-staff", {
    roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
  });
  serviceStaffWithGrant = await createStaff(branchA, "service-staff-granted", {
    roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
    overrides: [{ permission: QueuePermission.REVIEW_REQUESTS, granted: true }],
  });
  serviceStaffWithRevokedGrant = await createStaff(
    branchA,
    "service-staff-revoked-grant",
    {
      roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
      overrides: [
        {
          permission: QueuePermission.REVIEW_REQUESTS,
          granted: true,
          revokedAt: new Date(),
        },
      ],
    },
  );
  operatorWithRevoke = await createStaff(branchA, "operator-revoked-review", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
    overrides: [
      { permission: QueuePermission.REVIEW_REQUESTS, granted: false },
    ],
  });
  operatorWithRevokedRole = await createStaff(
    branchA,
    "operator-revoked-role",
    {
      roles: [
        { role: QueueStaffRole.QUEUE_OPERATOR, revokedAt: new Date() },
      ],
    },
  );
  multipleRoles = await createStaff(branchA, "multiple-roles", {
    roles: [
      { role: QueueStaffRole.BRANCH_MANAGER },
      { role: QueueStaffRole.QUEUE_OPERATOR },
    ],
  });
  managerWithRevoke = await createStaff(branchA, "manager-override", {
    roles: [{ role: QueueStaffRole.BRANCH_MANAGER }],
    overrides: [
      { permission: QueuePermission.REVIEW_REQUESTS, granted: false },
    ],
  });
  owner = await createStaff(branchA, "owner-override", {
    roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
    overrides: [
      { permission: QueuePermission.REVIEW_REQUESTS, granted: false },
    ],
  });
  await prisma.businessOwnership.create({
    data: {
      businessId: branchA.businessId,
      userId: owner.userId,
    },
  });

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server?.close((error) => (error ? reject(error) : resolve()));
    });
  }

  if (branchIds.length > 0) {
    await prisma.queueEntry.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.queueSession.updateMany({
      where: {
        id: { in: fixtures.map(({ sessionId }) => sessionId) },
        status: { not: "closed" },
      },
      data: { status: "closed", closedAt: new Date() },
    });
    await prisma.queueSession.deleteMany({
      where: { id: { in: fixtures.map(({ sessionId }) => sessionId) } },
    });
    await prisma.queueLane.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.queueBranchConfiguration.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branchService.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  }
  if (serviceIds.length > 0) {
    await prisma.service.deleteMany({ where: { id: { in: serviceIds } } });
  }
  if (businessIds.length > 0) {
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
  }
  if (userIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prisma.$disconnect();
});

test("unauthenticated requests are rejected", async () => {
  const response = await request(listPath(branchA.branchId));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).status, "UNAUTHORIZED");
});

test("customers, inactive staff, and staff from another branch are rejected", async () => {
  const customerId = await createUser("customer-without-membership");
  const customerResponse = await request(
    listPath(branchA.branchId),
    customerId,
  );
  assert.equal(customerResponse.status, 403);
  assert.equal(
    (await customerResponse.json()).status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );

  const inactiveResponse = await request(
    listPath(branchA.branchId),
    inactiveStaff.userId,
  );
  assert.equal(inactiveResponse.status, 403);
  assert.equal(
    (await inactiveResponse.json()).status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );

  const otherBranchResponse = await request(
    listPath(branchA.branchId),
    otherBranchOperator.userId,
  );
  assert.equal(otherBranchResponse.status, 403);
  assert.equal(
    (await otherBranchResponse.json()).status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );
});

test("invalid branch IDs and pagination values use validation errors", async () => {
  const invalidBranch = await request(
    listPath("not-a-uuid"),
    queueOperator.userId,
  );
  assert.equal(invalidBranch.status, 400);
  assert.equal((await invalidBranch.json()).status, "VALIDATION_ERROR");

  const invalidPage = await request(
    listPath(branchA.branchId, "?page=0"),
    queueOperator.userId,
  );
  assert.equal(invalidPage.status, 400);
  assert.equal((await invalidPage.json()).status, "VALIDATION_ERROR");
});

test("queue operators can review pending requests", async () => {
  const response = await request(
    listPath(branchA.branchId),
    queueOperator.userId,
  );
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.pagination.total, 3);
  assert.equal(data.items.length, 3);
  assert.equal(data.items[0].status, "PENDING_APPROVAL");
});

test("service staff require an explicit review grant", async () => {
  const denied = await request(
    listPath(branchA.branchId),
    serviceStaff.userId,
  );
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).status, "INSUFFICIENT_PERMISSION");

  const granted = await request(
    listPath(branchA.branchId),
    serviceStaffWithGrant.userId,
  );
  assert.equal(granted.status, 200);

  const revokedGrant = await request(
    listPath(branchA.branchId),
    serviceStaffWithRevokedGrant.userId,
  );
  assert.equal(revokedGrant.status, 403);
});

test("explicit revocation overrides a queue-operator grant", async () => {
  const response = await request(
    listPath(branchA.branchId),
    operatorWithRevoke.userId,
  );
  assert.equal(response.status, 403);
  assert.equal((await response.json()).status, "INSUFFICIENT_PERMISSION");
});

test("revoked roles do not grant permissions", async () => {
  const response = await request(
    listPath(branchA.branchId),
    operatorWithRevokedRole.userId,
  );
  assert.equal(response.status, 403);
  assert.equal((await response.json()).status, "INSUFFICIENT_PERMISSION");
});

test("multiple roles combine and revoking one preserves another role's permissions", async () => {
  const beforeRevocation = await request(
    listPath(branchA.branchId),
    multipleRoles.userId,
  );
  assert.equal(beforeRevocation.status, 200);

  await prisma.branchStaffRole.update({
    where: {
      branchStaffId_role: {
        branchStaffId: multipleRoles.branchStaffId,
        role: QueueStaffRole.BRANCH_MANAGER,
      },
    },
    data: { revokedAt: new Date() },
  });

  const afterRevocation = await request(
    listPath(branchA.branchId),
    multipleRoles.userId,
  );
  assert.equal(afterRevocation.status, 200);
});

test("owners and active branch managers override explicit staff revocations", async () => {
  const managerResponse = await request(
    listPath(branchA.branchId),
    managerWithRevoke.userId,
  );
  assert.equal(managerResponse.status, 200);

  const ownerResponse = await request(
    listPath(branchA.branchId),
    owner.userId,
  );
  assert.equal(ownerResponse.status, 200);
});

test("listing is branch-isolated, stably paginated, private, and read-only", async () => {
  const laneBefore = await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: branchA.sessionLaneId },
    select: { reservedCount: true, lastTokenNumber: true, isPaused: true },
  });
  const entryStatesBefore = await prisma.queueEntry.findMany({
    where: { branchId: branchA.branchId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, status: true, capacityReserved: true },
  });
  const tokenCountBefore = await prisma.queueToken.count({
    where: { queueSessionId: branchA.sessionId },
  });

  const firstPage = await request(
    listPath(branchA.branchId, "?page=1&limit=2"),
    queueOperator.userId,
  );
  assert.equal(firstPage.status, 200);
  const { data: firstData } = await firstPage.json();
  assert.deepEqual(
    firstData.items.map((entry: { id: string }) => entry.id),
    ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"],
  );
  assert.equal(firstData.pagination.total, 3);
  assert.equal(firstData.pagination.totalPages, 2);
  assert.equal(firstData.pagination.hasNext, true);

  const secondPage = await request(
    listPath(branchA.branchId, "?page=2&limit=2"),
    queueOperator.userId,
  );
  const { data: secondData } = await secondPage.json();
  assert.deepEqual(
    secondData.items.map((entry: { id: string }) => entry.id),
    ["00000000-0000-4000-8000-000000000003"],
  );
  assert.equal(secondData.pagination.hasNext, false);

  const firstEntry = firstData.items[0];
  assert.deepEqual(firstEntry.customer, {
    fullName: `${prefix}-alpha-first-customer`,
    phone: `${prefix}-alpha-first-customer`,
  });
  assert.deepEqual(firstEntry.services, [
    {
      branchServiceId: branchA.branchServiceId,
      name: `${prefix}-alpha-first-snapshot`,
      price: 27.5,
      durationMinutes: 25,
      order: 0,
    },
  ]);
  assert.deepEqual(firstEntry.lane, {
    id: branchA.laneId,
    name: `${prefix}-alpha-lane`,
    kind: "VISIT",
  });
  assert.equal(firstEntry.session.id, branchA.sessionId);
  assert.equal(firstEntry.session.status, "open");
  const responseJson = JSON.stringify(firstData);
  assert.doesNotMatch(
    responseJson,
    /otp|refreshToken|authSession|passwordHash/i,
  );
  assert.equal(responseJson.includes(branchBEntryId), false);

  const branchBResponse = await request(
    listPath(branchB.branchId),
    otherBranchOperator.userId,
  );
  const { data: branchBData } = await branchBResponse.json();
  assert.deepEqual(
    branchBData.items.map((entry: { id: string }) => entry.id),
    [branchBEntryId],
  );

  const laneAfter = await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: branchA.sessionLaneId },
    select: { reservedCount: true, lastTokenNumber: true, isPaused: true },
  });
  const entryStatesAfter = await prisma.queueEntry.findMany({
    where: { branchId: branchA.branchId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, status: true, capacityReserved: true },
  });
  const tokenCountAfter = await prisma.queueToken.count({
    where: { queueSessionId: branchA.sessionId },
  });
  assert.deepEqual(laneAfter, laneBefore);
  assert.deepEqual(entryStatesAfter, entryStatesBefore);
  assert.equal(tokenCountAfter, tokenCountBefore);
});
