import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.QUEUE_SUBMISSION_TEST_DATABASE_URL ??
  process.env.QUEUE_INFO_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_SUBMISSION_TEST_DATABASE_URL or QUEUE_INFO_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The queue submission test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");
const { submitCustomerQueueEntry } = await import(
  "../src/services/queue_entry_service.js"
);

type ServiceOptions = {
  active?: boolean;
  queueEnabled?: boolean;
  durationMinutes?: number;
};

type FixtureOptions = {
  operatingModel?: "VISIT" | "TASK";
  serviceOptions?: ServiceOptions[];
  branchActive?: boolean;
  businessStatus?: string;
  configured?: boolean;
  sessionStatus?: "open" | "stopping_incoming" | null;
  capacity?: number;
  paused?: boolean;
  inactiveLaneServiceIndex?: number;
};

type ServiceFixture = {
  id: string;
  branchServiceId: string;
  laneId: string | null;
};

type Fixture = {
  branchId: string;
  businessId: string;
  sessionId: string | null;
  laneIds: string[];
  sessionLaneIds: string[];
  services: ServiceFixture[];
};

const prefix = `queue-submission-test-${randomUUID()}`;
const fixtures: Fixture[] = [];
const businessIds: string[] = [];
const branchIds: string[] = [];
const serviceIds: string[] = [];
const userIds: string[] = [];
const accessTokens = new Map<string, string>();
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;
let visitFixture: Fixture;
let taskFixture: Fixture;
let disabledFixture: Fixture;
let crossBranchFixture: Fixture;
let inactiveBranchFixture: Fixture;
let inactiveBusinessFixture: Fixture;
let noSessionFixture: Fixture;
let stoppingFixture: Fixture;
let pausedFixture: Fixture;
let fullFixture: Fixture;
let inactiveLaneFixture: Fixture;
let incompleteFixture: Fixture;
let rollbackFixture: Fixture;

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

const createFixture = async (
  label: string,
  options: FixtureOptions = {},
): Promise<Fixture> => {
  const {
    operatingModel = "VISIT",
    serviceOptions = [{}, {}],
    branchActive = true,
    businessStatus = "active",
    configured = true,
    sessionStatus = "open",
    capacity = 5,
    paused = false,
    inactiveLaneServiceIndex,
  } = options;
  const businessId = randomUUID();
  const branchId = randomUUID();
  const serviceIdsForFixture = serviceOptions.map(() => randomUUID());
  const branchServiceIds = serviceOptions.map(() => randomUUID());
  const visitLaneId = randomUUID();
  const taskLaneIds = serviceOptions.map(() => randomUUID());
  const laneIds =
    operatingModel === "VISIT" ? [visitLaneId] : taskLaneIds;
  const sessionId = sessionStatus ? randomUUID() : null;
  const sessionLaneIds: string[] = [];
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  await prisma.$transaction(async (transaction) => {
    await transaction.business.create({
      data: {
        id: businessId,
        name: `${prefix}-${label}-business`,
        status: businessStatus,
        verificationStatus: businessStatus === "active" ? "APPROVED" : null,
      },
    });
    await transaction.branch.create({
      data: {
        id: branchId,
        businessId,
        name: `${prefix}-${label}-branch`,
        address: "Queue submission test",
        latitude: 0,
        longitude: 0,
        isActive: branchActive,
      },
    });

    for (const [index, serviceId] of serviceIdsForFixture.entries()) {
      await transaction.service.create({
        data: {
          id: serviceId,
          businessId,
          name: `${prefix}-${label}-service-${index}`,
        },
      });
      const serviceOptionsForFixture = serviceOptions[index];
      await transaction.branchService.create({
        data: {
          id: branchServiceIds[index],
          branchId,
          serviceId,
          price: 10 + index,
          durationMinutes: serviceOptionsForFixture.durationMinutes ?? 15 + index,
          isActive: serviceOptionsForFixture.active ?? true,
          queueEnabled: serviceOptionsForFixture.queueEnabled ?? true,
        },
      });
    }

    await transaction.queueBranchConfiguration.create({
      data: {
        id: randomUUID(),
        branchId,
        operatingModel,
        timezone: configured ? "UTC" : null,
        closingTime: configured
          ? new Date("1970-01-01T22:00:00.000Z")
          : null,
      },
    });

    for (const [index, laneId] of laneIds.entries()) {
      const laneActive = index !== inactiveLaneServiceIndex;
      await transaction.queueLane.create({
        data: {
          id: laneId,
          branchId,
          kind: operatingModel,
          branchServiceId:
            operatingModel === "TASK" ? branchServiceIds[index] : null,
          name: configured ? `${prefix}-${label}-lane-${index}` : null,
          capacity: configured ? capacity : null,
          tokenPrefix: configured ? `Q${label.slice(0, 3).toUpperCase()}${index}` : null,
          isActive: laneActive,
        },
      });
    }

    if (sessionId && sessionStatus) {
      await transaction.queueSession.create({
        data: {
          id: sessionId,
          branchId,
          sessionDate,
          startsAt: new Date(now.getTime() - 60_000),
          endsAt: new Date(now.getTime() + 60 * 60_000),
          openedAt: now,
          status: sessionStatus,
        },
      });

      for (const [index, laneId] of laneIds.entries()) {
        if (index === inactiveLaneServiceIndex) continue;
        const sessionLaneId = randomUUID();
        sessionLaneIds.push(sessionLaneId);
        await transaction.queueSessionLane.create({
          data: {
            id: sessionLaneId,
            sessionId,
            laneId,
            branchId,
            capacity,
            tokenPrefix: `Q${label.slice(0, 3).toUpperCase()}${index}`,
          },
        });
      }
    }
  });

  if (paused && sessionLaneIds[0]) {
    await prisma.queueSessionLane.update({
      where: { id: sessionLaneIds[0] },
      data: { isPaused: true },
    });
  }

  const fixture: Fixture = {
    branchId,
    businessId,
    sessionId,
    laneIds,
    sessionLaneIds,
    services: serviceIdsForFixture.map((id, index) => ({
      id,
      branchServiceId: branchServiceIds[index],
      laneId: operatingModel === "TASK" ? taskLaneIds[index] : null,
    })),
  };
  fixtures.push(fixture);
  businessIds.push(businessId);
  branchIds.push(branchId);
  serviceIds.push(...serviceIdsForFixture);
  return fixture;
};

const post = async (
  branchId: string,
  userId: string | undefined,
  body: unknown,
) => {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (userId) {
    let token = accessTokens.get(userId);
    if (!token) {
      token = await generateAccessToken(userId);
      accessTokens.set(userId, token);
    }
    headers.authorization = `Bearer ${token}`;
  }
  return fetch(`${baseUrl}/api/v1/branches/${branchId}/queue/entries`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
};

const requestBody = (branchServiceIds: string[], idempotencyKey = randomUUID()) => ({
  branchServiceIds,
  idempotencyKey,
});

before(async () => {
  visitFixture = await createFixture("visit");
  taskFixture = await createFixture("task", {
    operatingModel: "TASK",
  });
  disabledFixture = await createFixture("disabled", {
    serviceOptions: [{ active: false }, {}],
  });
  crossBranchFixture = await createFixture("cross-branch");
  inactiveBranchFixture = await createFixture("inactive-branch", {
    branchActive: false,
  });
  inactiveBusinessFixture = await createFixture("inactive-business", {
    businessStatus: "inactive",
  });
  noSessionFixture = await createFixture("no-session", {
    sessionStatus: null,
  });
  stoppingFixture = await createFixture("stopping", {
    sessionStatus: "stopping_incoming",
  });
  pausedFixture = await createFixture("paused", { paused: true });
  fullFixture = await createFixture("full", { capacity: 0 });
  inactiveLaneFixture = await createFixture("inactive-lane", {
    operatingModel: "TASK",
    inactiveLaneServiceIndex: 0,
  });
  incompleteFixture = await createFixture("incomplete", {
    configured: false,
    sessionStatus: null,
  });
  rollbackFixture = await createFixture("rollback", {
    serviceOptions: [{ durationMinutes: 0 }],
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

  const sessionIds = fixtures
    .map(({ sessionId }) => sessionId)
    .filter((id): id is string => id !== null);
  if (sessionIds.length > 0) {
    await prisma.queueSession.updateMany({
      where: { id: { in: sessionIds }, status: { not: "closed" } },
      data: { status: "closed", closedAt: new Date() },
    });
    await prisma.queueToken.deleteMany({
      where: { queueSessionId: { in: sessionIds } },
    });
  }
  if (branchIds.length > 0) {
    await prisma.queueEntry.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.queueSession.deleteMany({ where: { id: { in: sessionIds } } });
    await prisma.queueLane.deleteMany({ where: { branchId: { in: branchIds } } });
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

test("authenticated VISIT creates one pending entry with ordered service snapshots", async () => {
  const customerId = await createUser("visit-customer");
  const selected = visitFixture.services;
  const idempotencyKey = randomUUID();
  const response = await post(
    visitFixture.branchId,
    customerId,
    requestBody(
      [selected[1].branchServiceId, selected[0].branchServiceId],
      idempotencyKey,
    ),
  );

  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.entryType, "CUSTOMER_VISIT");
  assert.equal(data.status, "PENDING_APPROVAL");
  assert.deepEqual(data.services, [
    {
      branchServiceId: selected[1].branchServiceId,
      name: `${prefix}-visit-service-1`,
      price: 11,
      durationMinutes: 16,
      order: 0,
    },
    {
      branchServiceId: selected[0].branchServiceId,
      name: `${prefix}-visit-service-0`,
      price: 10,
      durationMinutes: 15,
      order: 1,
    },
  ]);
  const persistedEntry = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: data.id },
    select: {
      branchId: true,
      queueLaneId: true,
      sessionLaneId: true,
      customerId: true,
      idempotencyKey: true,
      requestFingerprint: true,
      capacityReserved: true,
      createdAt: true,
      sessionLane: { select: { sessionId: true } },
    },
  });
  assert.equal(persistedEntry.branchId, visitFixture.branchId);
  assert.equal(persistedEntry.queueLaneId, visitFixture.laneIds[0]);
  assert.equal(persistedEntry.sessionLaneId, visitFixture.sessionLaneIds[0]);
  assert.equal(persistedEntry.sessionLane.sessionId, visitFixture.sessionId);
  assert.equal(persistedEntry.customerId, customerId);
  assert.equal(persistedEntry.idempotencyKey, idempotencyKey);
  assert.equal(persistedEntry.requestFingerprint?.length, 64);
  assert.equal(persistedEntry.capacityReserved, false);
  assert.ok(persistedEntry.createdAt instanceof Date);
  assert.equal(
    await prisma.queueEntry.count({
      where: { id: data.id, customerId, capacityReserved: false },
    }),
    1,
  );
  assert.equal(
    await prisma.queueToken.count({ where: { queueEntryId: data.id } }),
    0,
  );
});

test("authenticated TASK creates one pending service-specific entry", async () => {
  const customerId = await createUser("task-customer");
  const service = taskFixture.services[0];
  const response = await post(
    taskFixture.branchId,
    customerId,
    requestBody([service.branchServiceId]),
  );

  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.entryType, "CUSTOMER_TASK");
  assert.equal(data.status, "PENDING_APPROVAL");
  assert.equal(data.services.length, 1);
  assert.equal(data.services[0].branchServiceId, service.branchServiceId);
  const persistedEntry = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: data.id },
    select: { queueLaneId: true, sessionLaneId: true },
  });
  assert.ok(service.laneId);
  const laneIndex = taskFixture.laneIds.indexOf(service.laneId);
  assert.equal(persistedEntry.queueLaneId, service.laneId);
  assert.equal(persistedEntry.sessionLaneId, taskFixture.sessionLaneIds[laneIndex]);
});

test("submission requires authentication and rejects client-controlled fields", async () => {
  const service = visitFixture.services[0];
  const unauthenticated = await post(
    visitFixture.branchId,
    undefined,
    requestBody([service.branchServiceId]),
  );
  assert.equal(unauthenticated.status, 401);

  const customerId = await createUser("extra-fields-customer");
  const extraField = await post(visitFixture.branchId, customerId, {
    ...requestBody([service.branchServiceId]),
    customerId,
  });
  assert.equal(extraField.status, 400);
  assert.equal((await extraField.json()).status, "VALIDATION_ERROR");
});

test("invalid branch, service IDs, duplicate selections, and cross-branch services are rejected", async () => {
  const customerId = await createUser("invalid-ids-customer");
  const invalidBranch = await post(
    "not-a-uuid",
    customerId,
    requestBody([visitFixture.services[0].branchServiceId]),
  );
  assert.equal(invalidBranch.status, 400);

  const invalidService = await post(
    visitFixture.branchId,
    customerId,
    requestBody(["not-a-uuid"]),
  );
  assert.equal(invalidService.status, 400);

  const duplicateService = await post(
    visitFixture.branchId,
    customerId,
    requestBody([
      visitFixture.services[0].branchServiceId,
      visitFixture.services[0].branchServiceId,
    ]),
  );
  assert.equal(duplicateService.status, 400);

  const crossBranch = await post(
    visitFixture.branchId,
    customerId,
    requestBody([crossBranchFixture.services[0].branchServiceId]),
  );
  assert.equal(crossBranch.status, 404);
  assert.equal((await crossBranch.json()).status, "BRANCH_SERVICE_NOT_FOUND");
});

test("inactive branches and businesses are not eligible", async () => {
  const customerId = await createUser("inactive-target-customer");
  for (const fixture of [inactiveBranchFixture, inactiveBusinessFixture]) {
    const response = await post(
      fixture.branchId,
      customerId,
      requestBody([fixture.services[0].branchServiceId]),
    );
    assert.equal(response.status, 404);
    assert.equal((await response.json()).status, "BRANCH_NOT_FOUND");
  }
});

test("incomplete configuration, missing sessions, and stopping sessions reject submissions", async () => {
  const customerId = await createUser("session-state-customer");
  const incomplete = await post(
    incompleteFixture.branchId,
    customerId,
    requestBody([incompleteFixture.services[0].branchServiceId]),
  );
  assert.equal(incomplete.status, 409);
  assert.equal((await incomplete.json()).status, "QUEUE_NOT_CONFIGURED");

  const noSession = await post(
    noSessionFixture.branchId,
    customerId,
    requestBody([noSessionFixture.services[0].branchServiceId]),
  );
  assert.equal(noSession.status, 409);
  assert.equal((await noSession.json()).status, "NO_ACTIVE_SESSION");

  const stopping = await post(
    stoppingFixture.branchId,
    customerId,
    requestBody([stoppingFixture.services[0].branchServiceId]),
  );
  assert.equal(stopping.status, 409);
  assert.equal((await stopping.json()).status, "QUEUE_STOPPING_INCOMING");
});

test("paused and inactive target lanes reject submissions", async () => {
  const customerId = await createUser("lane-state-customer");
  const paused = await post(
    pausedFixture.branchId,
    customerId,
    requestBody([pausedFixture.services[0].branchServiceId]),
  );
  assert.equal(paused.status, 409);
  assert.equal((await paused.json()).status, "QUEUE_LANE_PAUSED");

  const inactive = await post(
    inactiveLaneFixture.branchId,
    customerId,
    requestBody([inactiveLaneFixture.services[0].branchServiceId]),
  );
  assert.equal(inactive.status, 409);
  assert.equal((await inactive.json()).status, "QUEUE_LANE_UNAVAILABLE");
});

test("disabled or queue-disabled services reject submissions", async () => {
  const customerId = await createUser("disabled-service-customer");
  const inactive = await post(
    disabledFixture.branchId,
    customerId,
    requestBody([disabledFixture.services[0].branchServiceId]),
  );
  assert.equal(inactive.status, 409);
  assert.equal((await inactive.json()).status, "QUEUE_SERVICE_UNAVAILABLE");

  await prisma.branchService.update({
    where: { id: disabledFixture.services[1].branchServiceId },
    data: { queueEnabled: false },
  });
  const queueDisabled = await post(
    disabledFixture.branchId,
    customerId,
    requestBody([disabledFixture.services[1].branchServiceId]),
  );
  assert.equal(queueDisabled.status, 409);
  assert.equal((await queueDisabled.json()).status, "QUEUE_SERVICE_UNAVAILABLE");
});

test("full lanes accept pending submissions without capacity or token allocation", async () => {
  const customerId = await createUser("full-lane-customer");
  const response = await post(
    fullFixture.branchId,
    customerId,
    requestBody([fullFixture.services[0].branchServiceId]),
  );
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.status, "PENDING_APPROVAL");

  const sessionLane = await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: fullFixture.sessionLaneIds[0] },
    select: {
      capacity: true,
      reservedCount: true,
      lastTokenNumber: true,
      lastWaitingSequence: true,
    },
  });
  assert.equal(sessionLane.capacity, 0);
  assert.equal(sessionLane.reservedCount, 0);
  assert.equal(sessionLane.lastTokenNumber, 0);
  assert.equal(sessionLane.lastWaitingSequence, 0);
  assert.equal(
    await prisma.queueToken.count({ where: { queueEntryId: data.id } }),
    0,
  );

  const queueResponse = await fetch(
    `${baseUrl}/api/v1/branches/${fullFixture.branchId}/queue`,
  );
  const { data: queue } = await queueResponse.json();
  assert.equal(queue.lanes[0].availableCapacity, 0);
  assert.equal(queue.lanes[0].acceptsNewRequests, true);
});

test("TASK requires one service and allows different task lanes for the same customer", async () => {
  const customerId = await createUser("multiple-task-customer");
  const tooManyServices = await post(
    taskFixture.branchId,
    customerId,
    requestBody(taskFixture.services.map((service) => service.branchServiceId)),
  );
  assert.equal(tooManyServices.status, 400);
  assert.equal(
    (await tooManyServices.json()).status,
    "TASK_REQUIRES_ONE_SERVICE",
  );

  const first = await post(
    taskFixture.branchId,
    customerId,
    requestBody([taskFixture.services[0].branchServiceId]),
  );
  const second = await post(
    taskFixture.branchId,
    customerId,
    requestBody([taskFixture.services[1].branchServiceId]),
  );
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
});

test("duplicate VISIT and TASK entries return stable conflicts", async () => {
  const visitCustomerId = await createUser("duplicate-visit-customer");
  const visitBody = requestBody([visitFixture.services[0].branchServiceId]);
  assert.equal(
    (await post(visitFixture.branchId, visitCustomerId, visitBody)).status,
    201,
  );
  const duplicateVisit = await post(
    visitFixture.branchId,
    visitCustomerId,
    requestBody([visitFixture.services[1].branchServiceId]),
  );
  assert.equal(duplicateVisit.status, 409);
  assert.equal((await duplicateVisit.json()).status, "DUPLICATE_ACTIVE_ENTRY");

  const taskCustomerId = await createUser("duplicate-task-customer");
  const taskBody = requestBody([taskFixture.services[0].branchServiceId]);
  assert.equal(
    (await post(taskFixture.branchId, taskCustomerId, taskBody)).status,
    201,
  );
  const duplicateTask = await post(
    taskFixture.branchId,
    taskCustomerId,
    requestBody([taskFixture.services[0].branchServiceId]),
  );
  assert.equal(duplicateTask.status, 409);
  assert.equal((await duplicateTask.json()).status, "DUPLICATE_ACTIVE_ENTRY");
});

test("idempotent retries replay the entry and changed payloads conflict", async () => {
  const customerId = await createUser("idempotency-customer");
  const idempotencyKey = randomUUID();
  const body = requestBody(
    [visitFixture.services[0].branchServiceId],
    idempotencyKey,
  );
  const created = await post(visitFixture.branchId, customerId, body);
  const replayed = await post(visitFixture.branchId, customerId, body);
  assert.equal(created.status, 201);
  assert.equal(replayed.status, 200);
  const createdData = (await created.json()).data;
  const replayedData = (await replayed.json()).data;
  assert.equal(createdData.id, replayedData.id);

  const changedPayload = await post(
    visitFixture.branchId,
    customerId,
    requestBody([visitFixture.services[1].branchServiceId], idempotencyKey),
  );
  assert.equal(changedPayload.status, 409);
  assert.equal(
    (await changedPayload.json()).status,
    "IDEMPOTENCY_KEY_CONFLICT",
  );
});

test("concurrent duplicate submissions are serialized by database constraints", async () => {
  const customerId = await createUser("concurrent-customer");
  const results = await Promise.all([
    post(
      visitFixture.branchId,
      customerId,
      requestBody([visitFixture.services[0].branchServiceId]),
    ),
    post(
      visitFixture.branchId,
      customerId,
      requestBody([visitFixture.services[0].branchServiceId]),
    ),
  ]);
  assert.deepEqual(
    results.map((response) => response.status).sort(),
    [201, 409],
  );

  const retryCustomerId = await createUser("concurrent-idempotency-customer");
  const idempotencyKey = randomUUID();
  const idempotentResults = await Promise.all([
    post(
      visitFixture.branchId,
      retryCustomerId,
      requestBody([visitFixture.services[0].branchServiceId], idempotencyKey),
    ),
    post(
      visitFixture.branchId,
      retryCustomerId,
      requestBody([visitFixture.services[0].branchServiceId], idempotencyKey),
    ),
  ]);
  assert.deepEqual(
    idempotentResults.map((response) => response.status).sort(),
    [200, 201],
  );
  const idempotentBodies = await Promise.all(
    idempotentResults.map((response) => response.json()),
  );
  assert.equal(idempotentBodies[0].data.id, idempotentBodies[1].data.id);
});

test("a snapshot constraint failure rolls back the entry", async () => {
  const customerId = await createUser("rollback-customer");
  await assert.rejects(
    submitCustomerQueueEntry(
      customerId,
      rollbackFixture.branchId,
      requestBody([rollbackFixture.services[0].branchServiceId]),
    ),
  );
  assert.equal(
    await prisma.queueEntry.count({
      where: { branchId: rollbackFixture.branchId, customerId },
    }),
    0,
  );
});

test("queue submission accepts branchServiceId from GET /services and /queue while rejecting service.id and cross-branch IDs", async () => {
  const customerId = await createUser("contract-discovery-customer");
  const expected = visitFixture.services[0];

  const [servicesRes, queueRes, crossQueueRes] = await Promise.all([
    fetch(`${baseUrl}/api/v1/branches/${visitFixture.branchId}/services`),
    fetch(`${baseUrl}/api/v1/branches/${visitFixture.branchId}/queue`),
    fetch(`${baseUrl}/api/v1/branches/${crossBranchFixture.branchId}/queue`),
  ]);
  assert.equal(servicesRes.status, 200);
  assert.equal(queueRes.status, 200);
  assert.equal(crossQueueRes.status, 200);

  const servicesData = (await servicesRes.json()).data;
  const queueData = (await queueRes.json()).data;
  const crossQueueData = (await crossQueueRes.json()).data;

  const discoveredFromServices = servicesData.items.find(
    (item: { branchServiceId: string }) =>
      item.branchServiceId === expected.branchServiceId,
  );
  const discoveredFromQueue = queueData.services.find(
    (item: { branchServiceId: string }) =>
      item.branchServiceId === expected.branchServiceId,
  );

  assert.ok(discoveredFromServices);
  assert.ok(discoveredFromQueue);
  assert.equal(discoveredFromServices.id, expected.id);
  assert.equal(discoveredFromQueue.id, expected.id);
  assert.notEqual(discoveredFromServices.id, discoveredFromServices.branchServiceId);
  assert.notEqual(discoveredFromQueue.id, discoveredFromQueue.branchServiceId);

  // Submitting canonical service.id must be rejected.
  const wrongIdRes = await post(
    visitFixture.branchId,
    customerId,
    requestBody([discoveredFromQueue.id]),
  );
  assert.equal(wrongIdRes.status, 404);
  assert.equal((await wrongIdRes.json()).status, "BRANCH_SERVICE_NOT_FOUND");

  // Submitting another branch's branchServiceId must be rejected.
  const crossBranchServiceId = crossQueueData.services[0].branchServiceId;
  const crossRes = await post(
    visitFixture.branchId,
    customerId,
    requestBody([crossBranchServiceId]),
  );
  assert.equal(crossRes.status, 404);
  assert.equal((await crossRes.json()).status, "BRANCH_SERVICE_NOT_FOUND");

  // Submitting branchServiceId exposed by /services and /queue succeeds.
  const okRes = await post(
    visitFixture.branchId,
    customerId,
    requestBody([discoveredFromServices.branchServiceId]),
  );
  assert.equal(okRes.status, 201);
  const okBody = await okRes.json();
  assert.equal(
    okBody.data.services[0].branchServiceId,
    discoveredFromQueue.branchServiceId,
  );
});
