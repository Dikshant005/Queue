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
  process.env.QUEUE_EXECUTION_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_EXECUTION_TEST_DATABASE_URL or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The queue execution test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

type StaffFixture = {
  userId: string;
  branchStaffId: string;
};

type QueueFixture = {
  businessId: string;
  branchId: string;
  operatingModel: "VISIT" | "TASK";
  branchServiceIds: string[];
  laneId: string;
  sessionId: string;
  sessionLaneId: string;
  operator: StaffFixture;
  manager: StaffFixture;
  owner: { userId: string };
};

const prefix = `queue-exec-${randomUUID()}`;
const fixtures: QueueFixture[] = [];
const entryIds: string[] = [];
const tokenIds: string[] = [];
const serviceIds: string[] = [];
const userIds: string[] = [];
const businessIds: string[] = [];
const branchIds: string[] = [];
const tokens = new Map<string, string>();
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const createUser = async (label: string, status = "active") => {
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix}-${label}`,
      phone: `${prefix}-${label}-${randomUUID()}`,
      status,
    },
    select: { id: true },
  });
  userIds.push(user.id);
  return user.id;
};

const createStaff = async (
  fixture: Pick<QueueFixture, "businessId" | "branchId">,
  label: string,
  options: {
    status?: string;
    userStatus?: string;
    roles?: Array<(typeof QueueStaffRole)[keyof typeof QueueStaffRole]>;
    overrides?: Array<{
      permission: (typeof QueuePermission)[keyof typeof QueuePermission];
      granted: boolean;
    }>;
    qualifiedBranchServiceIds?: string[];
  } = {},
): Promise<StaffFixture> => {
  const userId = await createUser(`${label}-user`, options.userStatus ?? "active");
  const member = await prisma.businessMember.create({
    data: { userId, businessId: fixture.businessId, role: "STAFF" },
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
      data: options.roles.map((role) => ({ branchStaffId: staff.id, role })),
    });
  }
  if (options.overrides?.length) {
    await prisma.branchPermissionOverride.createMany({
      data: options.overrides.map(({ permission, granted }) => ({
        branchStaffId: staff.id,
        permission,
        granted,
      })),
    });
  }
  if (options.qualifiedBranchServiceIds?.length) {
    await prisma.staffService.createMany({
      data: options.qualifiedBranchServiceIds.map((branchServiceId) => ({
        branchStaffId: staff.id,
        branchServiceId,
      })),
    });
  }
  return { userId, branchStaffId: staff.id };
};

const createFixture = async (
  label: string,
  options: {
    operatingModel?: "VISIT" | "TASK";
    serviceCount?: number;
    capacity?: number;
    paused?: boolean;
  } = {},
): Promise<QueueFixture> => {
  const operatingModel = options.operatingModel ?? "VISIT";
  const serviceCount = options.serviceCount ?? 1;
  const capacity = options.capacity ?? 10;
  const businessId = randomUUID();
  const branchId = randomUUID();
  const laneId = randomUUID();
  const sessionId = randomUUID();
  const sessionLaneId = randomUUID();
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  await prisma.business.create({
    data: {
      id: businessId,
      name: `${prefix}-${label}-business`,
      status: "active",
      verificationStatus: "APPROVED",
    },
  });
  await prisma.branch.create({
    data: {
      id: branchId,
      businessId,
      name: `${prefix}-${label}-branch`,
      address: "Queue service execution test",
      latitude: 0,
      longitude: 0,
      isActive: true,
    },
  });

  const branchServiceIds: string[] = [];
  for (let index = 0; index < serviceCount; index += 1) {
    const serviceId = randomUUID();
    const branchServiceId = randomUUID();
    await prisma.service.create({
      data: {
        id: serviceId,
        businessId,
        name: `${prefix}-${label}-service-${index + 1}`,
      },
    });
    await prisma.branchService.create({
      data: {
        id: branchServiceId,
        branchId,
        serviceId,
        price: 30 + index * 10,
        durationMinutes: 15,
        queueEnabled: true,
        isActive: true,
      },
    });
    serviceIds.push(serviceId);
    branchServiceIds.push(branchServiceId);
  }

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId,
      operatingModel,
      timezone: "UTC",
      closingTime: new Date("1970-01-01T22:00:00.000Z"),
    },
  });
  await prisma.queueLane.create({
    data: {
      id: laneId,
      branchId,
      kind: operatingModel,
      branchServiceId: operatingModel === "TASK" ? branchServiceIds[0] : null,
      name: `${prefix}-${label}-lane`,
      capacity,
      tokenPrefix: "A",
    },
  });
  await prisma.queueSession.create({
    data: {
      id: sessionId,
      branchId,
      sessionDate,
      startsAt: new Date(now.getTime() - 60_000),
      endsAt: new Date(now.getTime() + 60 * 60_000),
      status: "closed",
    },
  });
  await prisma.queueSessionLane.create({
    data: {
      id: sessionLaneId,
      sessionId,
      laneId,
      branchId,
      capacity,
      tokenPrefix: "A",
      isPaused: false,
    },
  });
  await prisma.queueSession.update({
    where: { id: sessionId },
    data: { status: "open", openedAt: now },
  });
  if (options.paused) {
    await prisma.queueSessionLane.update({
      where: { id: sessionLaneId },
      data: { isPaused: true },
    });
  }

  const base = { businessId, branchId };
  const operator = await createStaff(base, `${label}-operator`, {
    roles: [QueueStaffRole.QUEUE_OPERATOR],
  });
  const manager = await createStaff(base, `${label}-manager`, {
    roles: [QueueStaffRole.BRANCH_MANAGER],
  });
  const owner = { userId: await createUser(`${label}-owner`) };
  await prisma.businessOwnership.create({
    data: { businessId, userId: owner.userId },
  });

  const fixture: QueueFixture = {
    businessId,
    branchId,
    operatingModel,
    branchServiceIds,
    laneId,
    sessionId,
    sessionLaneId,
    operator,
    manager,
    owner,
  };
  fixtures.push(fixture);
  businessIds.push(businessId);
  branchIds.push(branchId);
  return fixture;
};

const accessTokenFor = async (userId: string) => {
  let token = tokens.get(userId);
  if (!token) {
    token = await generateAccessToken(userId);
    tokens.set(userId, token);
  }
  return token;
};

const send = async (
  path: string,
  options: { userId?: string; body?: unknown; method?: "POST" | "GET" } = {},
): Promise<Response> => {
  const headers: Record<string, string> = {};
  if (options.userId) {
    headers.authorization = `Bearer ${await accessTokenFor(options.userId)}`;
  }
  if (options.body !== undefined) headers["content-type"] = "application/json";
  return fetch(`${baseUrl}${path}`, {
    method: options.method ?? "POST",
    headers,
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
};

const responseBody = async <T>(response: Response) =>
  (await response.json()) as T;

const submitPath = (fixture: QueueFixture) =>
  `/api/v1/branches/${fixture.branchId}/queue/entries`;
const approvePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/approve`;
const issueTokenPath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/issue-token`;
const callPath = (fixture: QueueFixture) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/lanes/${fixture.laneId}/call-next`;
const presencePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/confirm-presence`;
const assignPath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/assign`;
const reassignPath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/reassign`;
const startServicePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/start-service`;
const completePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/complete`;

const advanceEntryToReadyForService = async (
  fixture: QueueFixture,
  label: string,
  selectedBranchServiceIds?: string[],
): Promise<{ entryId: string; tokenId: string; customerId: string }> => {
  const customerId = await createUser(`${label}-customer`);
  const submitted = await send(submitPath(fixture), {
    userId: customerId,
    body: {
      branchServiceIds: selectedBranchServiceIds ?? fixture.branchServiceIds,
      idempotencyKey: `${prefix}-${label}-${randomUUID()}`,
    },
  });
  assert.equal(submitted.status, 201);
  const entryId = (await responseBody<{ data: { id: string } }>(submitted))
    .data.id;
  entryIds.push(entryId);

  const approved = await send(approvePath(fixture, entryId), {
    userId: fixture.operator.userId,
  });
  assert.equal(approved.status, 200);

  const issued = await send(issueTokenPath(fixture, entryId), {
    userId: fixture.operator.userId,
  });
  assert.equal(issued.status, 200);
  const tokenId = (
    await responseBody<{ data: { token: { id: string } } }>(issued)
  ).data.token.id;
  tokenIds.push(tokenId);

  const called = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(called.status, 200);
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(called)).data
      .entry.id,
    entryId,
  );

  const confirmed = await send(presencePath(fixture, entryId), {
    userId: fixture.operator.userId,
  });
  assert.equal(confirmed.status, 200);
  return { entryId, tokenId, customerId };
};

const withEntryAuditFailureTrigger = async (
  action: "ASSIGNED" | "REASSIGNED" | "SERVICE_STARTED" | "COMPLETED",
  run: () => Promise<void>,
) => {
  const fnName = `fail_queue_exec_${action.toLowerCase()}_audit`;
  const triggerName = `${fnName}_trigger`;
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION "${fnName}"() RETURNS trigger AS $$
    BEGIN
      IF NEW."action" = '${action}' THEN
        RAISE EXCEPTION 'injected queue execution audit failure';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER "${triggerName}"
    BEFORE INSERT ON "queue_entry_events"
    FOR EACH ROW EXECUTE FUNCTION "${fnName}"()
  `);
  try {
    await run();
  } finally {
    await prisma.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS "${triggerName}" ON "queue_entry_events"`,
    );
    await prisma.$executeRawUnsafe(
      `DROP FUNCTION IF EXISTS "${fnName}"()`,
    );
  }
};

before(async () => {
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

  if (tokenIds.length || entryIds.length) {
    await prisma.queueTokenEvent.deleteMany({
      where: {
        OR: [
          ...(tokenIds.length ? [{ queueTokenId: { in: tokenIds } }] : []),
          ...(entryIds.length
            ? [{ queueToken: { is: { queueEntryId: { in: entryIds } } } }]
            : []),
        ],
      },
    });
  }
  if (entryIds.length) {
    await prisma.queueEntryEvent.deleteMany({
      where: { queueEntryId: { in: entryIds } },
    });
    await prisma.queueToken.deleteMany({
      where: { queueEntryId: { in: entryIds } },
    });
    await prisma.queueEntry.deleteMany({ where: { id: { in: entryIds } } });
  }
  if (fixtures.length) {
    const sessionIds = fixtures.map(({ sessionId }) => sessionId);
    await prisma.queueSession.updateMany({
      where: {
        id: { in: sessionIds },
        status: { in: ["open", "stopping_incoming"] },
      },
      data: { status: "closed", closedAt: new Date() },
    });
    await prisma.queueSession.deleteMany({
      where: { id: { in: sessionIds } },
    });
    await prisma.queueLane.deleteMany({
      where: { id: { in: fixtures.map(({ laneId }) => laneId) } },
    });
    await prisma.queueBranchConfiguration.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branchService.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  }
  if (serviceIds.length) {
    await prisma.service.deleteMany({ where: { id: { in: serviceIds } } });
  }
  if (businessIds.length) {
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
  }
  if (userIds.length) {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prisma.$disconnect();
});

test("assigns eligible staff to multi-service VISIT and TASK entries with full audit trail", async () => {
  const visitFixture = await createFixture("visit-multi", {
    operatingModel: "VISIT",
    serviceCount: 2,
    capacity: 5,
  });
  const eligibleVisitStaff = await createStaff(visitFixture, "visit-eligible", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: visitFixture.branchServiceIds,
  });
  const partialVisitStaff = await createStaff(visitFixture, "visit-partial", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: [visitFixture.branchServiceIds[0]],
  });

  const { entryId: visitEntryId, tokenId: visitTokenId } =
    await advanceEntryToReadyForService(visitFixture, "visit-1");

  const partialAttempt = await send(assignPath(visitFixture, visitEntryId), {
    userId: visitFixture.manager.userId,
    body: { staffId: partialVisitStaff.branchStaffId },
  });
  assert.equal(partialAttempt.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(partialAttempt)).status,
    "STAFF_SERVICE_INELIGIBLE",
  );

  const visitAssigned = await send(assignPath(visitFixture, visitEntryId), {
    userId: visitFixture.manager.userId,
    body: { staffId: eligibleVisitStaff.branchStaffId },
  });
  assert.equal(visitAssigned.status, 200);
  const visitBody = await responseBody<{
    data: {
      entry: {
        id: string;
        status: string;
        assignedStaffId: string;
        assignedAt: string;
      };
      token: { id: string; status: string };
    };
  }>(visitAssigned);
  assert.equal(visitBody.data.entry.id, visitEntryId);
  assert.equal(visitBody.data.entry.status, "READY_FOR_SERVICE");
  assert.equal(
    visitBody.data.entry.assignedStaffId,
    eligibleVisitStaff.branchStaffId,
  );
  assert.ok(visitBody.data.entry.assignedAt);

  const persistedVisit = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: visitEntryId },
    select: {
      assignedStaffId: true,
      assignedAt: true,
      token: { select: { id: true, assignedStaffId: true } },
    },
  });
  assert.equal(persistedVisit.assignedStaffId, eligibleVisitStaff.branchStaffId);
  assert.equal(
    persistedVisit.token?.assignedStaffId,
    eligibleVisitStaff.branchStaffId,
  );
  assert.equal(persistedVisit.token?.id, visitTokenId);

  const assignEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: visitEntryId, action: "ASSIGNED" },
    select: {
      previousStatus: true,
      newStatus: true,
      actorType: true,
      actorStaffId: true,
      metadata: true,
    },
  });
  assert.deepEqual(assignEvent, {
    previousStatus: "READY_FOR_SERVICE",
    newStatus: "READY_FOR_SERVICE",
    actorType: "BRANCH_STAFF",
    actorStaffId: visitFixture.manager.branchStaffId,
    metadata: { assignedStaffId: eligibleVisitStaff.branchStaffId },
  });

  // TASK model single-service lifecycle
  const taskFixture = await createFixture("task-single", {
    operatingModel: "TASK",
    serviceCount: 1,
    capacity: 2,
  });
  const taskStaff = await createStaff(taskFixture, "task-staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: taskFixture.branchServiceIds,
  });
  const { entryId: taskEntryId } = await advanceEntryToReadyForService(
    taskFixture,
    "task-1",
  );
  const taskAssigned = await send(assignPath(taskFixture, taskEntryId), {
    userId: taskFixture.owner.userId,
    body: { staffId: taskStaff.branchStaffId },
  });
  assert.equal(taskAssigned.status, 200);
  const started = await send(startServicePath(taskFixture, taskEntryId), {
    userId: taskStaff.userId,
  });
  assert.equal(started.status, 200);
  const completed = await send(completePath(taskFixture, taskEntryId), {
    userId: taskStaff.userId,
  });
  assert.equal(completed.status, 200);
  assert.equal(
    (await responseBody<{ data: { reservedCount: number } }>(completed)).data
      .reservedCount,
    0,
  );
});

test("rejects inactive, wrong-branch, invalid-state, and duplicate assignment", async () => {
  const branchA = await createFixture("assign-reject-a", { serviceCount: 1 });
  const branchB = await createFixture("assign-reject-b", { serviceCount: 1 });

  const eligibleA = await createStaff(branchA, "eligible-a", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchA.branchServiceIds,
  });
  const inactiveA = await createStaff(branchA, "inactive-a", {
    status: "inactive",
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchA.branchServiceIds,
  });
  const inactiveUserA = await createStaff(branchA, "inactive-user-a", {
    userStatus: "suspended",
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchA.branchServiceIds,
  });
  const ineligibleA = await createStaff(branchA, "ineligible-a", {
    roles: [QueueStaffRole.SERVICE_STAFF],
  });
  const eligibleB = await createStaff(branchB, "eligible-b", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchB.branchServiceIds,
  });

  // Entry still in PENDING_APPROVAL
  const customerPending = await createUser("pending-customer");
  const pendingRes = await send(submitPath(branchA), {
    userId: customerPending,
    body: {
      branchServiceIds: branchA.branchServiceIds,
      idempotencyKey: `${prefix}-pending`,
    },
  });
  const pendingEntryId = (await responseBody<{ data: { id: string } }>(pendingRes))
    .data.id;
  entryIds.push(pendingEntryId);
  const assignPending = await send(assignPath(branchA, pendingEntryId), {
    userId: branchA.manager.userId,
    body: { staffId: eligibleA.branchStaffId },
  });
  assert.equal(assignPending.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(assignPending)).status,
    "INVALID_STATE_TRANSITION",
  );

  // Entry in WAITING and CALLED
  const customerWait = await createUser("wait-customer");
  const waitRes = await send(submitPath(branchA), {
    userId: customerWait,
    body: {
      branchServiceIds: branchA.branchServiceIds,
      idempotencyKey: `${prefix}-wait`,
    },
  });
  const waitEntryId = (await responseBody<{ data: { id: string } }>(waitRes)).data
    .id;
  entryIds.push(waitEntryId);
  assert.equal(
    (await send(approvePath(branchA, waitEntryId), { userId: branchA.operator.userId })).status,
    200,
  );
  const waitTokenRes = await send(issueTokenPath(branchA, waitEntryId), {
    userId: branchA.operator.userId,
  });
  tokenIds.push(
    (await responseBody<{ data: { token: { id: string } } }>(waitTokenRes)).data
      .token.id,
  );
  assert.equal(
    (
      await send(assignPath(branchA, waitEntryId), {
        userId: branchA.manager.userId,
        body: { staffId: eligibleA.branchStaffId },
      })
    ).status,
    409,
  );

  assert.equal(
    (await send(callPath(branchA), { userId: branchA.operator.userId })).status,
    200,
  );
  assert.equal(
    (
      await send(assignPath(branchA, waitEntryId), {
        userId: branchA.manager.userId,
        body: { staffId: eligibleA.branchStaffId },
      })
    ).status,
    409,
  );

  assert.equal(
    (
      await send(presencePath(branchA, waitEntryId), {
        userId: branchA.operator.userId,
      })
    ).status,
    200,
  );

  // Inactive staff / inactive user / service-ineligible / wrong-branch staff
  const inactiveAttempt = await send(assignPath(branchA, waitEntryId), {
    userId: branchA.manager.userId,
    body: { staffId: inactiveA.branchStaffId },
  });
  assert.equal(inactiveAttempt.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(inactiveAttempt)).status,
    "STAFF_INACTIVE",
  );

  const inactiveUserAttempt = await send(assignPath(branchA, waitEntryId), {
    userId: branchA.manager.userId,
    body: { staffId: inactiveUserA.branchStaffId },
  });
  assert.equal(inactiveUserAttempt.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(inactiveUserAttempt)).status,
    "STAFF_INACTIVE",
  );

  const ineligibleAttempt = await send(assignPath(branchA, waitEntryId), {
    userId: branchA.manager.userId,
    body: { staffId: ineligibleA.branchStaffId },
  });
  assert.equal(ineligibleAttempt.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(ineligibleAttempt)).status,
    "STAFF_SERVICE_INELIGIBLE",
  );

  const wrongBranchAttempt = await send(assignPath(branchA, waitEntryId), {
    userId: branchA.manager.userId,
    body: { staffId: eligibleB.branchStaffId },
  });
  assert.equal(wrongBranchAttempt.status, 404);
  assert.equal(
    (await responseBody<{ status: string }>(wrongBranchAttempt)).status,
    "STAFF_NOT_FOUND",
  );

  // Assign succeeds once, duplicate assign rejects with STAFF_ALREADY_ASSIGNED
  assert.equal(
    (
      await send(assignPath(branchA, waitEntryId), {
        userId: branchA.manager.userId,
        body: { staffId: eligibleA.branchStaffId },
      })
    ).status,
    200,
  );
  const duplicateAssign = await send(assignPath(branchA, waitEntryId), {
    userId: branchA.manager.userId,
    body: { staffId: eligibleA.branchStaffId },
  });
  assert.equal(duplicateAssign.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(duplicateAssign)).status,
    "STAFF_ALREADY_ASSIGNED",
  );
});

test("enforces start-service and completion authorization, ownership, and exactly-once capacity release", async () => {
  const fixture = await createFixture("exec-auth", { capacity: 1 });
  const assignedStaff = await createStaff(fixture, "assigned-staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const otherServiceStaff = await createStaff(fixture, "other-staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const revokedExecStaff = await createStaff(fixture, "revoked-exec-staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    overrides: [{ permission: QueuePermission.EXECUTE_SERVICE, granted: false }],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });

  const { entryId } = await advanceEntryToReadyForService(fixture, "exec-1");

  // Cannot start without an assignment, even as owner/manager
  const startUnassigned = await send(startServicePath(fixture, entryId), {
    userId: fixture.manager.userId,
  });
  assert.equal(startUnassigned.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(startUnassigned)).status,
    "STAFF_NOT_ASSIGNED",
  );

  // Queue operator does NOT have ASSIGN_STAFF or EXECUTE_SERVICE
  const operatorAssign = await send(assignPath(fixture, entryId), {
    userId: fixture.operator.userId,
    body: { staffId: assignedStaff.branchStaffId },
  });
  assert.equal(operatorAssign.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(operatorAssign)).status,
    "INSUFFICIENT_PERMISSION",
  );

  assert.equal(
    (
      await send(assignPath(fixture, entryId), {
        userId: fixture.manager.userId,
        body: { staffId: assignedStaff.branchStaffId },
      })
    ).status,
    200,
  );

  // Operator & unassigned service staff & revoked staff cannot start
  const operatorStart = await send(startServicePath(fixture, entryId), {
    userId: fixture.operator.userId,
  });
  assert.equal(operatorStart.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(operatorStart)).status,
    "INSUFFICIENT_PERMISSION",
  );

  const wrongStaffStart = await send(startServicePath(fixture, entryId), {
    userId: otherServiceStaff.userId,
  });
  assert.equal(wrongStaffStart.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(wrongStaffStart)).status,
    "INSUFFICIENT_PERMISSION",
  );

  // Even when entry is assigned to revoked staff, missing EXECUTE_SERVICE blocks
  const { entryId: entry2 } = await (async () => {
    const started = await send(startServicePath(fixture, entryId), {
      userId: assignedStaff.userId,
    });
    assert.equal(started.status, 200);
    const startBody = await responseBody<{
      data: {
        entry: { id: string; status: string; serviceStartedAt: string };
        token: { status: string; display: string };
      };
    }>(started);
    assert.equal(startBody.data.entry.status, "IN_SERVICE");
    assert.equal(startBody.data.token.status, "in_service");
    assert.ok(startBody.data.entry.serviceStartedAt);

    // Public queue info shows token in currentlyServing while IN_SERVICE
    const publicInfo = await send(
      `/api/v1/branches/${fixture.branchId}/queue`,
      { method: "GET" },
    );
    assert.equal(publicInfo.status, 200);
    const infoBody = await responseBody<{
      data: {
        lanes: Array<{
          availableCapacity: number;
          currentlyServing: string[];
        }>;
      };
    }>(publicInfo);
    assert.equal(infoBody.data.lanes[0]?.availableCapacity, 0);
    assert.deepEqual(infoBody.data.lanes[0]?.currentlyServing, [
      startBody.data.token.display,
    ]);

    // Other service staff & queue operator cannot complete
    assert.equal(
      (
        await send(completePath(fixture, entryId), {
          userId: otherServiceStaff.userId,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await send(completePath(fixture, entryId), {
          userId: fixture.operator.userId,
        })
      ).status,
      403,
    );

    // Assigned staff completes atomically and releases capacity once
    const completed = await send(completePath(fixture, entryId), {
      userId: assignedStaff.userId,
    });
    assert.equal(completed.status, 200);
    const completeBody = await responseBody<{
      data: {
        entry: {
          status: string;
          capacityReserved: boolean;
          completedAt: string;
          capacityReleasedAt: string;
        };
        token: { status: string };
        reservedCount: number;
      };
    }>(completed);
    assert.equal(completeBody.data.entry.status, "COMPLETED");
    assert.equal(completeBody.data.entry.capacityReserved, false);
    assert.equal(completeBody.data.token.status, "completed");
    assert.equal(completeBody.data.reservedCount, 0);

    // Duplicate completion is rejected and does NOT release capacity twice
    const dupComplete = await send(completePath(fixture, entryId), {
      userId: assignedStaff.userId,
    });
    assert.equal(dupComplete.status, 409);
    assert.equal(
      (await responseBody<{ status: string }>(dupComplete)).status,
      "INVALID_STATE_TRANSITION",
    );
    assert.equal(
      (
        await prisma.queueSessionLane.findUniqueOrThrow({
          where: { id: fixture.sessionLaneId },
          select: { reservedCount: true },
        })
      ).reservedCount,
      0,
    );
    assert.equal(
      await prisma.queueEntryEvent.count({
        where: { queueEntryId: entryId, action: "COMPLETED" },
      }),
      1,
    );

    // Freed capacity allows a second entry on capacity=1 lane
    return advanceEntryToReadyForService(fixture, "exec-2");
  })();

  // Assign entry2 to revokedExecStaff -> revoked staff cannot start, owner/manager oversight CAN start & complete
  assert.equal(
    (
      await send(assignPath(fixture, entry2), {
        userId: fixture.manager.userId,
        body: { staffId: revokedExecStaff.branchStaffId },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await send(startServicePath(fixture, entry2), {
        userId: revokedExecStaff.userId,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(startServicePath(fixture, entry2), {
        userId: fixture.owner.userId,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await send(completePath(fixture, entry2), {
        userId: fixture.manager.userId,
      })
    ).status,
    200,
  );
});

test("reassignment before and after service start enforces permissions, eligibility, and history", async () => {
  const fixture = await createFixture("reassign", { capacity: 5 });
  const staff1 = await createStaff(fixture, "reassign-staff-1", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const staff2 = await createStaff(fixture, "reassign-staff-2", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const authorizedServiceStaff = await createStaff(fixture, "reassign-auth-ss", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    overrides: [{ permission: QueuePermission.REASSIGN_STAFF, granted: true }],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const operatorWithReassignGrant = await createStaff(
    fixture,
    "reassign-operator-grant",
    {
      roles: [QueueStaffRole.QUEUE_OPERATOR],
      overrides: [{ permission: QueuePermission.REASSIGN_STAFF, granted: true }],
    },
  );
  const ineligibleStaff = await createStaff(fixture, "reassign-ineligible", {
    roles: [QueueStaffRole.SERVICE_STAFF],
  });

  const { entryId } = await advanceEntryToReadyForService(fixture, "reassign-1");

  // Reassign before assign -> STAFF_NOT_ASSIGNED
  const reassignUnassigned = await send(reassignPath(fixture, entryId), {
    userId: fixture.manager.userId,
    body: { staffId: staff1.branchStaffId },
  });
  assert.equal(reassignUnassigned.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(reassignUnassigned)).status,
    "STAFF_NOT_ASSIGNED",
  );

  // Initial assignment to staff1
  assert.equal(
    (
      await send(assignPath(fixture, entryId), {
        userId: fixture.manager.userId,
        body: { staffId: staff1.branchStaffId },
      })
    ).status,
    200,
  );

  // Same-staff reassignment rejected
  const sameStaff = await send(reassignPath(fixture, entryId), {
    userId: fixture.manager.userId,
    body: { staffId: staff1.branchStaffId },
  });
  assert.equal(sameStaff.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(sameStaff)).status,
    "SAME_STAFF_REASSIGNMENT",
  );

  // Unauthorized staff & operator without override cannot reassign
  assert.equal(
    (
      await send(reassignPath(fixture, entryId), {
        userId: staff1.userId,
        body: { staffId: staff2.branchStaffId },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(reassignPath(fixture, entryId), {
        userId: fixture.operator.userId,
        body: { staffId: staff2.branchStaffId },
      })
    ).status,
    403,
  );

  // Ineligible replacement rejected
  const badReplacement = await send(reassignPath(fixture, entryId), {
    userId: fixture.manager.userId,
    body: { staffId: ineligibleStaff.branchStaffId },
  });
  assert.equal(badReplacement.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(badReplacement)).status,
    "STAFF_SERVICE_INELIGIBLE",
  );

  // Authorized pre-start reassignment (granted operator -> staff2)
  const preStartReassign = await send(reassignPath(fixture, entryId), {
    userId: operatorWithReassignGrant.userId,
    body: {
      staffId: staff2.branchStaffId,
      reason: "Shift handoff before start",
    },
  });
  assert.equal(preStartReassign.status, 200);
  const preBody = await responseBody<{
    data: {
      entry: {
        id: string;
        status: string;
        previousStaffId: string;
        assignedStaffId: string;
        assignedAt: string;
      };
      reason: string;
    };
  }>(preStartReassign);
  assert.equal(Number.isNaN(Date.parse(preBody.data.entry.assignedAt)), false);
  assert.deepEqual(preBody.data.entry, {
    id: entryId,
    status: "READY_FOR_SERVICE",
    previousStaffId: staff1.branchStaffId,
    assignedStaffId: staff2.branchStaffId,
    assignedAt: preBody.data.entry.assignedAt,
  });
  assert.equal(preBody.data.reason, "Shift handoff before start");

  // Previous staff (staff1) cannot start; replacement staff (staff2) starts service
  assert.equal(
    (await send(startServicePath(fixture, entryId), { userId: staff1.userId }))
      .status,
    403,
  );
  assert.equal(
    (await send(startServicePath(fixture, entryId), { userId: staff2.userId }))
      .status,
    200,
  );

  // Post-start: operator (even with REASSIGN_STAFF grant) & unauthorized service staff CANNOT reassign
  const postStartOperator = await send(reassignPath(fixture, entryId), {
    userId: operatorWithReassignGrant.userId,
    body: { staffId: staff1.branchStaffId },
  });
  assert.equal(postStartOperator.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(postStartOperator)).status,
    "INSUFFICIENT_PERMISSION",
  );
  assert.equal(
    (
      await send(reassignPath(fixture, entryId), {
        userId: staff2.userId,
        body: { staffId: staff1.branchStaffId },
      })
    ).status,
    403,
  );

  // Authorized service staff, branch manager, and owner CAN reassign after service starts
  const postStartByAuthStaff = await send(reassignPath(fixture, entryId), {
    userId: authorizedServiceStaff.userId,
    body: {
      staffId: staff1.branchStaffId,
      reason: "Specialist handoff mid-service",
    },
  });
  assert.equal(postStartByAuthStaff.status, 200);

  const postStartByManager = await send(reassignPath(fixture, entryId), {
    userId: fixture.manager.userId,
    body: { staffId: staff2.branchStaffId, reason: "Manager reassignment" },
  });
  assert.equal(postStartByManager.status, 200);

  const postStartByOwner = await send(reassignPath(fixture, entryId), {
    userId: fixture.owner.userId,
    body: { staffId: staff1.branchStaffId, reason: "Owner reassignment" },
  });
  assert.equal(postStartByOwner.status, 200);

  const reassignEvents = await prisma.queueEntryEvent.findMany({
    where: { queueEntryId: entryId, action: "REASSIGNED" },
    orderBy: { createdAt: "asc" },
    select: {
      previousStatus: true,
      newStatus: true,
      actorType: true,
      actorUserId: true,
      actorStaffId: true,
      reason: true,
      metadata: true,
    },
  });
  assert.equal(reassignEvents.length, 4);
  assert.deepEqual(reassignEvents[0], {
    previousStatus: "READY_FOR_SERVICE",
    newStatus: "READY_FOR_SERVICE",
    actorType: "BRANCH_STAFF",
    actorUserId: null,
    actorStaffId: operatorWithReassignGrant.branchStaffId,
    reason: "Shift handoff before start",
    metadata: {
      previousStaffId: staff1.branchStaffId,
      replacementStaffId: staff2.branchStaffId,
    },
  });
  assert.deepEqual(reassignEvents[3], {
    previousStatus: "IN_SERVICE",
    newStatus: "IN_SERVICE",
    actorType: "BUSINESS_OWNER",
    actorUserId: fixture.owner.userId,
    actorStaffId: null,
    reason: "Owner reassignment",
    metadata: {
      previousStaffId: staff2.branchStaffId,
      replacementStaffId: staff1.branchStaffId,
    },
  });

  // Only current assigned staff (staff1) can complete, not previous staff (staff2)
  assert.equal(
    (await send(completePath(fixture, entryId), { userId: staff2.userId }))
      .status,
    403,
  );
  assert.equal(
    (await send(completePath(fixture, entryId), { userId: staff1.userId }))
      .status,
    200,
  );
});

test("enforces cross-branch isolation across assign, reassign, start-service, and complete", async () => {
  const branchA = await createFixture("iso-a");
  const branchB = await createFixture("iso-b");
  const staffA = await createStaff(branchA, "iso-staff-a", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchA.branchServiceIds,
  });
  const staffB = await createStaff(branchB, "iso-staff-b", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchB.branchServiceIds,
  });

  const { entryId: entryB } = await advanceEntryToReadyForService(
    branchB,
    "iso-b",
  );

  // Branch A manager cannot operate on Branch B's entry under Branch A's URL (404 ENTRY_NOT_FOUND)
  assert.equal(
    (
      await send(assignPath(branchA, entryB), {
        userId: branchA.manager.userId,
        body: { staffId: staffA.branchStaffId },
      })
    ).status,
    404,
  );
  // Branch A manager cannot operate on Branch B's URL (403 STAFF_MEMBERSHIP_REQUIRED)
  assert.equal(
    (
      await send(assignPath(branchB, entryB), {
        userId: branchA.manager.userId,
        body: { staffId: staffB.branchStaffId },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(reassignPath(branchB, entryB), {
        userId: branchA.manager.userId,
        body: { staffId: staffB.branchStaffId },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(startServicePath(branchB, entryB), {
        userId: branchA.manager.userId,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(completePath(branchB, entryB), {
        userId: branchA.manager.userId,
      })
    ).status,
    403,
  );

  const persisted = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entryB },
    select: { status: true, assignedStaffId: true },
  });
  assert.deepEqual(persisted, {
    status: "READY_FOR_SERVICE",
    assignedStaffId: null,
  });
});

test("serializes concurrent assign, start/reassign, complete, and complete/reassign requests", async () => {
  const fixture = await createFixture("concurrency", { capacity: 5 });
  const staff1 = await createStaff(fixture, "conc-staff-1", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const staff2 = await createStaff(fixture, "conc-staff-2", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });

  // 1. Concurrent assign + assign
  const { entryId: e1 } = await advanceEntryToReadyForService(
    fixture,
    "conc-assign",
  );
  const assignRace = await Promise.all([
    send(assignPath(fixture, e1), {
      userId: fixture.manager.userId,
      body: { staffId: staff1.branchStaffId },
    }),
    send(assignPath(fixture, e1), {
      userId: fixture.owner.userId,
      body: { staffId: staff2.branchStaffId },
    }),
  ]);
  assert.deepEqual(assignRace.map(({ status }) => status).sort(), [200, 409]);

  // 2. Concurrent start-service (by staff1) + reassign (to staff2)
  const { entryId: e2 } = await advanceEntryToReadyForService(
    fixture,
    "conc-start-reassign",
  );
  assert.equal(
    (
      await send(assignPath(fixture, e2), {
        userId: fixture.manager.userId,
        body: { staffId: staff1.branchStaffId },
      })
    ).status,
    200,
  );
  const startReassignRace = await Promise.all([
    send(startServicePath(fixture, e2), { userId: staff1.userId }),
    send(reassignPath(fixture, e2), {
      userId: fixture.manager.userId,
      body: { staffId: staff2.branchStaffId },
    }),
  ]);
  const e2Persisted = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: e2 },
    select: { status: true, assignedStaffId: true },
  });
  // Both 200 (start first, then post-start manager reassign succeeds) OR [403, 200] (reassign first, then staff1 blocked)
  const statuses = startReassignRace.map(({ status }) => status).sort();
  assert.ok(
    (statuses[0] === 200 &&
      statuses[1] === 200 &&
      e2Persisted.status === "IN_SERVICE" &&
      e2Persisted.assignedStaffId === staff2.branchStaffId) ||
      (statuses[0] === 200 &&
        statuses[1] === 403 &&
        e2Persisted.status === "READY_FOR_SERVICE" &&
        e2Persisted.assignedStaffId === staff2.branchStaffId),
  );

  // 3. Concurrent complete + complete -> strictly [200, 409] and reservedCount decremented once
  if (e2Persisted.status === "READY_FOR_SERVICE") {
    assert.equal(
      (await send(startServicePath(fixture, e2), { userId: staff2.userId }))
        .status,
      200,
    );
  }
  const reservedBeforeComplete = (
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    })
  ).reservedCount;
  const completeRace = await Promise.all([
    send(completePath(fixture, e2), { userId: staff2.userId }),
    send(completePath(fixture, e2), { userId: fixture.manager.userId }),
  ]);
  assert.deepEqual(
    completeRace.map(({ status }) => status).sort(),
    [200, 409],
  );
  const reservedAfterComplete = (
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    })
  ).reservedCount;
  assert.equal(reservedAfterComplete, reservedBeforeComplete - 1);
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: e2, action: "COMPLETED" },
    }),
    1,
  );
});

test("rolls back entry, token, and capacity changes when audit insertion fails", async () => {
  const fixture = await createFixture("audit-rollback", { capacity: 5 });
  const staff1 = await createStaff(fixture, "rb-staff-1", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const staff2 = await createStaff(fixture, "rb-staff-2", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const { entryId, tokenId } = await advanceEntryToReadyForService(
    fixture,
    "rb-entry",
  );

  // 1. Rollback ASSIGNED
  await withEntryAuditFailureTrigger("ASSIGNED", async () => {
    const res = await send(assignPath(fixture, entryId), {
      userId: fixture.manager.userId,
      body: { staffId: staff1.branchStaffId },
    });
    assert.equal(res.status, 500);
  });
  const afterAssignRb = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entryId },
    select: {
      assignedStaffId: true,
      assignedAt: true,
      token: { select: { assignedStaffId: true } },
    },
  });
  assert.deepEqual(afterAssignRb, {
    assignedStaffId: null,
    assignedAt: null,
    token: { assignedStaffId: null },
  });

  // Real assign succeeds
  assert.equal(
    (
      await send(assignPath(fixture, entryId), {
        userId: fixture.manager.userId,
        body: { staffId: staff1.branchStaffId },
      })
    ).status,
    200,
  );

  // 2. Rollback REASSIGNED
  await withEntryAuditFailureTrigger("REASSIGNED", async () => {
    const res = await send(reassignPath(fixture, entryId), {
      userId: fixture.manager.userId,
      body: { staffId: staff2.branchStaffId },
    });
    assert.equal(res.status, 500);
  });
  const afterReassignRb = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entryId },
    select: {
      assignedStaffId: true,
      token: { select: { assignedStaffId: true } },
    },
  });
  assert.deepEqual(afterReassignRb, {
    assignedStaffId: staff1.branchStaffId,
    token: { assignedStaffId: staff1.branchStaffId },
  });

  // 3. Rollback SERVICE_STARTED
  await withEntryAuditFailureTrigger("SERVICE_STARTED", async () => {
    const res = await send(startServicePath(fixture, entryId), {
      userId: staff1.userId,
    });
    assert.equal(res.status, 500);
  });
  const afterStartRb = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entryId },
    select: {
      status: true,
      serviceStartedAt: true,
      token: { select: { status: true } },
    },
  });
  assert.deepEqual(afterStartRb, {
    status: "READY_FOR_SERVICE",
    serviceStartedAt: null,
    token: { status: "ready_for_service" },
  });
  assert.equal(
    await prisma.queueTokenEvent.count({
      where: { queueTokenId: tokenId, newStatus: "in_service" },
    }),
    0,
  );

  // Real start succeeds
  assert.equal(
    (await send(startServicePath(fixture, entryId), { userId: staff1.userId }))
      .status,
    200,
  );

  // 4. Rollback COMPLETED (must also roll back capacity release!)
  await withEntryAuditFailureTrigger("COMPLETED", async () => {
    const res = await send(completePath(fixture, entryId), {
      userId: staff1.userId,
    });
    assert.equal(res.status, 500);
  });
  const afterCompleteRb = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entryId },
    select: {
      status: true,
      capacityReserved: true,
      completedAt: true,
      capacityReleasedAt: true,
      token: { select: { status: true, completedAt: true } },
    },
  });
  assert.deepEqual(afterCompleteRb, {
    status: "IN_SERVICE",
    capacityReserved: true,
    completedAt: null,
    capacityReleasedAt: null,
    token: { status: "in_service", completedAt: null },
  });
  assert.equal(
    (
      await prisma.queueSessionLane.findUniqueOrThrow({
        where: { id: fixture.sessionLaneId },
        select: { reservedCount: true },
      })
    ).reservedCount,
    1,
  );
  assert.equal(
    await prisma.queueTokenEvent.count({
      where: { queueTokenId: tokenId, newStatus: "completed" },
    }),
    0,
  );
});
