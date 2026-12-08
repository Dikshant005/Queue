import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

const testDatabaseUrl = process.env.QUEUE_INFO_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "QUEUE_INFO_TEST_DATABASE_URL must point to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "QUEUE_INFO_TEST_DATABASE_URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

type ScenarioOptions = {
  branchActive?: boolean;
  businessStatus?: string;
  operatingModel?: "VISIT" | "TASK";
  sessionStatus?: "open" | "stopping_incoming" | "closed";
  configured?: boolean;
  laneActive?: boolean;
  lanePaused?: boolean;
  capacity?: number | null;
  queueEnabled?: boolean;
  serviceActive?: boolean;
};

type Fixture = {
  businessId: string;
  branchId: string;
  serviceId: string;
  branchServiceId: string;
  laneId: string;
  sessionId: string | null;
  sessionLaneId: string | null;
};

const prefix = `queue-info-test-${randomUUID()}`;
const fixtures: Fixture[] = [];
const fixtureUsers: string[] = [];
const fixturePrivateValues: string[] = [];
const fixturePrivateIds: string[] = [];
let privateStaffId: string | undefined;
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;
let scenarios: Record<string, Fixture>;

const createFixture = async (
  label: string,
  options: ScenarioOptions = {},
): Promise<Fixture> => {
  const {
    branchActive = true,
    businessStatus = "active",
    operatingModel = "VISIT",
    sessionStatus,
    configured = true,
    laneActive = true,
    lanePaused = false,
    capacity = 8,
    queueEnabled = true,
    serviceActive = true,
  } = options;
  const branchId = randomUUID();
  const businessId = randomUUID();
  const serviceId = randomUUID();
  const branchServiceId = randomUUID();
  const laneId = randomUUID();
  const sessionId = sessionStatus ? randomUUID() : null;
  const sessionLaneId =
    sessionStatus && sessionStatus !== "closed" ? randomUUID() : null;
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  await prisma.$transaction(async (tx) => {
    await tx.business.create({
      data: {
        id: businessId,
        name: `${prefix}-${label}-business`,
        status: businessStatus,
        verificationStatus: businessStatus === "active" ? "APPROVED" : null,
      },
    });
    await tx.branch.create({
      data: {
        id: branchId,
        businessId,
        name: `${prefix}-${label}-branch`,
        address: "Queue information test",
        latitude: 0,
        longitude: 0,
        isActive: branchActive,
      },
    });
    await tx.service.create({
      data: {
        id: serviceId,
        businessId,
        name: `${prefix}-${label}-service`,
      },
    });
    await tx.branchService.create({
      data: {
        id: branchServiceId,
        branchId,
        serviceId,
        price: 10,
        durationMinutes: 15,
        queueEnabled,
        isActive: serviceActive,
      },
    });
    if (configured) {
      await tx.queueBranchConfiguration.create({
        data: {
          id: randomUUID(),
          branchId,
          operatingModel,
          timezone: "UTC",
          closingTime: new Date("1970-01-01T22:00:00.000Z"),
        },
      });
    } else {
      await tx.queueBranchConfiguration.create({
        data: {
          id: randomUUID(),
          branchId,
          operatingModel,
          timezone: null,
          closingTime: null,
        },
      });
    }

    await tx.queueLane.create({
      data: {
        id: laneId,
        branchId,
        kind: operatingModel,
        branchServiceId: operatingModel === "TASK" ? branchServiceId : null,
        name: configured ? `${prefix}-${label}-lane` : null,
        capacity: configured ? capacity : null,
        tokenPrefix: configured ? `Q${label.slice(0, 2).toUpperCase()}` : null,
        isActive: laneActive,
      },
    });

    if (sessionId && sessionStatus) {
      await tx.queueSession.create({
        data: {
          id: sessionId,
          branchId,
          sessionDate,
          startsAt: new Date(now.getTime() - 60_000),
          endsAt: new Date(now.getTime() + 60 * 60_000),
          openedAt: now,
          closedAt: sessionStatus === "closed" ? now : null,
          status: sessionStatus,
        },
      });
      if (sessionLaneId) {
        await tx.queueSessionLane.create({
          data: {
            id: sessionLaneId,
            sessionId,
            laneId,
            branchId,
            capacity: capacity ?? 1,
            tokenPrefix: `Q${label.slice(0, 2).toUpperCase()}`,
          },
        });
      }
    }
  });

  const fixture = {
    businessId,
    branchId,
    serviceId,
    branchServiceId,
    laneId,
    sessionId,
    sessionLaneId,
  };
  fixtures.push(fixture);

  if (sessionLaneId && lanePaused) {
    await prisma.queueSessionLane.update({
      where: { id: sessionLaneId },
      data: { isPaused: true },
    });
  }

  return fixture;
};

const createEntrySet = async (
  fixture: Fixture,
  entries: Array<{
    status: "PENDING_APPROVAL" | "WAITING" | "CALLED" | "IN_SERVICE";
    tokenDisplay?: string;
    waitingSequence?: number;
    assignedStaffId?: string;
  }>,
) => {
  assert.ok(fixture.sessionId);
  assert.ok(fixture.sessionLaneId);

  for (const [index, entryInput] of entries.entries()) {
    const userId = randomUUID();
    const fullName = `${prefix}-private-customer-${userId}`;
    const phone = `${prefix}-private-phone-${userId}`;
    fixtureUsers.push(userId);
    fixturePrivateValues.push(fullName, phone);
    await prisma.user.create({
      data: {
        id: userId,
        fullName,
        phone,
      },
    });

    const entryId = randomUUID();
    fixturePrivateIds.push(entryId);
    await prisma.queueEntry.create({
      data: {
        id: entryId,
        branchId: fixture.branchId,
        queueLaneId: fixture.laneId,
        sessionLaneId: fixture.sessionLaneId,
        customerId: userId,
        entryType: "CUSTOMER_VISIT",
        status: entryInput.status,
        capacityReserved: entryInput.status !== "PENDING_APPROVAL",
        waitingSequence: entryInput.waitingSequence,
        assignedStaffId: entryInput.assignedStaffId,
      },
    });

    if (entryInput.tokenDisplay) {
      const tokenId = randomUUID();
      fixturePrivateIds.push(tokenId);
      await prisma.queueToken.create({
        data: {
          id: tokenId,
          queueSessionId: fixture.sessionId!,
          sessionLaneId: fixture.sessionLaneId,
          queueEntryId: entryId,
          userId,
          assignedStaffId: entryInput.assignedStaffId,
          origin: "QUEUE_ENTRY",
          tokenNumber: index + 1,
          tokenDisplay: entryInput.tokenDisplay,
        },
      });
    }
  }

  const reservedCount = entries.filter(
    ({ status }) => status !== "PENDING_APPROVAL",
  ).length;
  await prisma.queueSessionLane.update({
    where: { id: fixture.sessionLaneId },
    data: { reservedCount },
  });
};

const get = (path: string) => fetch(`${baseUrl}${path}`);

before(async () => {
  scenarios = {
    eligible: await createFixture("eligible", { sessionStatus: "open" }),
    task: await createFixture("task", {
      operatingModel: "TASK",
      sessionStatus: "open",
    }),
    noSession: await createFixture("no-session"),
    closedSession: await createFixture("closed", {
      sessionStatus: "closed",
    }),
    stopping: await createFixture("stopping", {
      sessionStatus: "stopping_incoming",
    }),
    paused: await createFixture("paused", {
      sessionStatus: "open",
      lanePaused: true,
    }),
    inactiveLane: await createFixture("lane-inactive", {
      laneActive: false,
    }),
    full: await createFixture("full", {
      sessionStatus: "open",
      capacity: 2,
    }),
    counts: await createFixture("counts", {
      sessionStatus: "open",
      capacity: 8,
    }),
    disabledQueueService: await createFixture("queue-disabled", {
      sessionStatus: "open",
      queueEnabled: false,
    }),
    inactiveService: await createFixture("service-inactive", {
      sessionStatus: "open",
      serviceActive: false,
    }),
    incomplete: await createFixture("incomplete", {
      configured: false,
    }),
    inactiveBranch: await createFixture("branch-inactive", {
      branchActive: false,
    }),
    inactiveBusiness: await createFixture("business-inactive", {
      businessStatus: "inactive",
    }),
  };

  const staffUserId = randomUUID();
  const staffName = `${prefix}-private-staff-name`;
  const staffPhone = `${prefix}-private-staff-phone`;
  fixtureUsers.push(staffUserId);
  fixturePrivateValues.push(staffName, staffPhone);
  await prisma.user.create({
    data: {
      id: staffUserId,
      fullName: staffName,
      phone: staffPhone,
    },
  });
  const staffMember = await prisma.businessMember.create({
    data: {
      userId: staffUserId,
      businessId: scenarios.counts.businessId,
      role: "STAFF",
    },
    select: { id: true },
  });
  const staff = await prisma.branchStaff.create({
    data: {
      branchId: scenarios.counts.branchId,
      memberId: staffMember.id,
      status: "active",
    },
    select: { id: true },
  });
  privateStaffId = staff.id;

  await createEntrySet(scenarios.stopping, [
    { status: "WAITING", tokenDisplay: "S-1", waitingSequence: 1 },
  ]);
  await createEntrySet(scenarios.full, [
    { status: "WAITING", tokenDisplay: "F-1", waitingSequence: 1 },
    { status: "WAITING", tokenDisplay: "F-2", waitingSequence: 2 },
  ]);
  await createEntrySet(scenarios.counts, [
    { status: "WAITING", tokenDisplay: "Q-1", waitingSequence: 1 },
    { status: "CALLED", tokenDisplay: "Q-2", waitingSequence: 2 },
    {
      status: "IN_SERVICE",
      tokenDisplay: "Q-3",
      assignedStaffId: privateStaffId,
    },
    { status: "IN_SERVICE", tokenDisplay: "Q-4" },
    { status: "PENDING_APPROVAL" },
  ]);
  await prisma.branchService.update({
    where: { id: scenarios.counts.branchServiceId },
    data: { isActive: false },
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

  const branchIds = fixtures.map(({ branchId }) => branchId);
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
    await prisma.queueSession.deleteMany({
      where: { id: { in: sessionIds } },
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
  if (fixtures.length > 0) {
    await prisma.service.deleteMany({
      where: { id: { in: fixtures.map(({ serviceId }) => serviceId) } },
    });
    await prisma.business.deleteMany({
      where: { id: { in: fixtures.map(({ businessId }) => businessId) } },
    });
  }
  if (fixtureUsers.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: fixtureUsers } } });
  }
  await prisma.$disconnect();
});

test("public queue is readable without authentication", async () => {
  const response = await get(`/api/v1/branches/${scenarios.eligible.branchId}/queue`);
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.availability, "OPEN");
  assert.equal(data.session.acceptsIncoming, true);
});

test("invalid branch IDs use the standard validation response", async () => {
  const response = await get("/api/v1/branches/not-a-uuid/queue");
  assert.equal(response.status, 400);
  assert.equal((await response.json()).status, "VALIDATION_ERROR");
});

test("unknown branches return the standard not-found response", async () => {
  const response = await get(`/api/v1/branches/${randomUUID()}/queue`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { status: "BRANCH_NOT_FOUND" });
});

test("inactive branches are not publicly discoverable through queue information", async () => {
  const response = await get(
    `/api/v1/branches/${scenarios.inactiveBranch.branchId}/queue`,
  );
  assert.equal(response.status, 404);
});

test("inactive businesses are not publicly discoverable through queue information", async () => {
  const response = await get(
    `/api/v1/branches/${scenarios.inactiveBusiness.branchId}/queue`,
  );
  assert.equal(response.status, 404);
});

test("a branch with no active session returns null session counts", async () => {
  const response = await get(`/api/v1/branches/${scenarios.noSession.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.availability, "NO_ACTIVE_SESSION");
  assert.equal(data.session, null);
  assert.equal(data.lanes[0].waitingCount, null);
  assert.equal(data.lanes[0].calledCount, null);
  assert.equal(data.lanes[0].availableCapacity, null);
  assert.deepEqual(data.lanes[0].currentlyServing, []);
});

test("a closed session is not returned as the current session", async () => {
  const response = await get(
    `/api/v1/branches/${scenarios.closedSession.branchId}/queue`,
  );
  const { data } = await response.json();
  assert.equal(data.session, null);
  assert.equal(data.availability, "NO_ACTIVE_SESSION");
});

test("an open session with empty lanes reports real zero counts", async () => {
  const response = await get(`/api/v1/branches/${scenarios.eligible.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.lanes[0].waitingCount, 0);
  assert.equal(data.lanes[0].calledCount, 0);
  assert.equal(data.lanes[0].availableCapacity, 8);
  assert.deepEqual(data.lanes[0].currentlyServing, []);
});

test("TASK lanes expose their associated service and eligibility", async () => {
  const response = await get(`/api/v1/branches/${scenarios.task.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.branch.operatingModel, "TASK");
  assert.equal(data.lanes[0].type, "TASK");
  assert.equal(data.lanes[0].service.id, scenarios.task.serviceId);
  assert.equal(data.services[0].acceptsNewRequests, true);
});

test("stopping incoming keeps existing queue information but rejects new requests", async () => {
  const response = await get(`/api/v1/branches/${scenarios.stopping.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.availability, "STOPPING_INCOMING");
  assert.equal(data.session.acceptsIncoming, false);
  assert.equal(data.lanes[0].waitingCount, 1);
  assert.equal(data.lanes[0].currentlyServing.length, 0);
});

test("paused lanes remain visible but do not accept requests", async () => {
  const response = await get(`/api/v1/branches/${scenarios.paused.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.lanes[0].paused, true);
  assert.equal(data.lanes[0].acceptsNewRequests, false);
  assert.equal(data.session.acceptsIncoming, false);
});

test("inactive lanes and their services do not accept new requests", async () => {
  const response = await get(
    `/api/v1/branches/${scenarios.inactiveLane.branchId}/queue`,
  );
  const { data } = await response.json();
  assert.equal(data.lanes[0].active, false);
  assert.equal(data.lanes[0].acceptsNewRequests, false);
  assert.equal(data.services[0].acceptsNewRequests, false);
});

test("full lanes expose zero available capacity and still accept pending requests", async () => {
  const response = await get(`/api/v1/branches/${scenarios.full.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.lanes[0].capacity, 2);
  assert.equal(data.lanes[0].availableCapacity, 0);
  assert.equal(data.lanes[0].acceptsNewRequests, true);
  assert.equal(data.lanes[0].waitingCount, 2);
});

test("waiting, called, and multiple in-service entries are counted from queue entries", async () => {
  const response = await get(`/api/v1/branches/${scenarios.counts.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.lanes[0].waitingCount, 1);
  assert.equal(data.lanes[0].calledCount, 1);
  assert.deepEqual(data.lanes[0].currentlyServing, ["Q-3", "Q-4"]);
});

test("pending approval entries are excluded from public waiting counts", async () => {
  const response = await get(`/api/v1/branches/${scenarios.counts.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.lanes[0].waitingCount, 1);
  assert.equal(data.services[0].acceptsNewRequests, false);
});

test("inactive and queue-disabled services are not presented as accepting requests", async () => {
  for (const fixture of [
    scenarios.disabledQueueService,
    scenarios.inactiveService,
  ]) {
    const response = await get(`/api/v1/branches/${fixture.branchId}/queue`);
    const { data } = await response.json();
    assert.equal(data.services[0].acceptsNewRequests, false);
    assert.equal(data.lanes[0].acceptsNewRequests, false);
  }
});

test("incomplete operational configuration reports NOT_CONFIGURED", async () => {
  const response = await get(`/api/v1/branches/${scenarios.incomplete.branchId}/queue`);
  const { data } = await response.json();
  assert.equal(data.configurationStatus, "NOT_CONFIGURED");
  assert.equal(data.availability, "NOT_CONFIGURED");
  assert.equal(data.session, null);
  assert.equal(data.services[0].acceptsNewRequests, false);
});

test("public response excludes customer, staff, entry, and token identifiers and personal data", async () => {
  const response = await get(`/api/v1/branches/${scenarios.counts.branchId}/queue`);
  const body = JSON.stringify(await response.json());
  for (const privateValue of [
    ...fixtureUsers,
    ...fixturePrivateIds,
    privateStaffId!,
    ...fixturePrivateValues,
  ]) {
    assert.equal(body.includes(privateValue), false);
  }
  assert.match(body, /"currentlyServing":\["Q-3","Q-4"\]/);
  assert.doesNotMatch(body, /customerId|staffId|queueEntryId|tokenId/);
});

test("branch queue services expose distinct canonical service id and branchServiceId", async () => {
  for (const fixture of [scenarios.eligible, scenarios.task]) {
    const response = await get(`/api/v1/branches/${fixture.branchId}/queue`);
    assert.equal(response.status, 200);
    const { data } = await response.json();
    assert.equal(data.services.length, 1);
    assert.equal(data.services[0].id, fixture.serviceId);
    assert.equal(data.services[0].branchServiceId, fixture.branchServiceId);
    assert.notEqual(data.services[0].branchServiceId, data.services[0].id);
  }
});
