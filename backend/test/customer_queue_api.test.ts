import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.CUSTOMER_QUEUE_TEST_DATABASE_URL ??
  process.env.QUEUE_CANCELLATION_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL ??
  process.env.QUEUE_SUBMISSION_TEST_DATABASE_URL ??
  process.env.QUEUE_INFO_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set CUSTOMER_QUEUE_TEST_DATABASE_URL or another dedicated test database URL",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The customer queue test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

type StaffActor = {
  userId: string;
  branchStaffId: string;
};

type BranchFixture = {
  businessId: string;
  branchId: string;
  operatingModel: "VISIT" | "TASK";
  branchServiceIds: string[];
  laneId: string;
  sessionId: string;
  sessionLaneId: string;
  owner: StaffActor;
};

const prefix = `cust-queue-${randomUUID()}`;
const fixtures: BranchFixture[] = [];
const businessIds: string[] = [];
const branchIds: string[] = [];
const serviceIds: string[] = [];
const userIds: string[] = [];
const appointmentIds: string[] = [];
const entryIds: string[] = [];
const tokenIds: string[] = [];
const accessTokens = new Map<string, string>();
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const createUser = async (label: string) => {
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix} ${label}`,
      phone: `+189${Math.floor(10000000 + Math.random() * 89999999)}-${randomUUID().slice(0, 6)}`,
    },
    select: { id: true },
  });
  userIds.push(user.id);
  return user.id;
};

const accessTokenFor = async (userId: string) => {
  let token = accessTokens.get(userId);
  if (!token) {
    token = await generateAccessToken(userId);
    accessTokens.set(userId, token);
  }
  return token;
};

const requestJson = async <T>(
  path: string,
  options: {
    userId?: string;
    method?: "GET" | "POST";
    body?: unknown;
  } = {},
): Promise<{ status: number; body: T }> => {
  const headers: Record<string, string> = {};
  if (options.userId) {
    headers.authorization = `Bearer ${await accessTokenFor(options.userId)}`;
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });

  return {
    status: response.status,
    body: (await response.json()) as T,
  };
};

const createBranchFixture = async (
  label: string,
  operatingModel: "VISIT" | "TASK",
): Promise<BranchFixture> => {
  const ownerUserId = await createUser(`${label}-owner`);
  const business = await prisma.business.create({
    data: {
      name: `${prefix} ${label} Business`,
      description: `${label} description`,
      logo: `https://example.com/${label}.png`,
      status: "active",
      verificationStatus: "APPROVED",
      ownerships: { create: { userId: ownerUserId } },
    },
    select: { id: true },
  });
  businessIds.push(business.id);

  const member = await prisma.businessMember.create({
    data: {
      businessId: business.id,
      userId: ownerUserId,
      role: "owner",
    },
    select: { id: true },
  });

  const branch = await prisma.branch.create({
    data: {
      businessId: business.id,
      name: `${prefix} ${label} Branch`,
      address: `${label} Street 42`,
      city: "Austin",
      latitude: 30.2672,
      longitude: -97.7431,
      isActive: true,
    },
    select: { id: true },
  });
  branchIds.push(branch.id);

  const staff = await prisma.branchStaff.create({
    data: {
      branchId: branch.id,
      memberId: member.id,
      status: "active",
    },
    select: { id: true },
  });

  const serviceCount = operatingModel === "VISIT" ? 2 : 1;
  const branchServiceIds: string[] = [];
  for (let index = 0; index < serviceCount; index++) {
    const service = await prisma.service.create({
      data: {
        businessId: business.id,
        name: `${label} Service ${index + 1}`,
      },
      select: { id: true },
    });
    serviceIds.push(service.id);

    const branchService = await prisma.branchService.create({
      data: {
        branchId: branch.id,
        serviceId: service.id,
        price: 25 + index * 15,
        durationMinutes: 20 + index * 10,
        isActive: true,
        queueEnabled: true,
        appointmentEnabled: true,
      },
      select: { id: true },
    });
    branchServiceIds.push(branchService.id);

    await prisma.staffService.create({
      data: {
        branchServiceId: branchService.id,
        branchStaffId: staff.id,
      },
    });
  }

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: branch.id,
      operatingModel,
      timezone: "America/Chicago",
      closingTime: new Date("1970-01-01T22:00:00.000Z"),
      appointmentEarlyCheckInMinutes: 60,
      appointmentLateGraceMinutes: 30,
    },
  });

  const lane = await prisma.queueLane.create({
    data: {
      branchId: branch.id,
      kind: operatingModel,
      branchServiceId: operatingModel === "TASK" ? branchServiceIds[0] : null,
      name: `${label} Lane`,
      capacity: 15,
      tokenPrefix: operatingModel === "VISIT" ? "V" : "T",
      isActive: true,
    },
    select: { id: true },
  });

  const now = new Date();
  const closedSession = await prisma.queueSession.create({
    data: {
      branchId: branch.id,
      sessionDate: new Date(Date.UTC(2026, 0, fixtures.length + 1)),
      startsAt: new Date(now.getTime() - 60 * 60_000),
      endsAt: new Date(now.getTime() + 6 * 60 * 60_000),
      status: "closed",
      closedAt: now,
    },
    select: { id: true },
  });

  const sessionLane = await prisma.queueSessionLane.create({
    data: {
      sessionId: closedSession.id,
      laneId: lane.id,
      branchId: branch.id,
      capacity: 15,
      tokenPrefix: operatingModel === "VISIT" ? "V" : "T",
    },
    select: { id: true },
  });

  await prisma.queueSession.update({
    where: { id: closedSession.id },
    data: {
      status: "open",
      openedAt: now,
      closedAt: null,
      laneSnapshotsLockedAt: now,
    },
  });

  const fixture: BranchFixture = {
    businessId: business.id,
    branchId: branch.id,
    operatingModel,
    branchServiceIds,
    laneId: lane.id,
    sessionId: closedSession.id,
    sessionLaneId: sessionLane.id,
    owner: { userId: ownerUserId, branchStaffId: staff.id },
  };
  fixtures.push(fixture);
  return fixture;
};

const submitEntry = async (
  fixture: BranchFixture,
  customerId: string,
  branchServiceIds: string[] = fixture.branchServiceIds,
) => {
  const response = await requestJson<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/queue/entries`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds,
        idempotencyKey: `${prefix}-${randomUUID()}`,
      },
    },
  );
  assert.equal(response.status, 201);
  entryIds.push(response.body.data.id);
  return response.body.data.id;
};

const approveEntry = async (fixture: BranchFixture, entryId: string) => {
  const res = await requestJson(
    `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/approve`,
    { method: "POST", userId: fixture.owner.userId },
  );
  assert.equal(res.status, 200);
};

const issueToken = async (fixture: BranchFixture, entryId: string) => {
  const res = await requestJson<{ data: { token: { id: string } } }>(
    `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/issue-token`,
    { method: "POST", userId: fixture.owner.userId },
  );
  assert.equal(res.status, 200);
  tokenIds.push(res.body.data.token.id);
};

const assertNoPrivateOrEstimateFields = (entry: Record<string, unknown>) => {
  const forbiddenKeys = [
    "approvedByStaffId",
    "declinedByStaffId",
    "assignedStaffId",
    "presenceConfirmedByStaffId",
    "cancelledByUserId",
    "declineNote",
    "requestFingerprint",
    "idempotencyKey",
    "events",
    "estimatedWait",
    "estimatedWaitMinutes",
    "waitTimeEstimate",
  ];
  for (const key of forbiddenKeys) {
    assert.equal(key in entry, false, `Unexpected field exposed: ${key}`);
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
    await prisma.queueEntry.deleteMany({
      where: { id: { in: entryIds } },
    });
  }
  if (branchIds.length) {
    await prisma.queueEntryEvent.deleteMany({
      where: { queueEntry: { is: { branchId: { in: branchIds } } } },
    });
    await prisma.queueTokenEvent.deleteMany({
      where: { queueToken: { is: { queueEntry: { is: { branchId: { in: branchIds } } } } } },
    });
    await prisma.queueToken.deleteMany({
      where: { queueEntry: { is: { branchId: { in: branchIds } } } },
    });
    await prisma.queueEntry.deleteMany({
      where: { branchId: { in: branchIds } },
    });
  }
  if (appointmentIds.length) {
    await prisma.appointment.deleteMany({
      where: { id: { in: appointmentIds } },
    });
  }
  if (fixtures.length) {
    const sessionIds = fixtures.map((fixture) => fixture.sessionId);
    const sessionLaneIds = fixtures.map((fixture) => fixture.sessionLaneId);
    await prisma.queueSession.updateMany({
      where: { id: { in: sessionIds } },
      data: { status: "closed", closedAt: new Date() },
    });
    await prisma.queueSessionEvent.deleteMany({
      where: { queueSessionId: { in: sessionIds } },
    });
    await prisma.queueLaneEvent.deleteMany({
      where: { sessionLaneId: { in: sessionLaneIds } },
    });
    await prisma.queueLaneCapacityHistory.deleteMany({
      where: { sessionLaneId: { in: sessionLaneIds } },
    });
  }
  if (branchIds.length) {
    await prisma.queueConfigurationEvent.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branch.deleteMany({
      where: { id: { in: branchIds } },
    });
  }
  if (serviceIds.length) {
    await prisma.service.deleteMany({
      where: { id: { in: serviceIds } },
    });
  }
  if (businessIds.length) {
    await prisma.business.deleteMany({
      where: { id: { in: businessIds } },
    });
  }
  if (userIds.length) {
    await prisma.user.deleteMany({
      where: { id: { in: userIds } },
    });
  }

  await prisma.$disconnect();
});

test("customer queue endpoints require authentication", async () => {
  const sampleId = randomUUID();
  for (const path of [
    "/api/v1/queues/me/active",
    `/api/v1/queue/entries/${sampleId}`,
    "/api/v1/queues/me/history",
  ]) {
    const res = await requestJson<{ status: string }>(path);
    assert.equal(res.status, 401, path);
    assert.deepEqual(res.body, { status: "UNAUTHORIZED" });
  }
});

test("active and history endpoints return consistent empty responses when no entries exist", async () => {
  const emptyCustomerId = await createUser("empty-customer");

  const activeRes = await requestJson<{ data: { items: unknown[] } }>(
    "/api/v1/queues/me/active",
    { userId: emptyCustomerId },
  );
  assert.equal(activeRes.status, 200);
  assert.deepEqual(activeRes.body, { data: { items: [] } });

  const historyRes = await requestJson<{
    data: {
      items: unknown[];
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        hasNext: boolean;
      };
    };
  }>("/api/v1/queues/me/history", { userId: emptyCustomerId });
  assert.equal(historyRes.status, 200);
  assert.deepEqual(historyRes.body, {
    data: {
      items: [],
      pagination: {
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNext: false,
      },
    },
  });

  const homeRes = await requestJson<{ data: { activeQueue: unknown } }>(
    "/api/v1/home",
    { userId: emptyCustomerId },
  );
  assert.equal(homeRes.status, 200);
  assert.equal(homeRes.body.data.activeQueue, null);
});

test("active queues return all active lifecycle states across branches and entry types without fabricated tokens or wait estimates", async () => {
  const visitBranch = await createBranchFixture("active-visit", "VISIT");
  const taskBranch = await createBranchFixture("active-task", "TASK");
  const customerId = await createUser("multi-active-customer");
  const otherCustomerId = await createUser("other-active-customer");

  // 1. PENDING_APPROVAL (VISIT, 2 services, no token)
  const pendingVisitId = await submitEntry(visitBranch, customerId);

  // 2. WAITING without token yet (TASK branch)
  const waitingNoTokenTaskId = await submitEntry(taskBranch, customerId);
  await approveEntry(taskBranch, waitingNoTokenTaskId);

  // 3. Another customer's active entry (must never appear)
  const otherCustomerEntryId = await submitEntry(visitBranch, otherCustomerId);
  await approveEntry(visitBranch, otherCustomerEntryId);
  await issueToken(visitBranch, otherCustomerEntryId);

  // 4. CALLED VISIT entry via a second VISIT branch so each active state is tested cleanly
  const calledBranch = await createBranchFixture("active-called", "VISIT");
  const calledEntryId = await submitEntry(calledBranch, customerId);
  await approveEntry(calledBranch, calledEntryId);
  await issueToken(calledBranch, calledEntryId);
  const callRes = await requestJson(
    `/api/v1/staff/branches/${calledBranch.branchId}/queue/lanes/${calledBranch.laneId}/call-next`,
    { method: "POST", userId: calledBranch.owner.userId },
  );
  assert.equal(callRes.status, 200);

  // 5. READY_FOR_SERVICE entry
  const readyBranch = await createBranchFixture("active-ready", "TASK");
  const readyEntryId = await submitEntry(readyBranch, customerId);
  await approveEntry(readyBranch, readyEntryId);
  await issueToken(readyBranch, readyEntryId);
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${readyBranch.branchId}/queue/lanes/${readyBranch.laneId}/call-next`,
        { method: "POST", userId: readyBranch.owner.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${readyBranch.branchId}/queue/entries/${readyEntryId}/confirm-presence`,
        { method: "POST", userId: readyBranch.owner.userId },
      )
    ).status,
    200,
  );

  // 6. IN_SERVICE + APPOINTMENT_SERVICE checked-in entry
  const inServiceBranch = await createBranchFixture("active-in-service", "TASK");
  const now = new Date();
  const appointment = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: inServiceBranch.branchId,
      bookingNumber: `${prefix}-APPT-ACT`,
      scheduledStart: new Date(now.getTime() + 15 * 60_000),
      scheduledEnd: new Date(now.getTime() + 35 * 60_000),
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: inServiceBranch.branchServiceIds[0],
          price: 40,
          durationMinutes: 20,
        },
      },
    },
    select: {
      id: true,
      appointmentServices: { select: { id: true } },
    },
  });
  appointmentIds.push(appointment.id);

  const checkInRes = await requestJson<{
    data: { entry: { id: string }; token: { id: string } | null };
  }>(
    `/api/v1/staff/branches/${inServiceBranch.branchId}/appointments/${appointment.id}/services/${appointment.appointmentServices[0].id}/check-in`,
    { method: "POST", userId: inServiceBranch.owner.userId },
  );
  assert.equal(checkInRes.status, 200);
  const inServiceEntryId = checkInRes.body.data.entry.id;
  entryIds.push(inServiceEntryId);
  if (checkInRes.body.data.token?.id) {
    tokenIds.push(checkInRes.body.data.token.id);
  }
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${inServiceBranch.branchId}/queue/lanes/${inServiceBranch.laneId}/call-next`,
        { method: "POST", userId: inServiceBranch.owner.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${inServiceBranch.branchId}/queue/entries/${inServiceEntryId}/confirm-presence`,
        { method: "POST", userId: inServiceBranch.owner.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${inServiceBranch.branchId}/queue/entries/${inServiceEntryId}/assign`,
        {
          method: "POST",
          userId: inServiceBranch.owner.userId,
          body: { staffId: inServiceBranch.owner.branchStaffId },
        },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${inServiceBranch.branchId}/queue/entries/${inServiceEntryId}/start-service`,
        { method: "POST", userId: inServiceBranch.owner.userId },
      )
    ).status,
    200,
  );

  // 7. Terminal COMPLETED entry for same customer (must be excluded from active)
  const completedBranch = await createBranchFixture("active-excl-comp", "TASK");
  const completedEntryId = await submitEntry(completedBranch, customerId);
  await approveEntry(completedBranch, completedEntryId);
  await issueToken(completedBranch, completedEntryId);
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/lanes/${completedBranch.laneId}/call-next`,
    { method: "POST", userId: completedBranch.owner.userId },
  );
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/entries/${completedEntryId}/confirm-presence`,
    { method: "POST", userId: completedBranch.owner.userId },
  );
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/entries/${completedEntryId}/assign`,
    {
      method: "POST",
      userId: completedBranch.owner.userId,
      body: { staffId: completedBranch.owner.branchStaffId },
    },
  );
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/entries/${completedEntryId}/start-service`,
    { method: "POST", userId: completedBranch.owner.userId },
  );
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/entries/${completedEntryId}/complete`,
    { method: "POST", userId: completedBranch.owner.userId },
  );

  // Query active queues
  const activeRes = await requestJson<{
    data: { items: Array<Record<string, unknown>> };
  }>("/api/v1/queues/me/active", { userId: customerId });
  assert.equal(activeRes.status, 200);

  const items = activeRes.body.data.items;
  assert.deepEqual(
    items.map((item) => item.id),
    [
      pendingVisitId,
      waitingNoTokenTaskId,
      calledEntryId,
      readyEntryId,
      inServiceEntryId,
    ],
  );

  const byId = new Map(items.map((item) => [item.id as string, item]));
  for (const item of items) {
    assertNoPrivateOrEstimateFields(item);
  }

  const pendingItem = byId.get(pendingVisitId)!;
  assert.equal(pendingItem.status, "PENDING_APPROVAL");
  assert.equal(pendingItem.entryType, "CUSTOMER_VISIT");
  assert.equal(pendingItem.token, null);
  assert.equal(pendingItem.presenceConfirmationDeadlineAt, null);
  assert.equal((pendingItem.services as unknown[]).length, 2);
  assert.equal(
    ((pendingItem.branch as Record<string, unknown>).business as Record<string, unknown>)
      .id,
    visitBranch.businessId,
  );

  const waitingItem = byId.get(waitingNoTokenTaskId)!;
  assert.equal(waitingItem.status, "WAITING");
  assert.equal(waitingItem.token, null);
  assert.ok(waitingItem.approvedAt);

  const calledItem = byId.get(calledEntryId)!;
  assert.equal(calledItem.status, "CALLED");
  assert.ok(calledItem.calledAt);
  assert.ok(calledItem.presenceConfirmationDeadlineAt);
  assert.equal(
    (calledItem.token as Record<string, unknown>).status,
    "called",
  );
  assert.equal(
    (calledItem.token as Record<string, unknown>).tokenDisplay,
    "V1",
  );

  const readyItem = byId.get(readyEntryId)!;
  assert.equal(readyItem.status, "READY_FOR_SERVICE");
  assert.equal(readyItem.presenceConfirmationDeadlineAt, null);
  assert.ok(readyItem.presenceConfirmedAt);
  assert.equal(
    (readyItem.token as Record<string, unknown>).status,
    "ready_for_service",
  );

  const inServiceItem = byId.get(inServiceEntryId)!;
  assert.equal(inServiceItem.status, "IN_SERVICE");
  assert.equal(inServiceItem.entryType, "APPOINTMENT_SERVICE");
  assert.ok(inServiceItem.serviceStartedAt);
  assert.equal(
    (inServiceItem.appointment as Record<string, unknown>).appointmentId,
    appointment.id,
  );
  assert.equal(
    (inServiceItem.token as Record<string, unknown>).status,
    "in_service",
  );

  // Legacy /api/v1/home integration reads from QueueEntry (even when queueSession.branchService is null)
  const homeRes = await requestJson<{
    data: {
      activeQueue: {
        id: string;
        status: string;
        tokenDisplay: string | null;
      } | null;
    };
  }>("/api/v1/home", { userId: otherCustomerId });
  assert.equal(homeRes.status, 200);
  assert.equal(homeRes.body.data.activeQueue?.id, otherCustomerEntryId);
  assert.equal(homeRes.body.data.activeQueue?.status, "WAITING");
  assert.equal(homeRes.body.data.activeQueue?.tokenDisplay, "V1");
});

test("single queue entry detail enforces ownership scoping and returns 404 without leaking cross-customer existence", async () => {
  const branch = await createBranchFixture("detail-visit", "VISIT");
  const ownerCustomerId = await createUser("detail-owner-cust");
  const intruderCustomerId = await createUser("detail-intruder-cust");

  const entryId = await submitEntry(branch, ownerCustomerId);

  // Decline and set internal declineNote in DB to confirm private note is omitted
  const declineRes = await requestJson(
    `/api/v1/staff/branches/${branch.branchId}/queue/entries/${entryId}/decline`,
    {
      method: "POST",
      userId: branch.owner.userId,
      body: {
        reason: "CAPACITY_LIMIT",
      },
    },
  );
  assert.equal(declineRes.status, 200);
  await prisma.queueEntry.update({
    where: { id: entryId },
    data: { declineNote: "Internal staff private note" },
  });

  const ownerRes = await requestJson<{
    data: {
      id: string;
      status: string;
      declineReason: string | null;
      declinedAt: string | null;
      token: unknown;
      branch: { id: string; business: { id: string } };
      lane: { id: string; kind: string; name: string | null };
      services: Array<{ order: number; name: string; price: number }>;
    };
  }>(`/api/v1/queue/entries/${entryId}`, { userId: ownerCustomerId });
  assert.equal(ownerRes.status, 200);
  assertNoPrivateOrEstimateFields(
    ownerRes.body.data as unknown as Record<string, unknown>,
  );
  assert.equal(ownerRes.body.data.id, entryId);
  assert.equal(ownerRes.body.data.status, "DECLINED");
  assert.equal(ownerRes.body.data.declineReason, "CAPACITY_LIMIT");
  assert.ok(ownerRes.body.data.declinedAt);
  assert.equal(ownerRes.body.data.token, null);
  assert.equal(ownerRes.body.data.branch.id, branch.branchId);
  assert.equal(ownerRes.body.data.branch.business.id, branch.businessId);
  assert.equal(ownerRes.body.data.lane.id, branch.laneId);
  assert.equal(ownerRes.body.data.services.length, 2);

  // Another customer gets 404 ENTRY_NOT_FOUND
  const intruderRes = await requestJson<{ status: string }>(
    `/api/v1/queue/entries/${entryId}`,
    { userId: intruderCustomerId },
  );
  assert.equal(intruderRes.status, 404);
  assert.deepEqual(intruderRes.body, { status: "ENTRY_NOT_FOUND" });

  // Non-existent UUID gets identical 404 ENTRY_NOT_FOUND
  const missingRes = await requestJson<{ status: string }>(
    `/api/v1/queue/entries/${randomUUID()}`,
    { userId: ownerCustomerId },
  );
  assert.equal(missingRes.status, 404);
  assert.deepEqual(missingRes.body, { status: "ENTRY_NOT_FOUND" });

  // Invalid UUID gets 400 VALIDATION_ERROR
  const badIdRes = await requestJson<{ status: string }>(
    "/api/v1/queue/entries/not-a-uuid",
    { userId: ownerCustomerId },
  );
  assert.equal(badIdRes.status, 400);
  assert.equal(badIdRes.body.status, "VALIDATION_ERROR");
});

test("queue history returns paginated terminal entries newest first and rejects invalid pagination", async () => {
  const branch = await createBranchFixture("history-task", "TASK");
  const customerId = await createUser("history-customer");
  const otherCustomerId = await createUser("history-other-customer");

  // Create another customer's terminal entry (must NOT appear in history)
  const otherDeclinedId = await submitEntry(branch, otherCustomerId);
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${branch.branchId}/queue/entries/${otherDeclinedId}/decline`,
        {
          method: "POST",
          userId: branch.owner.userId,
          body: { reason: "OTHER_CUSTOMER" },
        },
      )
    ).status,
    200,
  );

  // 1. DECLINED entry
  const declinedId = await submitEntry(branch, customerId);
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${branch.branchId}/queue/entries/${declinedId}/decline`,
        {
          method: "POST",
          userId: branch.owner.userId,
          body: { reason: "LATE_ARRIVAL" },
        },
      )
    ).status,
    200,
  );

  // 2. CANCELLED entry (after previous decline, customer can re-submit in same branch)
  const cancelledId = await submitEntry(branch, customerId);
  assert.equal(
    (
      await requestJson(`/api/v1/queue/entries/${cancelledId}/cancel`, {
        method: "POST",
        userId: customerId,
        body: { reason: "Plans changed" },
      })
    ).status,
    200,
  );

  // Create active entry after terminal entries on same branch (must NOT appear in history)
  await submitEntry(branch, customerId);

  // 3. NO_SHOW entry (marked cleanly with past deadline via direct workflow)
  const noShowBranch = await createBranchFixture("history-noshow", "TASK");
  const noShowId = await submitEntry(noShowBranch, customerId);
  await approveEntry(noShowBranch, noShowId);
  await issueToken(noShowBranch, noShowId);
  assert.equal(
    (
      await requestJson(
        `/api/v1/staff/branches/${noShowBranch.branchId}/queue/lanes/${noShowBranch.laneId}/call-next`,
        { method: "POST", userId: noShowBranch.owner.userId },
      )
    ).status,
    200,
  );
  const t3 = new Date(Date.now() - 2_000);
  await prisma.$transaction(async (tx) => {
    await tx.queueEntry.update({
      where: { id: noShowId },
      data: {
        status: "NO_SHOW",
        noShowAt: t3,
        capacityReserved: false,
        capacityReleasedAt: t3,
      },
    });
    await tx.queueToken.updateMany({
      where: { queueEntryId: noShowId },
      data: { status: "no_show" },
    });
    await tx.queueSessionLane.update({
      where: { id: noShowBranch.sessionLaneId },
      data: { reservedCount: { decrement: 1 } },
    });
  });

  // 4. COMPLETED entry (newest terminal timestamp)
  const completedBranch = await createBranchFixture("history-comp", "TASK");
  const completedId = await submitEntry(completedBranch, customerId);
  await approveEntry(completedBranch, completedId);
  await issueToken(completedBranch, completedId);
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/lanes/${completedBranch.laneId}/call-next`,
    { method: "POST", userId: completedBranch.owner.userId },
  );
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/entries/${completedId}/confirm-presence`,
    { method: "POST", userId: completedBranch.owner.userId },
  );
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/entries/${completedId}/assign`,
    {
      method: "POST",
      userId: completedBranch.owner.userId,
      body: { staffId: completedBranch.owner.branchStaffId },
    },
  );
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/entries/${completedId}/start-service`,
    { method: "POST", userId: completedBranch.owner.userId },
  );
  await requestJson(
    `/api/v1/staff/branches/${completedBranch.branchId}/queue/entries/${completedId}/complete`,
    { method: "POST", userId: completedBranch.owner.userId },
  );

  // Set deterministic ordered terminal timestamps across all 4 terminal statuses
  const t1 = new Date("2026-12-01T10:00:00.000Z");
  const t2 = new Date("2026-12-01T11:00:00.000Z");
  const t3Norm = new Date("2026-12-01T12:00:00.000Z");
  const t4 = new Date("2026-12-01T13:00:00.000Z");
  await prisma.queueEntry.update({
    where: { id: declinedId },
    data: { declinedAt: t1 },
  });
  await prisma.queueEntry.update({
    where: { id: cancelledId },
    data: { cancelledAt: t2 },
  });
  await prisma.queueEntry.update({
    where: { id: noShowId },
    data: { noShowAt: t3Norm },
  });
  await prisma.queueEntry.update({
    where: { id: completedId },
    data: { completedAt: t4 },
  });

  // Page 1 (limit 2): [completedId, noShowId]
  const page1 = await requestJson<{
    data: {
      items: Array<{
        id: string;
        status: string;
        completedAt: string | null;
        noShowAt: string | null;
        token: { tokenDisplay: string } | null;
      }>;
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        hasNext: boolean;
      };
    };
  }>("/api/v1/queues/me/history?page=1&limit=2", { userId: customerId });
  assert.equal(page1.status, 200);
  assert.deepEqual(page1.body.data.pagination, {
    page: 1,
    limit: 2,
    total: 4,
    totalPages: 2,
    hasNext: true,
  });
  assert.deepEqual(
    page1.body.data.items.map((item) => item.id),
    [completedId, noShowId],
  );
  assert.equal(page1.body.data.items[0].status, "COMPLETED");
  assert.ok(page1.body.data.items[0].completedAt);
  assert.equal(page1.body.data.items[0].token?.tokenDisplay, "T1");
  assert.equal(page1.body.data.items[1].status, "NO_SHOW");
  assert.ok(page1.body.data.items[1].noShowAt);

  // Page 2 (limit 2): [cancelledId, declinedId]
  const page2 = await requestJson<{
    data: {
      items: Array<{
        id: string;
        status: string;
        cancellationReason: string | null;
        declineReason: string | null;
        token: unknown;
      }>;
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        hasNext: boolean;
      };
    };
  }>("/api/v1/queues/me/history?page=2&limit=2", { userId: customerId });
  assert.equal(page2.status, 200);
  assert.deepEqual(page2.body.data.pagination, {
    page: 2,
    limit: 2,
    total: 4,
    totalPages: 2,
    hasNext: false,
  });
  assert.deepEqual(
    page2.body.data.items.map((item) => item.id),
    [cancelledId, declinedId],
  );
  assert.equal(page2.body.data.items[0].status, "CANCELLED");
  assert.equal(page2.body.data.items[0].cancellationReason, "Plans changed");
  assert.equal(page2.body.data.items[0].token, null);
  assert.equal(page2.body.data.items[1].status, "DECLINED");
  assert.equal(page2.body.data.items[1].declineReason, "LATE_ARRIVAL");

  // Out-of-range page still keeps accurate pagination metadata
  const page3 = await requestJson<{
    data: {
      items: unknown[];
      pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        hasNext: boolean;
      };
    };
  }>("/api/v1/queues/me/history?page=3&limit=2", { userId: customerId });
  assert.equal(page3.status, 200);
  assert.deepEqual(page3.body.data.items, []);
  assert.deepEqual(page3.body.data.pagination, {
    page: 3,
    limit: 2,
    total: 4,
    totalPages: 2,
    hasNext: false,
  });

  // Invalid pagination parameters
  for (const query of [
    "page=0",
    "page=-1",
    "limit=0",
    "limit=51",
    "page=abc",
  ]) {
    const invalidRes = await requestJson<{ status: string }>(
      `/api/v1/queues/me/history?${query}`,
      { userId: customerId },
    );
    assert.equal(invalidRes.status, 400, query);
    assert.equal(invalidRes.body.status, "VALIDATION_ERROR", query);
  }
});
