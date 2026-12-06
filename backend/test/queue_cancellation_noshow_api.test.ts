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
import { readNoShowWorkerConfig } from "../src/config/no_show_worker_config.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.QUEUE_CANCELLATION_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_CANCELLATION_TEST_DATABASE_URL or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The queue cancellation test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");
const { processExpiredNoShowBatch, processExpiredNoShowEntry } = await import(
  "../src/services/queue_no_show_service.js"
);
const { createNoShowWorker } = await import("../src/workers/no_show_worker.js");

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

const prefix = `queue-cancel-${randomUUID()}`;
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
    roles?: Array<(typeof QueueStaffRole)[keyof typeof QueueStaffRole]>;
    overrides?: Array<{
      permission: (typeof QueuePermission)[keyof typeof QueuePermission];
      granted: boolean;
    }>;
    qualifiedBranchServiceIds?: string[];
  } = {},
): Promise<StaffFixture> => {
  const userId = await createUser(`${label}-user`);
  const member = await prisma.businessMember.create({
    data: { userId, businessId: fixture.businessId, role: "STAFF" },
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
  for (const role of options.roles ?? []) {
    await prisma.branchStaffRole.create({
      data: { branchStaffId: staff.id, role },
    });
  }
  for (const override of options.overrides ?? []) {
    await prisma.branchPermissionOverride.create({
      data: {
        branchStaffId: staff.id,
        permission: override.permission,
        granted: override.granted,
      },
    });
  }
  for (const branchServiceId of options.qualifiedBranchServiceIds ?? []) {
    await prisma.staffService.create({
      data: { branchStaffId: staff.id, branchServiceId },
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
  } = {},
): Promise<QueueFixture> => {
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const businessId = randomUUID();
  const branchId = randomUUID();
  const laneId = randomUUID();
  const sessionId = randomUUID();
  const sessionLaneId = randomUUID();
  const operatingModel = options.operatingModel ?? "VISIT";
  const capacity = options.capacity ?? 10;
  const serviceCount =
    operatingModel === "TASK" ? 1 : (options.serviceCount ?? 1);

  await prisma.business.create({
    data: { id: businessId, name: `${prefix}-${label}-biz`, status: "active" },
  });
  await prisma.branch.create({
    data: {
      id: branchId,
      businessId,
      name: `${prefix}-${label}-branch`,
      address: "300 Queue Lane",
      latitude: "12.9716000",
      longitude: "77.5946000",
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
        name: `${prefix}-${label}-svc-${index + 1}`,
      },
    });
    serviceIds.push(serviceId);
    await prisma.branchService.create({
      data: {
        id: branchServiceId,
        branchId,
        serviceId,
        price: "25.00",
        durationMinutes: 20,
        queueEnabled: true,
        isActive: true,
      },
    });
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
const customerCancelPath = (entryId: string) =>
  `/api/v1/queue/entries/${entryId}/cancel`;
const staffCancelPath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/cancel`;
const approvePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/approve`;
const issueTokenPath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/issue-token`;
const callPath = (fixture: QueueFixture) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/lanes/${fixture.laneId}/call-next`;
const skipPath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/skip`;
const presencePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/confirm-presence`;
const assignPath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/assign`;
const startServicePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/start-service`;
const completePath = (fixture: QueueFixture, entryId: string) =>
  `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/complete`;

const submitEntry = async (
  fixture: QueueFixture,
  label: string,
  existingCustomerId?: string,
) => {
  const customerId = existingCustomerId ?? (await createUser(`${label}-cust`));
  const res = await send(submitPath(fixture), {
    userId: customerId,
    body: {
      branchServiceIds: fixture.branchServiceIds,
      idempotencyKey: `${prefix}-${label}-${randomUUID()}`,
    },
  });
  assert.equal(res.status, 201);
  const entryId = (await responseBody<{ data: { id: string } }>(res)).data.id;
  entryIds.push(entryId);
  return { entryId, customerId };
};

const createWaitingEntry = async (
  fixture: QueueFixture,
  label: string,
  options: { withToken?: boolean; customerId?: string } = {},
) => {
  const { entryId, customerId } = await submitEntry(
    fixture,
    label,
    options.customerId,
  );
  const approved = await send(approvePath(fixture, entryId), {
    userId: fixture.operator.userId,
  });
  assert.equal(approved.status, 200);

  let tokenId: string | null = null;
  if (options.withToken !== false) {
    const issued = await send(issueTokenPath(fixture, entryId), {
      userId: fixture.operator.userId,
    });
    assert.equal(issued.status, 200);
    tokenId = (
      await responseBody<{ data: { token: { id: string } } }>(issued)
    ).data.token.id;
    tokenIds.push(tokenId);
  }
  return { entryId, tokenId, customerId };
};

const createCalledEntry = async (
  fixture: QueueFixture,
  label: string,
  existingCustomerId?: string,
) => {
  const { entryId, tokenId, customerId } = await createWaitingEntry(
    fixture,
    label,
    { withToken: true, customerId: existingCustomerId },
  );
  const called = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(called.status, 200);
  const calledId = (
    await responseBody<{ data: { entry: { id: string } } }>(called)
  ).data.entry.id;
  assert.equal(calledId, entryId);
  return { entryId, tokenId: tokenId!, customerId };
};

const createReadyEntry = async (fixture: QueueFixture, label: string) => {
  const { entryId, tokenId, customerId } = await createCalledEntry(
    fixture,
    label,
  );
  const confirmed = await send(presencePath(fixture, entryId), {
    userId: fixture.operator.userId,
  });
  assert.equal(confirmed.status, 200);
  return { entryId, tokenId, customerId };
};

const createInServiceEntry = async (
  fixture: QueueFixture,
  label: string,
  staff: StaffFixture,
) => {
  const { entryId, tokenId, customerId } = await createReadyEntry(
    fixture,
    label,
  );
  const assigned = await send(assignPath(fixture, entryId), {
    userId: fixture.manager.userId,
    body: { staffId: staff.branchStaffId },
  });
  assert.equal(assigned.status, 200);
  const started = await send(startServicePath(fixture, entryId), {
    userId: staff.userId,
  });
  assert.equal(started.status, 200);
  return { entryId, tokenId, customerId };
};

const expireCalledDeadline = async (entryId: string, secondsAgo = 5) => {
  await prisma.$executeRaw`
    UPDATE "queue_entries"
    SET "presence_confirmation_deadline_at" =
      clock_timestamp() - (${secondsAgo} * interval '1 second')
    WHERE "id" = ${entryId}::uuid
  `;
};

const withAuditFailureTrigger = async (
  action: "CANCELLED" | "NO_SHOW",
  run: () => Promise<void>,
) => {
  const token = randomUUID().replace(/-/g, "");
  const fnName = `fail_audit_${action.toLowerCase()}_${token}`;
  const triggerName = `trg_${fnName}`;
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION "${fnName}"() RETURNS trigger AS $$
    BEGIN
      IF NEW."action" = '${action}' THEN
        RAISE EXCEPTION 'injected queue 3g audit failure';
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
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fnName}"()`);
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

test("customer cancels pending, waiting, called, and ready-for-service entries idempotently and frees capacity", async () => {
  const visitFixture = await createFixture("cust-visit", {
    operatingModel: "VISIT",
    serviceCount: 2,
    capacity: 4,
  });
  const taskFixture = await createFixture("cust-task", {
    operatingModel: "TASK",
    capacity: 2,
  });

  // 1. PENDING_APPROVAL cancellation (no capacity reserved, no token)
  const pending = await submitEntry(visitFixture, "pending");
  const cancelPending = await send(customerCancelPath(pending.entryId), {
    userId: pending.customerId,
    body: { reason: "Plans changed" },
  });
  assert.equal(cancelPending.status, 200);
  const pendingBody = await responseBody<{
    data: {
      entry: {
        id: string;
        status: string;
        capacityReserved: boolean;
        capacityReleasedAt: string | null;
        reason: string | null;
      };
      token: null;
    };
  }>(cancelPending);
  assert.equal(pendingBody.data.entry.status, "CANCELLED");
  assert.equal(pendingBody.data.entry.capacityReserved, false);
  assert.equal(pendingBody.data.entry.capacityReleasedAt, null);
  assert.equal(pendingBody.data.entry.reason, "Plans changed");
  assert.equal(pendingBody.data.token, null);

  const laneAfterPending = await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: visitFixture.sessionLaneId },
    select: { reservedCount: true },
  });
  assert.equal(laneAfterPending.reservedCount, 0);

  const pendingEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: pending.entryId, action: "CANCELLED" },
  });
  assert.equal(pendingEvent.previousStatus, "PENDING_APPROVAL");
  assert.equal(pendingEvent.newStatus, "CANCELLED");
  assert.equal(pendingEvent.actorType, "OTHER_USER");
  assert.equal(pendingEvent.actorUserId, pending.customerId);
  assert.equal(pendingEvent.actorStaffId, null);

  // 2. WAITING without token releases capacity
  const waitingNoToken = await createWaitingEntry(
    visitFixture,
    "waiting-no-tok",
    { withToken: false },
  );
  const cancelWaitingNoTok = await send(
    customerCancelPath(waitingNoToken.entryId),
    { userId: waitingNoToken.customerId },
  );
  assert.equal(cancelWaitingNoTok.status, 200);
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: visitFixture.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    0,
  );

  // 3. CALLED cancellation syncs token and releases capacity, and replay is idempotent
  const called = await createCalledEntry(visitFixture, "called");
  const cancelCalled = await send(customerCancelPath(called.entryId), {
    userId: called.customerId,
    body: { reason: "Running late" },
  });
  assert.equal(cancelCalled.status, 200);
  const calledBody = await responseBody<{
    data: {
      entry: { id: string; status: string; capacityReleasedAt: string };
      token: { id: string; status: string };
    };
  }>(cancelCalled);
  assert.equal(calledBody.data.entry.status, "CANCELLED");
  assert.ok(calledBody.data.entry.capacityReleasedAt);
  assert.equal(calledBody.data.token.status, "cancelled");

  // Repeat cancellation must not double-decrement or add duplicate events
  const replay = await send(customerCancelPath(called.entryId), {
    userId: called.customerId,
  });
  assert.equal(replay.status, 200);
  assert.equal(
    (await prisma.queueEntryEvent.count({
      where: { queueEntryId: called.entryId, action: "CANCELLED" },
    })),
    1,
  );
  assert.equal(
    (await prisma.queueTokenEvent.count({
      where: { queueTokenId: called.tokenId, newStatus: "cancelled" },
    })),
    1,
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: visitFixture.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    0,
  );

  // Same customer can submit a fresh queue request after cancellation
  const resubmitted = await submitEntry(
    visitFixture,
    "resubmit",
    called.customerId,
  );
  assert.ok(resubmitted.entryId);

  // 4. READY_FOR_SERVICE cancellation on TASK lane
  const readyTask = await createReadyEntry(taskFixture, "ready-task");
  const cancelReady = await send(customerCancelPath(readyTask.entryId), {
    userId: readyTask.customerId,
  });
  assert.equal(cancelReady.status, 200);
  const readyBody = await responseBody<{
    data: { entry: { status: string }; token: { status: string } };
  }>(cancelReady);
  assert.equal(readyBody.data.entry.status, "CANCELLED");
  assert.equal(readyBody.data.token.status, "cancelled");

  const publicQueue = await send(
    `/api/v1/branches/${taskFixture.branchId}/queue`,
    { method: "GET" },
  );
  assert.equal(publicQueue.status, 200);
  const queueJson = await responseBody<{
    data: {
      lanes: Array<{
        availableCapacity: number;
        waitingCount: number;
        calledCount: number;
      }>;
    };
  }>(publicQueue);
  assert.equal(queueJson.data.lanes[0].availableCapacity, 2);
  assert.equal(queueJson.data.lanes[0].waitingCount, 0);
  assert.equal(queueJson.data.lanes[0].calledCount, 0);
});

test("customer cancellation enforces ownership, forbids IN_SERVICE, and isolates branches", async () => {
  const branchA = await createFixture("cust-iso-a", { capacity: 3 });
  const branchB = await createFixture("cust-iso-b", { capacity: 3 });
  const staffA = await createStaff(branchA, "staff-a", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchA.branchServiceIds,
  });

  // Unauthenticated
  assert.equal(
    (await send(customerCancelPath(randomUUID()))).status,
    401,
  );

  // Ownership check & cross-branch capacity isolation
  const entryA = await createWaitingEntry(branchA, "entry-a");
  const customerB = await createUser("other-cust");
  const entryB = await createWaitingEntry(branchB, "entry-b", {
    customerId: customerB,
  });

  const foreignAttempt = await send(customerCancelPath(entryA.entryId), {
    userId: customerB,
  });
  assert.equal(foreignAttempt.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(foreignAttempt)).status,
    "FORBIDDEN",
  );

  // Customer A cancels own entry in Branch A; Branch B stays untouched
  assert.equal(
    (await send(customerCancelPath(entryA.entryId), { userId: entryA.customerId }))
      .status,
    200,
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: branchB.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    1,
  );
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: entryB.entryId },
      select: { status: true },
    })).status,
    "WAITING",
  );

  // Customer cannot cancel IN_SERVICE
  const inService = await createInServiceEntry(branchA, "in-svc", staffA);
  const cancelInSvc = await send(customerCancelPath(inService.entryId), {
    userId: inService.customerId,
    body: { reason: "Want refund" },
  });
  assert.equal(cancelInSvc.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(cancelInSvc)).status,
    "INVALID_STATE_TRANSITION",
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: branchA.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    1,
  );
});

test("staff cancellation enforces permissions, IN_SERVICE reason rule, terminal guard, and branch isolation", async () => {
  const branchA = await createFixture("staff-cancel-a", { capacity: 5 });
  const branchB = await createFixture("staff-cancel-b", { capacity: 5 });

  const serviceStaff = await createStaff(branchA, "svc-staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchA.branchServiceIds,
  });
  const operatorWithGrant = await createStaff(branchA, "op-grant", {
    roles: [QueueStaffRole.QUEUE_OPERATOR],
    overrides: [
      { permission: QueuePermission.CANCEL_ENTRIES, granted: true },
    ],
  });
  const revokedManager = await createStaff(branchA, "mgr-revoked", {
    roles: [QueueStaffRole.BRANCH_MANAGER],
    overrides: [
      { permission: QueuePermission.CANCEL_ENTRIES, granted: false },
    ],
  });

  const waiting = await createWaitingEntry(branchA, "staff-wait");

  // Default QUEUE_OPERATOR & SERVICE_STAFF without CANCEL_ENTRIES denied
  assert.equal(
    (
      await send(staffCancelPath(branchA, waiting.entryId), {
        userId: branchA.operator.userId,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(staffCancelPath(branchA, waiting.entryId), {
        userId: serviceStaff.userId,
      })
    ).status,
    403,
  );

  // Cross-branch staff cancellation returns 404 ENTRY_NOT_FOUND
  assert.equal(
    (
      await send(staffCancelPath(branchB, waiting.entryId), {
        userId: branchB.manager.userId,
      })
    ).status,
    404,
  );

  // Granted QUEUE_OPERATOR cancels pre-service entry cleanly (optional reason)
  const opCancel = await send(staffCancelPath(branchA, waiting.entryId), {
    userId: operatorWithGrant.userId,
  });
  assert.equal(opCancel.status, 200);
  const opEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: waiting.entryId, action: "CANCELLED" },
  });
  assert.equal(opEvent.actorType, "BRANCH_STAFF");
  assert.equal(opEvent.actorStaffId, operatorWithGrant.branchStaffId);
  assert.equal(opEvent.actorUserId, null);

  // Terminal entry cannot be cancelled again
  const retryTerminal = await send(staffCancelPath(branchA, waiting.entryId), {
    userId: branchA.owner.userId,
    body: { reason: "Duplicate attempt" },
  });
  assert.equal(retryTerminal.status, 409);
  assert.equal(
    (await prisma.queueEntryEvent.count({
      where: { queueEntryId: waiting.entryId, action: "CANCELLED" },
    })),
    1,
  );

  // Assigned SERVICE_STAFF still cannot cancel their own IN_SERVICE entry
  const inService = await createInServiceEntry(
    branchA,
    "staff-in-svc",
    serviceStaff,
  );
  assert.equal(
    (
      await send(staffCancelPath(branchA, inService.entryId), {
        userId: serviceStaff.userId,
        body: { reason: "Equipment down" },
      })
    ).status,
    403,
  );

  // IN_SERVICE cancellation without reason rejected (400 CANCELLATION_REASON_REQUIRED)
  const missingReason = await send(staffCancelPath(branchA, inService.entryId), {
    userId: revokedManager.userId,
    body: {},
  });
  assert.equal(missingReason.status, 400);
  assert.equal(
    (await responseBody<{ status: string }>(missingReason)).status,
    "CANCELLATION_REASON_REQUIRED",
  );

  // Manager overrides revocation and cancels IN_SERVICE with valid reason
  const mgrCancel = await send(staffCancelPath(branchA, inService.entryId), {
    userId: revokedManager.userId,
    body: { reason: "Emergency equipment maintenance" },
  });
  assert.equal(mgrCancel.status, 200);
  const cancelledRow = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: inService.entryId },
    select: {
      status: true,
      capacityReserved: true,
      capacityReleasedAt: true,
      cancelledByUserId: true,
      cancellationReason: true,
    },
  });
  assert.equal(cancelledRow.status, "CANCELLED");
  assert.equal(cancelledRow.capacityReserved, false);
  assert.ok(cancelledRow.capacityReleasedAt);
  assert.equal(cancelledRow.cancelledByUserId, revokedManager.userId);
  assert.equal(
    cancelledRow.cancellationReason,
    "Emergency equipment maintenance",
  );

  // Owner also cancels IN_SERVICE with reason and records BUSINESS_OWNER actor
  const inService2 = await createInServiceEntry(
    branchA,
    "owner-in-svc",
    serviceStaff,
  );
  const ownerCancel = await send(staffCancelPath(branchA, inService2.entryId), {
    userId: branchA.owner.userId,
    body: { reason: "Owner intervention" },
  });
  assert.equal(ownerCancel.status, 200);
  const ownerEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: inService2.entryId, action: "CANCELLED" },
  });
  assert.equal(ownerEvent.actorType, "BUSINESS_OWNER");
  assert.equal(ownerEvent.actorUserId, branchA.owner.userId);
  assert.equal(ownerEvent.actorStaffId, null);
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: branchA.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    0,
  );
});

test("no-show worker marks expired CALLED entries terminal, skips unexpired, blocks revival, and frees capacity", async () => {
  const fixture = await createFixture("noshow-basic", { capacity: 3 });
  const staff = await createStaff(fixture, "staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });

  const expired = await createCalledEntry(fixture, "expired");
  const unexpired = await createCalledEntry(fixture, "unexpired");
  await expireCalledDeadline(expired.entryId, 10);

  const logs: Array<Record<string, unknown>> = [];
  const batch = await processExpiredNoShowBatch({
    batchSize: 10,
    logger: {
      info: (payload) => logs.push(payload),
      error: (payload) => logs.push(payload),
    },
  });
  assert.equal(batch.processedCount, 1);
  assert.equal(batch.failedCount, 0);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].event, "queue_no_show_batch_completed");

  const expiredRow = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: expired.entryId },
    select: {
      status: true,
      noShowAt: true,
      presenceConfirmationDeadlineAt: true,
      capacityReserved: true,
      capacityReleasedAt: true,
    },
  });
  assert.equal(expiredRow.status, "NO_SHOW");
  assert.ok(expiredRow.noShowAt);
  assert.equal(expiredRow.presenceConfirmationDeadlineAt, null);
  assert.equal(expiredRow.capacityReserved, false);
  assert.ok(expiredRow.capacityReleasedAt);

  const expiredToken = await prisma.queueToken.findUniqueOrThrow({
    where: { id: expired.tokenId },
    select: { status: true },
  });
  assert.equal(expiredToken.status, "no_show");

  const noShowEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: expired.entryId, action: "NO_SHOW" },
  });
  assert.equal(noShowEvent.previousStatus, "CALLED");
  assert.equal(noShowEvent.newStatus, "NO_SHOW");
  assert.equal(noShowEvent.actorType, "SYSTEM");
  assert.equal(noShowEvent.actorUserId, null);
  assert.equal(noShowEvent.actorStaffId, null);

  const unexpiredRow = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: unexpired.entryId },
    select: { status: true, capacityReserved: true },
  });
  assert.equal(unexpiredRow.status, "CALLED");
  assert.equal(unexpiredRow.capacityReserved, true);
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    1,
  );

  // NO_SHOW cannot be skipped, confirmed, assigned, started, completed, or cancelled
  for (const [path, body] of [
    [skipPath(fixture, expired.entryId), {}],
    [presencePath(fixture, expired.entryId), undefined],
    [assignPath(fixture, expired.entryId), { staffId: staff.branchStaffId }],
    [startServicePath(fixture, expired.entryId), undefined],
    [completePath(fixture, expired.entryId), undefined],
    [staffCancelPath(fixture, expired.entryId), { reason: "Too late" }],
  ] as const) {
    const res = await send(path, { userId: fixture.manager.userId, body });
    assert.equal(res.status, 409);
  }
  // Empty waiting queue -> call-next cannot recall NO_SHOW
  assert.equal(
    (await send(callPath(fixture), { userId: fixture.operator.userId }))
      .status,
    409,
  );

  // Same customer can submit a fresh request and receive a new approval & token
  const resubmitted = await createCalledEntry(
    fixture,
    "rejoin-after-noshow",
    expired.customerId,
  );
  assert.notEqual(resubmitted.entryId, expired.entryId);
  assert.notEqual(resubmitted.tokenId, expired.tokenId);
});

test("presence confirmation vs no-show respects server deadline boundaries", async () => {
  const fixture = await createFixture("deadline-race", { capacity: 4 });

  // Case 1: before deadline, confirmation wins and no-show stays no-op
  const onTime = await createCalledEntry(fixture, "before-deadline");
  const [confirmRes, noShowBefore] = await Promise.all([
    send(presencePath(fixture, onTime.entryId), {
      userId: fixture.operator.userId,
    }),
    processExpiredNoShowEntry(onTime.entryId, fixture.branchId),
  ]);
  assert.equal(confirmRes.status, 200);
  assert.notEqual(noShowBefore.status, "MARKED_NO_SHOW");
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: onTime.entryId },
      select: { status: true },
    })).status,
    "READY_FOR_SERVICE",
  );

  // Case 2: after deadline, confirmation fails and NO_SHOW wins cleanly
  const late = await createCalledEntry(fixture, "after-deadline");
  await expireCalledDeadline(late.entryId, 15);
  const [noShowAfter, lateConfirmRes] = await Promise.all([
    processExpiredNoShowEntry(late.entryId, fixture.branchId),
    send(presencePath(fixture, late.entryId), {
      userId: fixture.operator.userId,
    }),
  ]);
  assert.equal(noShowAfter.status, "MARKED_NO_SHOW");
  assert.equal(lateConfirmRes.status, 409);
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: late.entryId },
      select: { status: true, capacityReserved: true },
    })).status,
    "NO_SHOW",
  );
});

test("no-show worker processes bounded batches, deduplicates concurrent workers, and retries failed transactions", async () => {
  const fixture = await createFixture("batches-concurrent", { capacity: 10 });
  const batchIds: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const entry = await createCalledEntry(fixture, `batch-${i}`);
    await expireCalledDeadline(entry.entryId, 60 - i);
    batchIds.push(entry.entryId);
  }

  // Bounded batches of size 2 across 5 entries -> 2 + 2 + 1
  const b1 = await processExpiredNoShowBatch({ batchSize: 2 });
  assert.equal(b1.scannedCount, 2);
  assert.equal(b1.processedCount, 2);
  const b2 = await processExpiredNoShowBatch({ batchSize: 2 });
  assert.equal(b2.scannedCount, 2);
  assert.equal(b2.processedCount, 2);
  const b3 = await processExpiredNoShowBatch({ batchSize: 2 });
  assert.equal(b3.scannedCount, 1);
  assert.equal(b3.processedCount, 1);
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    0,
  );

  // Concurrent workers on multiple expired entries process each entry at most once
  const c1 = await createCalledEntry(fixture, "conc-1");
  const c2 = await createCalledEntry(fixture, "conc-2");
  const c3 = await createCalledEntry(fixture, "conc-3");
  await Promise.all([
    expireCalledDeadline(c1.entryId, 10),
    expireCalledDeadline(c2.entryId, 10),
    expireCalledDeadline(c3.entryId, 10),
  ]);

  const [workerA, workerB] = await Promise.all([
    processExpiredNoShowBatch({ batchSize: 10 }),
    processExpiredNoShowBatch({ batchSize: 10 }),
  ]);
  assert.equal(workerA.processedCount + workerB.processedCount, 3);
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    0,
  );
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: {
        queueEntryId: { in: [c1.entryId, c2.entryId, c3.entryId] },
        action: "NO_SHOW",
      },
    }),
    3,
  );

  // Simulated failure rolls back and retries cleanly on next poll
  const retryEntry = await createCalledEntry(fixture, "retry-fail");
  await expireCalledDeadline(retryEntry.entryId, 10);
  const failureLogs: Array<Record<string, unknown>> = [];

  await withAuditFailureTrigger("NO_SHOW", async () => {
    const failedRun = await processExpiredNoShowBatch({
      batchSize: 10,
      logger: {
        info: (payload) => failureLogs.push(payload),
        error: (payload) => failureLogs.push(payload),
      },
    });
    assert.equal(failedRun.processedCount, 0);
    assert.equal(failedRun.failedCount, 1);
  });

  // Entry, token, and reserved count stayed rolled back
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: retryEntry.entryId },
      select: { status: true },
    })).status,
    "CALLED",
  );
  assert.equal(
    (await prisma.queueToken.findUniqueOrThrow({
      where: { id: retryEntry.tokenId },
      select: { status: true },
    })).status,
    "called",
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    1,
  );
  assert.equal(
    failureLogs.some((log) => log.event === "queue_no_show_entry_failed"),
    true,
  );

  // Retry succeeds cleanly
  const retryRun = await processExpiredNoShowBatch({ batchSize: 10 });
  assert.equal(retryRun.processedCount, 1);
  assert.equal(retryRun.failedCount, 0);
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: retryEntry.entryId },
      select: { status: true },
    })).status,
    "NO_SHOW",
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    0,
  );
});

test("cancellation audit failure rolls back entry, token, and capacity; worker config validates and shuts down cleanly", async () => {
  const fixture = await createFixture("audit-rollback", { capacity: 3 });
  const waiting = await createWaitingEntry(fixture, "cancel-rollback");

  await withAuditFailureTrigger("CANCELLED", async () => {
    const custFail = await send(customerCancelPath(waiting.entryId), {
      userId: waiting.customerId,
    });
    assert.equal(custFail.status, 500);

    const staffFail = await send(staffCancelPath(fixture, waiting.entryId), {
      userId: fixture.manager.userId,
      body: { reason: "Staff cancel test" },
    });
    assert.equal(staffFail.status, 500);
  });

  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: waiting.entryId },
      select: { status: true, capacityReserved: true },
    })).status,
    "WAITING",
  );
  assert.equal(
    (await prisma.queueToken.findUniqueOrThrow({
      where: { id: waiting.tokenId! },
      select: { status: true },
    })).status,
    "waiting",
  );
  assert.equal(
    (await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    })).reservedCount,
    1,
  );

  // Config validation and graceful worker start/stop
  assert.deepEqual(readNoShowWorkerConfig({}), {
    enabled: true,
    pollIntervalMs: 5000,
    batchSize: 25,
  });
  assert.throws(() =>
    readNoShowWorkerConfig({ NO_SHOW_WORKER_BATCH_SIZE: "0" }),
  );
  assert.throws(() =>
    readNoShowWorkerConfig({ NO_SHOW_WORKER_POLL_INTERVAL_MS: "50" }),
  );

  const worker = createNoShowWorker({
    config: { enabled: true, pollIntervalMs: 250, batchSize: 10 },
    logger: { info: () => undefined, error: () => undefined },
  });
  worker.start();
  assert.equal(worker.isRunning(), true);
  await worker.stop();
  assert.equal(worker.isRunning(), false);
});

test("concurrent customer cancellation and service start serialize cleanly", async () => {
  const fixture = await createFixture("cancel-start-race", { capacity: 2 });
  const staff = await createStaff(fixture, "race-staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const ready = await createReadyEntry(fixture, "cancel-vs-start");
  const assigned = await send(assignPath(fixture, ready.entryId), {
    userId: fixture.manager.userId,
    body: { staffId: staff.branchStaffId },
  });
  assert.equal(assigned.status, 200);

  const [cancelRes, startRes] = await Promise.all([
    send(customerCancelPath(ready.entryId), {
      userId: ready.customerId,
      body: { reason: "Customer racing start" },
    }),
    send(startServicePath(fixture, ready.entryId), {
      userId: staff.userId,
    }),
  ]);
  const statuses = [cancelRes.status, startRes.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const [entryState, laneState] = await Promise.all([
    prisma.queueEntry.findUniqueOrThrow({
      where: { id: ready.entryId },
      select: { status: true, capacityReserved: true },
    }),
    prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    }),
  ]);

  if (cancelRes.status === 200) {
    assert.deepEqual(entryState, {
      status: "CANCELLED",
      capacityReserved: false,
    });
    assert.equal(laneState.reservedCount, 0);
  } else {
    assert.deepEqual(entryState, {
      status: "IN_SERVICE",
      capacityReserved: true,
    });
    assert.equal(laneState.reservedCount, 1);
  }
});
