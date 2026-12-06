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
  process.env.QUEUE_APPROVAL_TEST_DATABASE_URL ??
  process.env.QUEUE_STAFF_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_APPROVAL_TEST_DATABASE_URL or QUEUE_STAFF_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The queue approval test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

type QueueFixture = {
  businessId: string;
  branchId: string;
  operatingModel: "VISIT" | "TASK";
  serviceId: string;
  branchServiceId: string;
  laneId: string;
  sessionId: string;
  sessionLaneId: string;
  additionalLanes: Array<{
    serviceId: string;
    branchServiceId: string;
    laneId: string;
    sessionLaneId: string;
  }>;
};

type StaffFixture = {
  userId: string;
  branchStaffId: string;
};

type FixtureOptions = {
  operatingModel?: "VISIT" | "TASK";
  capacity?: number;
  tokenPrefix?: string;
  additionalTaskLanePrefixes?: string[];
};

type StaffOptions = {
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

const prefix = `queue-approval-test-${randomUUID()}`;
const fixtures: QueueFixture[] = [];
const branchIds: string[] = [];
const businessIds: string[] = [];
const serviceIds: string[] = [];
const entryIds: string[] = [];
const userIds: string[] = [];
const tokens = new Map<string, string>();
let normal: QueueFixture;
let otherBranch: QueueFixture;
let full: QueueFixture;
let capacityRace: QueueFixture;
let stateRace: QueueFixture;
let task: QueueFixture;
let tokenIssuance: QueueFixture;
let tokenMultiLane: QueueFixture;
let tokenClosedSession: QueueFixture;
let closedSession: QueueFixture;
let stoppingIncoming: QueueFixture;
let operator: StaffFixture;
let otherBranchOperator: StaffFixture;
let serviceStaff: StaffFixture;
let serviceStaffApproveGrant: StaffFixture;
let serviceStaffDeclineGrant: StaffFixture;
let operatorApproveRevoked: StaffFixture;
let operatorDeclineRevoked: StaffFixture;
let manager: StaffFixture;
let owner: StaffFixture;
let closedSessionOperator: StaffFixture;
let fullOperator: StaffFixture;
let capacityRaceOperator: StaffFixture;
let stateRaceOperator: StaffFixture;
let taskOperator: StaffFixture;
let stoppingIncomingOperator: StaffFixture;
let tokenOperator: StaffFixture;
let tokenServiceStaff: StaffFixture;
let tokenServiceStaffGrant: StaffFixture;
let tokenOperatorRevoked: StaffFixture;
let tokenManager: StaffFixture;
let tokenOwner: StaffFixture;
let tokenMultiLaneOperator: StaffFixture;
let tokenClosedSessionOperator: StaffFixture;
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

const createQueueFixture = async (
  label: string,
  options: FixtureOptions = {},
): Promise<QueueFixture> => {
  const operatingModel = options.operatingModel ?? "VISIT";
  const capacity = options.capacity ?? 20;
  const businessId = randomUUID();
  const branchId = randomUUID();
  const serviceId = randomUUID();
  const branchServiceId = randomUUID();
  const laneId = randomUUID();
  const sessionId = randomUUID();
  const sessionLaneId = randomUUID();
  const tokenPrefix =
    options.tokenPrefix ?? `Q${label.slice(0, 3).toUpperCase()}`;
  const additionalLanes = (options.additionalTaskLanePrefixes ?? []).map(
    (additionalPrefix) => ({
      serviceId: randomUUID(),
      branchServiceId: randomUUID(),
      laneId: randomUUID(),
      sessionLaneId: randomUUID(),
      tokenPrefix: additionalPrefix,
    }),
  );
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
        address: "Queue approval test",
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
        price: 32.5,
        durationMinutes: 20,
        queueEnabled: true,
        isActive: true,
      },
    });
    for (const [index, additionalLane] of additionalLanes.entries()) {
      await transaction.service.create({
        data: {
          id: additionalLane.serviceId,
          businessId,
          name: `${prefix}-${label}-service-${index + 2}`,
        },
      });
      await transaction.branchService.create({
        data: {
          id: additionalLane.branchServiceId,
          branchId,
          serviceId: additionalLane.serviceId,
          price: 32.5,
          durationMinutes: 20,
          queueEnabled: true,
          isActive: true,
        },
      });
    }
    await transaction.queueBranchConfiguration.create({
      data: {
        id: randomUUID(),
        branchId,
        operatingModel,
        timezone: "UTC",
        closingTime: new Date("1970-01-01T22:00:00.000Z"),
      },
    });
    await transaction.queueLane.create({
      data: {
        id: laneId,
        branchId,
        kind: operatingModel,
        branchServiceId: operatingModel === "TASK" ? branchServiceId : null,
        name: `${prefix}-${label}-lane`,
        capacity,
        tokenPrefix,
      },
    });
    for (const [index, additionalLane] of additionalLanes.entries()) {
      await transaction.queueLane.create({
        data: {
          id: additionalLane.laneId,
          branchId,
          kind: "TASK",
          branchServiceId: additionalLane.branchServiceId,
          name: `${prefix}-${label}-lane-${index + 2}`,
          capacity,
          tokenPrefix: additionalLane.tokenPrefix,
        },
      });
    }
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
        capacity,
        tokenPrefix,
      },
    });
    for (const additionalLane of additionalLanes) {
      await transaction.queueSessionLane.create({
        data: {
          id: additionalLane.sessionLaneId,
          sessionId,
          laneId: additionalLane.laneId,
          branchId,
          capacity,
          tokenPrefix: additionalLane.tokenPrefix,
        },
      });
    }
  });

  const fixture = {
    businessId,
    branchId,
    operatingModel,
    serviceId,
    branchServiceId,
    laneId,
    sessionId,
    sessionLaneId,
    additionalLanes: additionalLanes.map(
      ({ serviceId, branchServiceId, laneId, sessionLaneId }) => ({
        serviceId,
        branchServiceId,
        laneId,
        sessionLaneId,
      }),
    ),
  };
  fixtures.push(fixture);
  branchIds.push(branchId);
  businessIds.push(businessId);
  serviceIds.push(serviceId, ...additionalLanes.map(({ serviceId }) => serviceId));
  return fixture;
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
      status: "active",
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

const createEntry = async (
  fixture: QueueFixture,
  label: string,
  options: {
    status?: "PENDING_APPROVAL" | "DECLINED";
    laneIndex?: number;
  } = {},
): Promise<string> => {
  const customerId = await createUser(`${label}-customer`);
  const status = options.status ?? "PENDING_APPROVAL";
  const selectedLane =
    options.laneIndex === undefined || options.laneIndex === 0
      ? {
          laneId: fixture.laneId,
          sessionLaneId: fixture.sessionLaneId,
          branchServiceId: fixture.branchServiceId,
        }
      : fixture.additionalLanes[options.laneIndex - 1];
  if (!selectedLane) {
    throw new Error(`Queue fixture lane ${options.laneIndex} does not exist.`);
  }
  const entry = await prisma.queueEntry.create({
    data: {
      branchId: fixture.branchId,
      queueLaneId: selectedLane.laneId,
      sessionLaneId: selectedLane.sessionLaneId,
      customerId,
      entryType:
        fixture.operatingModel === "TASK" ? "CUSTOMER_TASK" : "CUSTOMER_VISIT",
      status,
      capacityReserved: false,
      declinedAt: status === "DECLINED" ? new Date() : null,
      services: {
        create: {
          branchService: {
            connect: {
              branchId_id: {
                branchId: fixture.branchId,
                id: selectedLane.branchServiceId,
              },
            },
          },
          serviceNameSnapshot: `${prefix}-${label}-snapshot`,
          servicePriceSnapshot: 32.5,
          durationMinutesSnapshot: 20,
          serviceOrder: 0,
        },
      },
    },
    select: { id: true },
  });
  entryIds.push(entry.id);
  return entry.id;
};

const createReservedEntry = async (fixture: QueueFixture): Promise<string> => {
  const customerId = await createUser("already-reserved-customer");
  const entry = await prisma.queueEntry.create({
    data: {
      branchId: fixture.branchId,
      queueLaneId: fixture.laneId,
      sessionLaneId: fixture.sessionLaneId,
      customerId,
      entryType: "CUSTOMER_VISIT",
      status: "WAITING",
      capacityReserved: true,
    },
    select: { id: true },
  });
  entryIds.push(entry.id);
  await prisma.queueSessionLane.update({
    where: { id: fixture.sessionLaneId },
    data: { reservedCount: 1 },
  });
  return entry.id;
};

const createLegacyWaitingEntry = async (
  fixture: QueueFixture,
  label: string,
  approvedAt: Date,
): Promise<string> => {
  const entryId = await createEntry(fixture, label);
  await prisma.$transaction([
    prisma.queueEntry.update({
      where: { id: entryId },
      data: {
        status: "WAITING",
        capacityReserved: true,
        approvedAt,
      },
    }),
    prisma.queueSessionLane.update({
      where: { id: fixture.sessionLaneId },
      data: { reservedCount: { increment: 1 } },
    }),
  ]);
  return entryId;
};

const createAdditionalVisitServiceSnapshot = async (
  fixture: QueueFixture,
  entryId: string,
  label: string,
) => {
  const serviceId = randomUUID();
  const branchServiceId = randomUUID();
  await prisma.$transaction(async (transaction) => {
    await transaction.service.create({
      data: {
        id: serviceId,
        businessId: fixture.businessId,
        name: `${prefix}-${label}-service`,
      },
    });
    await transaction.branchService.create({
      data: {
        id: branchServiceId,
        branchId: fixture.branchId,
        serviceId,
        price: 18,
        durationMinutes: 10,
        queueEnabled: true,
        isActive: true,
      },
    });
    await transaction.queueEntryService.create({
      data: {
        queueEntryId: entryId,
        branchId: fixture.branchId,
        branchServiceId,
        serviceNameSnapshot: `${prefix}-${label}-snapshot`,
        servicePriceSnapshot: 18,
        durationMinutesSnapshot: 10,
        serviceOrder: 1,
      },
    });
  });
  serviceIds.push(serviceId);
};

const accessTokenFor = async (userId: string): Promise<string> => {
  let token = tokens.get(userId);
  if (!token) {
    token = await generateAccessToken(userId);
    tokens.set(userId, token);
  }
  return token;
};

const send = async (
  path: string,
  options: { userId?: string; body?: unknown } = {},
): Promise<Response> => {
  const headers: Record<string, string> = {};
  if (options.userId) {
    headers.authorization = `Bearer ${await accessTokenFor(options.userId)}`;
  }
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers,
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
};

const get = async (
  path: string,
  userId?: string,
): Promise<Response> => {
  const headers: Record<string, string> = {};
  if (userId) {
    headers.authorization = `Bearer ${await accessTokenFor(userId)}`;
  }
  return fetch(`${baseUrl}${path}`, { headers });
};

const approvePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/approve`;
const declinePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/decline`;
const issueTokenPath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/issue-token`;

const countEvents = (entryId: string) =>
  prisma.queueEntryEvent.count({ where: { queueEntryId: entryId } });

const createApprovedEntry = async (
  fixture: QueueFixture,
  label: string,
  userId: string,
  laneIndex = 0,
): Promise<string> => {
  const entryId = await createEntry(fixture, label, { laneIndex });
  const response = await send(approvePath(fixture, entryId), { userId });
  if (response.status !== 200) {
    throw new Error(
      `Could not approve fixture entry ${entryId}: ${response.status} ${await response.text()}`,
    );
  }
  return entryId;
};

before(async () => {
  normal = await createQueueFixture("normal");
  otherBranch = await createQueueFixture("other");
  full = await createQueueFixture("full", { capacity: 1 });
  capacityRace = await createQueueFixture("capacity-race", { capacity: 1 });
  stateRace = await createQueueFixture("state-race", { capacity: 1 });
  task = await createQueueFixture("task", { operatingModel: "TASK" });
  tokenIssuance = await createQueueFixture("token", {
    capacity: 100,
    tokenPrefix: "A",
  });
  tokenMultiLane = await createQueueFixture("token-multi", {
    operatingModel: "TASK",
    capacity: 100,
    tokenPrefix: "A",
    additionalTaskLanePrefixes: ["B"],
  });
  tokenClosedSession = await createQueueFixture("token-closed-session");
  closedSession = await createQueueFixture("closed-session");
  stoppingIncoming = await createQueueFixture("stopping-incoming");

  operator = await createStaff(normal, "operator", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  otherBranchOperator = await createStaff(otherBranch, "other-branch-operator", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  serviceStaff = await createStaff(normal, "service-staff", {
    roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
  });
  serviceStaffApproveGrant = await createStaff(normal, "service-approve-grant", {
    roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
    overrides: [{ permission: QueuePermission.APPROVE_REQUESTS, granted: true }],
  });
  serviceStaffDeclineGrant = await createStaff(normal, "service-decline-grant", {
    roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
    overrides: [{ permission: QueuePermission.DECLINE_REQUESTS, granted: true }],
  });
  operatorApproveRevoked = await createStaff(normal, "operator-approve-revoked", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
    overrides: [
      { permission: QueuePermission.APPROVE_REQUESTS, granted: false },
    ],
  });
  operatorDeclineRevoked = await createStaff(normal, "operator-decline-revoked", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
    overrides: [
      { permission: QueuePermission.DECLINE_REQUESTS, granted: false },
    ],
  });
  manager = await createStaff(normal, "manager", {
    roles: [{ role: QueueStaffRole.BRANCH_MANAGER }],
  });
  closedSessionOperator = await createStaff(
    closedSession,
    "closed-session-operator",
    { roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }] },
  );
  fullOperator = await createStaff(full, "full-lane-operator", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  capacityRaceOperator = await createStaff(
    capacityRace,
    "capacity-race-operator",
    { roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }] },
  );
  stateRaceOperator = await createStaff(stateRace, "state-race-operator", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  taskOperator = await createStaff(task, "task-operator", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  stoppingIncomingOperator = await createStaff(
    stoppingIncoming,
    "stopping-incoming-operator",
    { roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }] },
  );
  tokenOperator = await createStaff(tokenIssuance, "token-operator", {
    roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
  });
  tokenServiceStaff = await createStaff(tokenIssuance, "token-service-staff", {
    roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
  });
  tokenServiceStaffGrant = await createStaff(
    tokenIssuance,
    "token-service-staff-grant",
    {
      roles: [{ role: QueueStaffRole.SERVICE_STAFF }],
      overrides: [{ permission: QueuePermission.ISSUE_TOKENS, granted: true }],
    },
  );
  tokenOperatorRevoked = await createStaff(
    tokenIssuance,
    "token-operator-revoked",
    {
      roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }],
      overrides: [
        { permission: QueuePermission.ISSUE_TOKENS, granted: false },
      ],
    },
  );
  tokenManager = await createStaff(tokenIssuance, "token-manager", {
    roles: [{ role: QueueStaffRole.BRANCH_MANAGER }],
    overrides: [{ permission: QueuePermission.ISSUE_TOKENS, granted: false }],
  });
  tokenOwner = {
    userId: await createUser("token-owner"),
    branchStaffId: "",
  };
  await prisma.businessOwnership.create({
    data: {
      businessId: tokenIssuance.businessId,
      userId: tokenOwner.userId,
    },
  });
  tokenMultiLaneOperator = await createStaff(
    tokenMultiLane,
    "token-multi-lane-operator",
    { roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }] },
  );
  tokenClosedSessionOperator = await createStaff(
    tokenClosedSession,
    "token-closed-session-operator",
    { roles: [{ role: QueueStaffRole.QUEUE_OPERATOR }] },
  );
  owner = {
    userId: await createUser("owner"),
    branchStaffId: "",
  };
  await prisma.businessOwnership.create({
    data: { businessId: normal.businessId, userId: owner.userId },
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

  if (entryIds.length > 0) {
    await prisma.queueEntryEvent.deleteMany({
      where: { queueEntryId: { in: entryIds } },
    });
    await prisma.queueToken.deleteMany({
      where: { queueEntryId: { in: entryIds } },
    });
    await prisma.queueEntry.deleteMany({ where: { id: { in: entryIds } } });
  }
  if (fixtures.length > 0) {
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

test("authentication, membership, and per-operation permissions are enforced", async () => {
  const pendingForAuth = await createEntry(normal, "auth-required");
  const unauthenticated = await send(approvePath(normal, pendingForAuth));
  assert.equal(unauthenticated.status, 401);
  assert.equal((await unauthenticated.json()).status, "UNAUTHORIZED");

  const customerId = await createUser("not-a-staff-member");
  const noMembership = await send(approvePath(normal, pendingForAuth), {
    userId: customerId,
  });
  assert.equal(noMembership.status, 403);
  assert.equal((await noMembership.json()).status, "STAFF_MEMBERSHIP_REQUIRED");

  const noApprovePermission = await send(
    approvePath(normal, pendingForAuth),
    { userId: serviceStaff.userId },
  );
  assert.equal(noApprovePermission.status, 403);
  assert.equal(
    (await noApprovePermission.json()).status,
    "INSUFFICIENT_PERMISSION",
  );
  const noDeclinePermission = await send(
    declinePath(normal, pendingForAuth),
    { userId: serviceStaff.userId },
  );
  assert.equal(noDeclinePermission.status, 403);
  assert.equal(
    (await noDeclinePermission.json()).status,
    "INSUFFICIENT_PERMISSION",
  );

  const revokedApproval = await send(
    approvePath(normal, pendingForAuth),
    { userId: operatorApproveRevoked.userId },
  );
  assert.equal(revokedApproval.status, 403);
  const revokedDecline = await send(
    declinePath(normal, pendingForAuth),
    { userId: operatorDeclineRevoked.userId },
  );
  assert.equal(revokedDecline.status, 403);
});

test("queue operator approval reserves capacity once and records staff audit", async () => {
  const entryId = await createEntry(normal, "operator-approval");
  const response = await send(approvePath(normal, entryId), {
    userId: operator.userId,
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, {
    id: entryId,
    status: "WAITING",
    capacityReserved: true,
    reservedCount: 1,
  });

  const entry = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entryId },
    select: {
      status: true,
      capacityReserved: true,
      approvedByStaffId: true,
      approvedAt: true,
      waitingSequence: true,
    },
  });
  assert.equal(entry.status, "WAITING");
  assert.equal(entry.capacityReserved, true);
  assert.equal(entry.approvedByStaffId, operator.branchStaffId);
  assert.ok(entry.approvedAt);
  assert.equal(entry.waitingSequence, 1);
  assert.deepEqual(
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: normal.sessionLaneId },
      select: {
        reservedCount: true,
        lastTokenNumber: true,
        lastWaitingSequence: true,
      },
    }),
    { reservedCount: 1, lastTokenNumber: 0, lastWaitingSequence: 1 },
  );
  assert.equal(
    await prisma.queueToken.count({ where: { queueSessionId: normal.sessionId } }),
    0,
  );

  const [event] = await prisma.queueEntryEvent.findMany({
    where: { queueEntryId: entryId },
    select: {
      action: true,
      previousStatus: true,
      newStatus: true,
      actorType: true,
      actorStaffId: true,
      actorUserId: true,
    },
  });
  assert.deepEqual(event, {
    action: "APPROVED",
    previousStatus: "PENDING_APPROVAL",
    newStatus: "WAITING",
    actorType: "BRANCH_STAFF",
    actorStaffId: operator.branchStaffId,
    actorUserId: null,
  });

  const retry = await send(approvePath(normal, entryId), {
    userId: operator.userId,
  });
  assert.equal(retry.status, 409);
  assert.equal((await retry.json()).status, "ENTRY_NOT_PENDING");
  assert.equal(await countEvents(entryId), 1);
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: normal.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    1,
  );
});

test("explicit grants authorize service staff; owners and managers retain override", async () => {
  const grantedEntry = await createEntry(normal, "explicit-approval");
  const granted = await send(approvePath(normal, grantedEntry), {
    userId: serviceStaffApproveGrant.userId,
  });
  assert.equal(granted.status, 200);
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: grantedEntry },
      select: { approvedByStaffId: true },
    })).approvedByStaffId,
    serviceStaffApproveGrant.branchStaffId,
  );

  const ownerEntry = await createEntry(normal, "owner-approval");
  const ownerResponse = await send(approvePath(normal, ownerEntry), {
    userId: owner.userId,
  });
  assert.equal(ownerResponse.status, 200);
  const ownerUpdated = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: ownerEntry },
    select: { approvedByStaffId: true },
  });
  assert.equal(ownerUpdated.approvedByStaffId, null);
  const ownerEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: ownerEntry },
    select: { actorType: true, actorUserId: true, actorStaffId: true },
  });
  assert.deepEqual(ownerEvent, {
    actorType: "BUSINESS_OWNER",
    actorUserId: owner.userId,
    actorStaffId: null,
  });

  const managerEntry = await createEntry(normal, "manager-approval");
  const managerResponse = await send(approvePath(normal, managerEntry), {
    userId: manager.userId,
  });
  assert.equal(managerResponse.status, 200);
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: managerEntry },
      select: { approvedByStaffId: true },
    })).approvedByStaffId,
    manager.branchStaffId,
  );
});

test("queue operator decline records optional reason without reserving capacity", async () => {
  const withReason = await createEntry(normal, "decline-with-reason");
  const before = (await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: normal.sessionLaneId },
    select: { reservedCount: true },
  })).reservedCount;

  const response = await send(declinePath(normal, withReason), {
    userId: operator.userId,
    body: { reason: "Customer request could not be verified" },
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, {
    id: withReason,
    status: "DECLINED",
    reason: "Customer request could not be verified",
  });

  const entry = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: withReason },
    select: { status: true, capacityReserved: true, declinedByStaffId: true },
  });
  assert.deepEqual(entry, {
    status: "DECLINED",
    capacityReserved: false,
    declinedByStaffId: operator.branchStaffId,
  });
  const [event] = await prisma.queueEntryEvent.findMany({
    where: { queueEntryId: withReason },
    select: {
      action: true,
      previousStatus: true,
      newStatus: true,
      actorType: true,
      actorStaffId: true,
      reason: true,
    },
  });
  assert.deepEqual(event, {
    action: "DECLINED",
    previousStatus: "PENDING_APPROVAL",
    newStatus: "DECLINED",
    actorType: "BRANCH_STAFF",
    actorStaffId: operator.branchStaffId,
    reason: "Customer request could not be verified",
  });
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: normal.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    before,
  );

  const retry = await send(declinePath(normal, withReason), {
    userId: operator.userId,
    body: { reason: "retry" },
  });
  assert.equal(retry.status, 409);
  assert.equal((await retry.json()).status, "ENTRY_NOT_PENDING");
  assert.equal(await countEvents(withReason), 1);

  const grantedDecline = await createEntry(normal, "explicit-decline");
  const grantResponse = await send(declinePath(normal, grantedDecline), {
    userId: serviceStaffDeclineGrant.userId,
  });
  assert.equal(grantResponse.status, 200);
  assert.deepEqual(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: grantedDecline },
      select: { status: true, declineReason: true },
    })),
    { status: "DECLINED", declineReason: null },
  );
});

test("branch isolation, invalid IDs, and non-pending entries return stable errors", async () => {
  const otherBranchEntry = await createEntry(otherBranch, "other-branch-entry");
  const crossBranch = await send(approvePath(normal, otherBranchEntry), {
    userId: operator.userId,
  });
  assert.equal(crossBranch.status, 404);
  assert.equal((await crossBranch.json()).status, "ENTRY_NOT_FOUND");

  const invalidId = await send(
    `/api/v1/staff/branches/${normal.branchId}/queue/entries/not-a-uuid/approve`,
    { userId: operator.userId },
  );
  assert.equal(invalidId.status, 400);
  assert.equal((await invalidId.json()).status, "VALIDATION_ERROR");
  const invalidBranch = await send(
    `/api/v1/staff/branches/not-a-uuid/queue/entries/${otherBranchEntry}/approve`,
    { userId: operator.userId },
  );
  assert.equal(invalidBranch.status, 400);
  assert.equal((await invalidBranch.json()).status, "VALIDATION_ERROR");

  const declinedEntry = await createEntry(normal, "already-declined", {
    status: "DECLINED",
  });
  const response = await send(approvePath(normal, declinedEntry), {
    userId: operator.userId,
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).status, "ENTRY_NOT_PENDING");
  assert.equal(await countEvents(declinedEntry), 0);
});

test("paused lane, disabled service, and closed session block approval", async () => {
  const pausedEntry = await createEntry(normal, "paused-lane");
  await prisma.queueSessionLane.update({
    where: { id: normal.sessionLaneId },
    data: { isPaused: true },
  });
  const paused = await send(approvePath(normal, pausedEntry), {
    userId: operator.userId,
  });
  assert.equal(paused.status, 409);
  assert.equal((await paused.json()).status, "QUEUE_LANE_PAUSED");
  assert.equal(await countEvents(pausedEntry), 0);
  await prisma.queueSessionLane.update({
    where: { id: normal.sessionLaneId },
    data: { isPaused: false },
  });

  const disabledEntry = await createEntry(normal, "disabled-service");
  await prisma.branchService.update({
    where: { id: normal.branchServiceId },
    data: { isActive: false },
  });
  const disabled = await send(approvePath(normal, disabledEntry), {
    userId: operator.userId,
  });
  assert.equal(disabled.status, 409);
  assert.equal((await disabled.json()).status, "QUEUE_SERVICE_UNAVAILABLE");
  assert.equal(await countEvents(disabledEntry), 0);
  await prisma.branchService.update({
    where: { id: normal.branchServiceId },
    data: { isActive: true },
  });

  const closedEntry = await createEntry(closedSession, "closed-session");
  await prisma.queueSession.update({
    where: { id: closedSession.sessionId },
    data: { status: "closed", closedAt: new Date() },
  });
  const closed = await send(approvePath(closedSession, closedEntry), {
    userId: closedSessionOperator.userId,
  });
  assert.equal(closed.status, 409);
  assert.equal((await closed.json()).status, "QUEUE_SESSION_UNAVAILABLE");

  const stoppingEntry = await createEntry(stoppingIncoming, "stopping-incoming");
  await prisma.queueSession.update({
    where: { id: stoppingIncoming.sessionId },
    data: { status: "stopping_incoming", stoppedIncomingAt: new Date() },
  });
  const stopping = await send(approvePath(stoppingIncoming, stoppingEntry), {
    userId: stoppingIncomingOperator.userId,
  });
  assert.equal(stopping.status, 200);
});

test("full lanes leave requests pending without audit, reservation, or token", async () => {
  await createReservedEntry(full);
  const pendingEntry = await createEntry(full, "full-lane-pending");
  const response = await send(approvePath(full, pendingEntry), {
    userId: fullOperator.userId,
  });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).status, "LANE_FULL");
  assert.equal(await countEvents(pendingEntry), 0);
  assert.deepEqual(
    await prisma.queueEntry.findUniqueOrThrow({
      where: { id: pendingEntry },
      select: { status: true, capacityReserved: true },
    }),
    { status: "PENDING_APPROVAL", capacityReserved: false },
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: full.sessionLaneId },
      select: { reservedCount: true, lastTokenNumber: true },
    })).reservedCount,
    1,
  );
  assert.equal(
    await prisma.queueToken.count({ where: { queueSessionId: full.sessionId } }),
    0,
  );
});

test("concurrent approvals competing for the last slot reserve it only once", async () => {
  const firstEntry = await createEntry(capacityRace, "capacity-race-first");
  const secondEntry = await createEntry(capacityRace, "capacity-race-second");
  const responses = await Promise.all([
    send(approvePath(capacityRace, firstEntry), {
      userId: capacityRaceOperator.userId,
    }),
    send(approvePath(capacityRace, secondEntry), {
      userId: capacityRaceOperator.userId,
    }),
  ]);
  const results = await Promise.all(responses.map((response) => response.json()));
  assert.equal(responses.filter(({ status }) => status === 200).length, 1);
  assert.equal(responses.filter(({ status }) => status === 409).length, 1);
  assert.equal(
    results.filter(({ status }: { status: string }) => status === "LANE_FULL")
      .length,
    1,
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: capacityRace.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    1,
  );
  assert.equal(
    (await prisma.queueEntryEvent.count({
      where: { queueEntryId: { in: [firstEntry, secondEntry] } },
    })),
    1,
  );
  assert.equal(
    await prisma.queueToken.count({
      where: { queueSessionId: capacityRace.sessionId },
    }),
    0,
  );
});

test("concurrent approval and decline of one entry produce one transition and event", async () => {
  const entryId = await createEntry(stateRace, "state-race-entry");
  const responses = await Promise.all([
    send(approvePath(stateRace, entryId), { userId: stateRaceOperator.userId }),
    send(declinePath(stateRace, entryId), {
      userId: stateRaceOperator.userId,
      body: { reason: "declined concurrently" },
    }),
  ]);
  const results = await Promise.all(responses.map((response) => response.json()));
  assert.equal(responses.filter(({ status }) => status === 200).length, 1);
  assert.equal(responses.filter(({ status }) => status === 409).length, 1);
  assert.equal(
    results.filter(
      ({ status }: { status: string }) => status === "ENTRY_NOT_PENDING",
    ).length,
    1,
  );

  const updatedEntry = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entryId },
    select: { status: true, capacityReserved: true },
  });
  assert.ok(["WAITING", "DECLINED"].includes(updatedEntry.status));
  assert.equal(updatedEntry.capacityReserved, updatedEntry.status === "WAITING");
  assert.equal(await countEvents(entryId), 1);
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: stateRace.sessionLaneId },
      select: { reservedCount: true, lastTokenNumber: true },
    })).reservedCount,
    updatedEntry.status === "WAITING" ? 1 : 0,
  );

  const beforeDoubleApprove = (
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: stateRace.sessionLaneId },
      select: { reservedCount: true },
    })
  ).reservedCount;
  const doubleApproveEntry = await createEntry(stateRace, "double-approve-entry");
  const doubleApproveResponses = await Promise.all([
    send(approvePath(stateRace, doubleApproveEntry), {
      userId: stateRaceOperator.userId,
    }),
    send(approvePath(stateRace, doubleApproveEntry), {
      userId: stateRaceOperator.userId,
    }),
  ]);
  const doubleApproveBodies = await Promise.all(
    doubleApproveResponses.map((response) => response.json()),
  );
  assert.equal(
    doubleApproveResponses.filter(({ status }) => status === 200).length,
    1,
  );
  assert.equal(
    doubleApproveResponses.filter(({ status }) => status === 409).length,
    1,
  );
  assert.equal(
    doubleApproveBodies.filter(
      ({ status }: { status?: string }) => status === "ENTRY_NOT_PENDING",
    ).length,
    1,
  );
  assert.equal(
    (
      await prisma.queueSessionLane.findUniqueOrThrow({
        where: { id: stateRace.sessionLaneId },
        select: { reservedCount: true },
      })
    ).reservedCount,
    beforeDoubleApprove + 1,
  );
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: doubleApproveEntry, action: "APPROVED" },
    }),
    1,
  );
});

test("TASK entries approve only through their matching task lane", async () => {
  const taskEntry = await createEntry(task, "task-approval");
  const response = await send(approvePath(task, taskEntry), {
    userId: taskOperator.userId,
  });
  assert.equal(response.status, 200);
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: taskEntry },
      select: { entryType: true, status: true, capacityReserved: true },
    })).status,
    "WAITING",
  );
});

test("queue operator issues one visit token and retries return the same token", async () => {
  const entryId = await createEntry(tokenIssuance, "visit-with-services");
  await createAdditionalVisitServiceSnapshot(
    tokenIssuance,
    entryId,
    "visit-with-second-service",
  );
  const approved = await send(approvePath(tokenIssuance, entryId), {
    userId: tokenOperator.userId,
  });
  assert.equal(approved.status, 200);

  const response = await send(issueTokenPath(tokenIssuance, entryId), {
    userId: tokenOperator.userId,
  });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.deepEqual(data, {
    token: {
      id: data.token.id,
      number: 1,
      prefix: "A",
      display: "A1",
      status: "waiting",
    },
    entry: { id: entryId, status: "WAITING" },
    lane: {
      id: tokenIssuance.laneId,
      name: `${prefix}-token-lane`,
    },
    session: { id: tokenIssuance.sessionId, status: "open" },
  });
  assert.equal(
    await prisma.queueEntryService.count({ where: { queueEntryId: entryId } }),
    2,
  );
  assert.equal(
    await prisma.queueToken.count({ where: { queueEntryId: entryId } }),
    1,
  );
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: entryId, action: "TOKEN_ALLOCATED" },
    }),
    1,
  );
  assert.deepEqual(
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastTokenNumber: true, lastWaitingSequence: true },
    }),
    { lastTokenNumber: 1, lastWaitingSequence: 1 },
  );

  const retry = await send(issueTokenPath(tokenIssuance, entryId), {
    userId: tokenOperator.userId,
  });
  assert.equal(retry.status, 200);
  assert.deepEqual((await retry.json()).data, data);
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: entryId, action: "TOKEN_ALLOCATED" },
    }),
    1,
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastTokenNumber: true },
    })).lastTokenNumber,
    1,
  );

  const customerId = (
    await prisma.queueEntry.findUniqueOrThrow({
      where: { id: entryId },
      select: { customerId: true },
    })
  ).customerId;
  const activeToken = await get("/api/v1/queues/me/active", customerId);
  assert.equal(activeToken.status, 200);
  const activeData = (await activeToken.json()).data;
  assert.equal(activeData.items.length, 1);
  assert.equal(activeData.items[0].id, entryId);
  assert.equal(activeData.items[0].token.tokenDisplay, "A1");
  const anotherCustomer = await createUser("not-token-customer");
  const privateToken = await get("/api/v1/queues/me/active", anotherCustomer);
  assert.deepEqual((await privateToken.json()).data, { items: [] });

  const publicQueue = await get(
    `/api/v1/branches/${tokenIssuance.branchId}/queue`,
  );
  assert.equal(publicQueue.status, 200);
  const publicBody = await publicQueue.text();
  assert.doesNotMatch(publicBody, /A1/);
});

test("token issuance authorization honors grants, revocations, and management overrides", async () => {
  const entryId = await createApprovedEntry(
    tokenIssuance,
    "token-permission-check",
    tokenOperator.userId,
  );
  const unauthenticated = await send(issueTokenPath(tokenIssuance, entryId));
  assert.equal(unauthenticated.status, 401);
  assert.equal((await unauthenticated.json()).status, "UNAUTHORIZED");

  const customer = await createUser("token-no-membership");
  const noMembership = await send(issueTokenPath(tokenIssuance, entryId), {
    userId: customer,
  });
  assert.equal(noMembership.status, 403);
  assert.equal((await noMembership.json()).status, "STAFF_MEMBERSHIP_REQUIRED");

  const serviceStaffDenied = await send(
    issueTokenPath(tokenIssuance, entryId),
    { userId: tokenServiceStaff.userId },
  );
  assert.equal(serviceStaffDenied.status, 403);
  assert.equal(
    (await serviceStaffDenied.json()).status,
    "INSUFFICIENT_PERMISSION",
  );

  const revokedOperator = await send(
    issueTokenPath(tokenIssuance, entryId),
    { userId: tokenOperatorRevoked.userId },
  );
  assert.equal(revokedOperator.status, 403);
  assert.equal(
    (await revokedOperator.json()).status,
    "INSUFFICIENT_PERMISSION",
  );
  assert.equal(await prisma.queueToken.count({ where: { queueEntryId: entryId } }), 0);
  const operatorIssue = await send(
    issueTokenPath(tokenIssuance, entryId),
    { userId: tokenOperator.userId },
  );
  assert.equal(operatorIssue.status, 200);

  const grantedEntry = await createApprovedEntry(
    tokenIssuance,
    "token-permission-grant",
    tokenOperator.userId,
  );
  const explicitGrant = await send(
    issueTokenPath(tokenIssuance, grantedEntry),
    { userId: tokenServiceStaffGrant.userId },
  );
  assert.equal(explicitGrant.status, 200);

  const managerEntry = await createApprovedEntry(
    tokenIssuance,
    "token-manager-override",
    tokenOperator.userId,
  );
  const managerOverride = await send(
    issueTokenPath(tokenIssuance, managerEntry),
    { userId: tokenManager.userId },
  );
  assert.equal(managerOverride.status, 200);

  const ownerEntry = await createApprovedEntry(
    tokenIssuance,
    "token-owner-override",
    tokenOperator.userId,
  );
  const ownerOverride = await send(
    issueTokenPath(tokenIssuance, ownerEntry),
    { userId: tokenOwner.userId },
  );
  assert.equal(ownerOverride.status, 200);
});

test("pending entries, invalid IDs, and cross-branch entries cannot receive tokens", async () => {
  const pendingEntry = await createEntry(tokenIssuance, "token-pending");
  const notWaiting = await send(
    issueTokenPath(tokenIssuance, pendingEntry),
    { userId: tokenOperator.userId },
  );
  assert.equal(notWaiting.status, 409);
  assert.equal((await notWaiting.json()).status, "ENTRY_NOT_WAITING");

  const otherBranchEntry = await createEntry(otherBranch, "token-other-branch");
  const crossBranch = await send(
    issueTokenPath(tokenIssuance, otherBranchEntry),
    { userId: tokenOperator.userId },
  );
  assert.equal(crossBranch.status, 404);
  assert.equal((await crossBranch.json()).status, "ENTRY_NOT_FOUND");

  const invalidId = await send(
    `/api/v1/staff/branches/${tokenIssuance.branchId}/queue/entries/not-a-uuid/issue-token`,
    { userId: tokenOperator.userId },
  );
  assert.equal(invalidId.status, 400);
  assert.equal((await invalidId.json()).status, "VALIDATION_ERROR");
});

test("FIFO rejects bypasses and numbers tokens sequentially", async () => {
  const initialCounter = (
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastTokenNumber: true },
    })
  ).lastTokenNumber;
  const firstEntry = await createApprovedEntry(
    tokenIssuance,
    "fifo-first",
    tokenOperator.userId,
  );
  const secondEntry = await createApprovedEntry(
    tokenIssuance,
    "fifo-second",
    tokenOperator.userId,
  );
  const thirdEntry = await createApprovedEntry(
    tokenIssuance,
    "fifo-third",
    tokenOperator.userId,
  );

  const bypass = await send(issueTokenPath(tokenIssuance, secondEntry), {
    userId: tokenOperator.userId,
  });
  assert.equal(bypass.status, 409);
  assert.equal((await bypass.json()).status, "FIFO_ORDER_VIOLATION");
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastTokenNumber: true },
    })).lastTokenNumber,
    initialCounter,
  );

  for (const [index, entryId] of [firstEntry, secondEntry, thirdEntry].entries()) {
    const response = await send(issueTokenPath(tokenIssuance, entryId), {
      userId: tokenOperator.userId,
    });
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.token.number, initialCounter + index + 1);
    assert.equal(data.token.display, `A${initialCounter + index + 1}`);
  }
});

test("legacy null sequences use approval time then the stable createdAt/id order", async () => {
  const firstApprovedAt = new Date(Date.now() - 60_000);
  const secondApprovedAt = new Date(Date.now() - 30_000);
  const firstLegacy = await createLegacyWaitingEntry(
    tokenIssuance,
    "legacy-fifo-first",
    firstApprovedAt,
  );
  const secondLegacy = await createLegacyWaitingEntry(
    tokenIssuance,
    "legacy-fifo-second",
    secondApprovedAt,
  );
  const sequencedEntry = await createApprovedEntry(
    tokenIssuance,
    "legacy-fifo-sequenced",
    tokenOperator.userId,
  );

  const bypass = await send(
    issueTokenPath(tokenIssuance, sequencedEntry),
    { userId: tokenOperator.userId },
  );
  assert.equal((await bypass.json()).status, "FIFO_ORDER_VIOLATION");
  const legacyBypass = await send(
    issueTokenPath(tokenIssuance, secondLegacy),
    { userId: tokenOperator.userId },
  );
  assert.equal((await legacyBypass.json()).status, "FIFO_ORDER_VIOLATION");

  for (const entryId of [firstLegacy, secondLegacy, sequencedEntry]) {
    const response = await send(issueTokenPath(tokenIssuance, entryId), {
      userId: tokenOperator.userId,
    });
    assert.equal(response.status, 200);
  }
});

test("concurrent approvals assign unique sequences and concurrent issuance preserves FIFO", async () => {
  const sequenceBefore = (
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastWaitingSequence: true },
    })
  ).lastWaitingSequence;
  const firstEntry = await createEntry(tokenIssuance, "concurrent-approval-first");
  const secondEntry = await createEntry(tokenIssuance, "concurrent-approval-second");
  const approvalResponses = await Promise.all([
    send(approvePath(tokenIssuance, firstEntry), {
      userId: tokenOperator.userId,
    }),
    send(approvePath(tokenIssuance, secondEntry), {
      userId: tokenOperator.userId,
    }),
  ]);
  assert.deepEqual(
    approvalResponses.map(({ status }) => status),
    [200, 200],
  );
  const approvedEntries = await prisma.queueEntry.findMany({
    where: { id: { in: [firstEntry, secondEntry] } },
    select: { id: true, waitingSequence: true },
  });
  assert.deepEqual(
    approvedEntries.map(({ waitingSequence }) => waitingSequence).sort(),
    [sequenceBefore + 1, sequenceBefore + 2],
  );
  const inFifoOrder = approvedEntries
    .sort((left, right) => (left.waitingSequence ?? 0) - (right.waitingSequence ?? 0))
    .map(({ id }) => id);

  const tokenCounterBefore = (
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastTokenNumber: true },
    })
  ).lastTokenNumber;
  const issuanceResponses = await Promise.all(
    inFifoOrder.map((entryId) =>
      send(issueTokenPath(tokenIssuance, entryId), {
        userId: tokenOperator.userId,
      }),
    ),
  );
  for (const response of issuanceResponses) {
    if (response.status !== 200) {
      assert.equal(response.status, 409);
      assert.equal((await response.json()).status, "FIFO_ORDER_VIOLATION");
    }
  }
  for (const entryId of inFifoOrder) {
    const token = await prisma.queueToken.findUnique({
      where: {
        queueEntryId_sessionLaneId: {
          queueEntryId: entryId,
          sessionLaneId: tokenIssuance.sessionLaneId,
        },
      },
    });
    if (!token) {
      const retry = await send(issueTokenPath(tokenIssuance, entryId), {
        userId: tokenOperator.userId,
      });
      assert.equal(retry.status, 200);
    }
  }
  const tokensInFifoOrder = await prisma.queueToken.findMany({
    where: { queueEntryId: { in: inFifoOrder } },
    orderBy: { tokenNumber: "asc" },
    select: { queueEntryId: true, tokenNumber: true },
  });
  assert.deepEqual(
    tokensInFifoOrder.map(({ queueEntryId }) => queueEntryId),
    inFifoOrder,
  );
  assert.deepEqual(
    tokensInFifoOrder.map(({ tokenNumber }) => tokenNumber),
    [tokenCounterBefore + 1, tokenCounterBefore + 2],
  );
});

test("concurrent retries for one entry create one token and one allocation event", async () => {
  const entryId = await createApprovedEntry(
    tokenIssuance,
    "same-entry-concurrent-issue",
    tokenOperator.userId,
  );
  const counterBefore = (
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastTokenNumber: true },
    })
  ).lastTokenNumber;
  const responses = await Promise.all([
    send(issueTokenPath(tokenIssuance, entryId), {
      userId: tokenOperator.userId,
    }),
    send(issueTokenPath(tokenIssuance, entryId), {
      userId: tokenOperator.userId,
    }),
  ]);
  assert.deepEqual(
    responses.map(({ status }) => status),
    [200, 200],
  );
  const results = await Promise.all(responses.map((response) => response.json()));
  assert.equal(results[0].data.token.id, results[1].data.token.id);
  assert.equal(
    await prisma.queueToken.count({ where: { queueEntryId: entryId } }),
    1,
  );
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: entryId, action: "TOKEN_ALLOCATED" },
    }),
    1,
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastTokenNumber: true },
    })).lastTokenNumber,
    counterBefore + 1,
  );
});

test("lane prefixes and numbering are independent within one session", async () => {
  const firstLaneEntry = await createApprovedEntry(
    tokenMultiLane,
    "multi-lane-a",
    tokenMultiLaneOperator.userId,
    0,
  );
  const secondLaneEntry = await createApprovedEntry(
    tokenMultiLane,
    "multi-lane-b",
    tokenMultiLaneOperator.userId,
    1,
  );
  const first = await send(issueTokenPath(tokenMultiLane, firstLaneEntry), {
    userId: tokenMultiLaneOperator.userId,
  });
  const second = await send(issueTokenPath(tokenMultiLane, secondLaneEntry), {
    userId: tokenMultiLaneOperator.userId,
  });
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.deepEqual(
    [(await first.json()).data.token.display, (await second.json()).data.token.display],
    ["A1", "B1"],
  );
});

test("paused lanes and stopping-incoming sessions permit issuance; closed sessions do not", async () => {
  const pausedEntry = await createApprovedEntry(
    tokenIssuance,
    "issue-while-paused",
    tokenOperator.userId,
  );
  await prisma.queueSessionLane.update({
    where: { id: tokenIssuance.sessionLaneId },
    data: { isPaused: true },
  });
  const paused = await send(issueTokenPath(tokenIssuance, pausedEntry), {
    userId: tokenOperator.userId,
  });
  assert.equal(paused.status, 200);
  await prisma.queueSessionLane.update({
    where: { id: tokenIssuance.sessionLaneId },
    data: { isPaused: false },
  });

  const stoppingEntry = await createApprovedEntry(
    tokenIssuance,
    "issue-while-stopping",
    tokenOperator.userId,
  );
  await prisma.queueSession.update({
    where: { id: tokenIssuance.sessionId },
    data: { status: "stopping_incoming", stoppedIncomingAt: new Date() },
  });
  const stopping = await send(issueTokenPath(tokenIssuance, stoppingEntry), {
    userId: tokenOperator.userId,
  });
  assert.equal(stopping.status, 200);

  const closedEntry = await createApprovedEntry(
    tokenClosedSession,
    "issue-after-session-close",
    tokenClosedSessionOperator.userId,
  );
  await prisma.queueSession.update({
    where: { id: tokenClosedSession.sessionId },
    data: { status: "closed", closedAt: new Date() },
  });
  const closed = await send(issueTokenPath(tokenClosedSession, closedEntry), {
    userId: tokenClosedSessionOperator.userId,
  });
  assert.equal(closed.status, 409);
  assert.equal((await closed.json()).status, "QUEUE_SESSION_UNAVAILABLE");
});

test("token and counter roll back when allocation audit insertion fails", async () => {
  const entryId = await createApprovedEntry(
    tokenIssuance,
    "token-audit-rollback",
    tokenOperator.userId,
  );
  const counterBefore = (
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: tokenIssuance.sessionLaneId },
      select: { lastTokenNumber: true },
    })
  ).lastTokenNumber;
  await prisma.$executeRaw`
    CREATE FUNCTION "queue_test_fail_token_allocation_event"()
    RETURNS trigger AS $$
    BEGIN
      IF NEW."action" = 'TOKEN_ALLOCATED' THEN
        RAISE EXCEPTION 'intentional token audit failure';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql
  `;
  await prisma.$executeRaw`
    CREATE TRIGGER "queue_test_fail_token_allocation_event"
    BEFORE INSERT ON "queue_entry_events"
    FOR EACH ROW
    EXECUTE FUNCTION "queue_test_fail_token_allocation_event"()
  `;
  try {
    const failed = await send(issueTokenPath(tokenIssuance, entryId), {
      userId: tokenOperator.userId,
    });
    assert.equal(failed.status, 500);
    assert.equal((await failed.json()).status, "INTERNAL_SERVER_ERROR");
    assert.equal(
      await prisma.queueToken.count({ where: { queueEntryId: entryId } }),
      0,
    );
    assert.equal(
      await prisma.queueEntryEvent.count({
        where: { queueEntryId: entryId, action: "TOKEN_ALLOCATED" },
      }),
      0,
    );
    assert.equal(
      (await prisma.queueSessionLane.findUniqueOrThrow({
        where: { id: tokenIssuance.sessionLaneId },
        select: { lastTokenNumber: true },
      })).lastTokenNumber,
      counterBefore,
    );
  } finally {
    await prisma.$executeRaw`
      DROP TRIGGER "queue_test_fail_token_allocation_event" ON "queue_entry_events"
    `;
    await prisma.$executeRaw`
      DROP FUNCTION "queue_test_fail_token_allocation_event"()
    `;
  }

  const retry = await send(issueTokenPath(tokenIssuance, entryId), {
    userId: tokenOperator.userId,
  });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).data.token.number, counterBefore + 1);
});

test("a new session starts numbering at one for its lane snapshot", async () => {
  const oldLane = await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: tokenIssuance.sessionLaneId },
    select: { laneId: true, branchId: true, capacity: true, tokenPrefix: true },
  });
  await prisma.queueSession.update({
    where: { id: tokenIssuance.sessionId },
    data: { status: "closed", closedAt: new Date() },
  });

  const sessionId = randomUUID();
  const sessionLaneId = randomUUID();
  const now = new Date();
  const nextSessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  await prisma.$transaction(async (transaction) => {
    await transaction.queueSession.create({
      data: {
        id: sessionId,
        branchId: tokenIssuance.branchId,
        sessionDate: nextSessionDate,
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
        laneId: oldLane.laneId,
        branchId: oldLane.branchId,
        capacity: oldLane.capacity,
        tokenPrefix: oldLane.tokenPrefix,
      },
    });
  });
  const nextFixture = {
    ...tokenIssuance,
    sessionId,
    sessionLaneId,
  };
  fixtures.push(nextFixture);

  const entryId = await createApprovedEntry(
    nextFixture,
    "new-session-first-token",
    tokenOperator.userId,
  );
  const response = await send(issueTokenPath(nextFixture, entryId), {
    userId: tokenOperator.userId,
  });
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.token.number, 1);
  assert.equal(data.token.display, "A1");
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: sessionLaneId },
      select: { lastTokenNumber: true, lastWaitingSequence: true },
    })).lastTokenNumber,
    1,
  );
});
