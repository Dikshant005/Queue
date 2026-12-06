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

const testDatabaseUrl = process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The queue lifecycle test database URL must point to a dedicated test database",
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
  branchServiceId: string | null;
  laneId: string;
  sessionId: string;
  sessionLaneId: string;
  operator: StaffFixture;
  serviceStaff: StaffFixture;
  manager: StaffFixture;
  owner: { userId: string };
};

type WaitingEntry = {
  id: string;
  customerId: string;
  tokenId: string | null;
  waitingSequence: number;
};

const prefix = `queue-lifecycle-${randomUUID()}`;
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

const createUser = async (label: string) => {
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix}-${label}`,
      phone: `${prefix}-${label}-${randomUUID()}`,
    },
    select: { id: true },
  });
  userIds.push(user.id);
  return user.id;
};

const createStaff = async (
  fixture: Pick<QueueFixture, "businessId" | "branchId">,
  label: string,
  role: (typeof QueueStaffRole)[keyof typeof QueueStaffRole],
  override?: {
    permission: (typeof QueuePermission)[keyof typeof QueuePermission];
    granted: boolean;
  },
): Promise<StaffFixture> => {
  const userId = await createUser(`${label}-user`);
  const member = await prisma.businessMember.create({
    data: { userId, businessId: fixture.businessId, role: "STAFF" },
    select: { id: true },
  });
  const branchStaff = await prisma.branchStaff.create({
    data: { branchId: fixture.branchId, memberId: member.id, status: "active" },
    select: { id: true },
  });
  await prisma.branchStaffRole.create({
    data: { branchStaffId: branchStaff.id, role },
  });
  if (override) {
    await prisma.branchPermissionOverride.create({
      data: {
        branchStaffId: branchStaff.id,
        permission: override.permission,
        granted: override.granted,
      },
    });
  }
  return { userId, branchStaffId: branchStaff.id };
};

const createFixture = async (
  label: string,
  options: {
    capacity?: number;
    sessionStatus?: "open" | "stopping_incoming" | "closed";
    paused?: boolean;
    withService?: boolean;
  } = {},
): Promise<QueueFixture> => {
  const businessId = randomUUID();
  const branchId = randomUUID();
  const laneId = randomUUID();
  const sessionId = randomUUID();
  const sessionLaneId = randomUUID();
  const capacity = options.capacity ?? 5;
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  await prisma.business.create({
    data: { id: businessId, name: `${prefix}-${label}-business` },
  });
  await prisma.branch.create({
    data: {
      id: branchId,
      businessId,
      name: `${prefix}-${label}-branch`,
      address: "Queue lifecycle test",
      latitude: 0,
      longitude: 0,
      isActive: true,
    },
  });

  let branchServiceId: string | null = null;
  if (options.withService) {
    const serviceId = randomUUID();
    branchServiceId = randomUUID();
    await prisma.service.create({
      data: {
        id: serviceId,
        businessId,
        name: `${prefix}-${label}-service`,
      },
    });
    await prisma.branchService.create({
      data: {
        id: branchServiceId,
        branchId,
        serviceId,
        price: 25,
        durationMinutes: 15,
        queueEnabled: true,
        isActive: true,
      },
    });
    serviceIds.push(serviceId);
  }

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId,
      operatingModel: "VISIT",
      timezone: "UTC",
      closingTime: new Date("1970-01-01T22:00:00.000Z"),
    },
  });
  await prisma.queueLane.create({
    data: {
      id: laneId,
      branchId,
      kind: "VISIT",
      name: `${prefix}-${label}-lane`,
      capacity,
      tokenPrefix: "A",
    },
  });
  const sessionStatus = options.sessionStatus ?? "open";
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
  if (sessionStatus !== "closed") {
    await prisma.queueSession.update({
      where: { id: sessionId },
      data: {
        status: sessionStatus,
        openedAt: now,
        ...(sessionStatus === "stopping_incoming"
          ? { stoppedIncomingAt: now }
          : {}),
      },
    });
  }
  if (options.paused) {
    await prisma.queueSessionLane.update({
      where: { id: sessionLaneId },
      data: { isPaused: true },
    });
  }

  const base = { businessId, branchId };
  const operator = await createStaff(
    base,
    `${label}-operator`,
    QueueStaffRole.QUEUE_OPERATOR,
  );
  const serviceStaff = await createStaff(
    base,
    `${label}-service-staff`,
    QueueStaffRole.SERVICE_STAFF,
  );
  const manager = await createStaff(
    base,
    `${label}-manager`,
    QueueStaffRole.BRANCH_MANAGER,
  );
  const owner = { userId: await createUser(`${label}-owner`) };
  await prisma.businessOwnership.create({
    data: { businessId, userId: owner.userId },
  });

  const fixture = {
    businessId,
    branchId,
    branchServiceId,
    laneId,
    sessionId,
    sessionLaneId,
    operator,
    serviceStaff,
    manager,
    owner,
  };
  fixtures.push(fixture);
  businessIds.push(businessId);
  branchIds.push(branchId);
  return fixture;
};

const createWaitingEntry = async (
  fixture: QueueFixture,
  label: string,
  options: { issueToken?: boolean; reserveCapacity?: boolean } = {},
): Promise<WaitingEntry> => {
  const customerId = await createUser(`${label}-customer`);
  const issueToken = options.issueToken ?? true;
  const reserveCapacity = options.reserveCapacity ?? true;

  const entry = await prisma.$transaction(async (transaction) => {
    const lane = await transaction.queueSessionLane.update({
      where: { id: fixture.sessionLaneId },
      data: {
        lastWaitingSequence: { increment: 1 },
        lastQueuePositionSequence: { increment: 1 },
        ...(reserveCapacity ? { reservedCount: { increment: 1 } } : {}),
        ...(issueToken ? { lastTokenNumber: { increment: 1 } } : {}),
      },
      select: {
        lastWaitingSequence: true,
        lastQueuePositionSequence: true,
        lastTokenNumber: true,
      },
    });
    const createdEntry = await transaction.queueEntry.create({
      data: {
        branchId: fixture.branchId,
        queueLaneId: fixture.laneId,
        sessionLaneId: fixture.sessionLaneId,
        customerId,
        entryType: "CUSTOMER_VISIT",
        status: "WAITING",
        capacityReserved: true,
        approvedAt: new Date(),
        waitingSequence: lane.lastWaitingSequence,
        queuePositionSequence: lane.lastQueuePositionSequence,
      },
      select: { id: true },
    });
    let tokenId: string | null = null;
    if (issueToken) {
      const token = await transaction.queueToken.create({
        data: {
          queueSessionId: fixture.sessionId,
          userId: customerId,
          tokenNumber: lane.lastTokenNumber,
          tokenLetter: "A",
          tokenDisplay: `A${lane.lastTokenNumber}`,
          status: "waiting",
          origin: "QUEUE_ENTRY",
          queueEntryId: createdEntry.id,
          sessionLaneId: fixture.sessionLaneId,
        },
        select: { id: true },
      });
      tokenId = token.id;
      tokenIds.push(token.id);
    }
    return {
      id: createdEntry.id,
      customerId,
      tokenId,
      waitingSequence: lane.lastWaitingSequence,
    };
  });
  entryIds.push(entry.id);
  return entry;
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

const submitPath = (fixture: QueueFixture) =>
  `/api/v1/branches/${fixture.branchId}/queue/entries`;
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

const responseBody = async <T>(response: Response) =>
  (await response.json()) as T;

const withQueueEntryAuditFailureTrigger = async (
  action: "CALLED" | "SKIPPED" | "PRESENCE_CONFIRMED",
  run: () => Promise<void>,
) => {
  const fnName = `fail_queue_${action.toLowerCase()}_audit`;
  const triggerName = `${fnName}_trigger`;
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION "${fnName}"() RETURNS trigger AS $$
    BEGIN
      IF NEW."action" = '${action}' THEN
        RAISE EXCEPTION 'injected queue audit failure';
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

test("authorization enforces CALL_TOKENS and management overrides", async () => {
  const fixture = await createFixture("auth");
  const unauthenticatedEntry = await createWaitingEntry(fixture, "unauth");
  const unauthenticated = await send(callPath(fixture));
  assert.equal(unauthenticated.status, 401);

  const serviceStaffEntry = await createWaitingEntry(fixture, "service-default");
  const serviceStaffResponse = await send(callPath(fixture), {
    userId: fixture.serviceStaff.userId,
  });
  assert.equal(serviceStaffResponse.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(serviceStaffResponse)).status,
    "INSUFFICIENT_PERMISSION",
  );
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: serviceStaffEntry.id },
      select: { status: true },
    })).status,
    "WAITING",
  );

  const explicitStaff = await createStaff(
    fixture,
    "auth-service-grant",
    QueueStaffRole.SERVICE_STAFF,
    { permission: QueuePermission.CALL_TOKENS, granted: true },
  );
  const grantEntry = await createWaitingEntry(fixture, "grant");
  const granted = await send(callPath(fixture), { userId: explicitStaff.userId });
  assert.equal(granted.status, 200);
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(granted)).data.entry.id,
    unauthenticatedEntry.id,
  );

  const revokedOperator = await createStaff(
    fixture,
    "auth-operator-revoke",
    QueueStaffRole.QUEUE_OPERATOR,
    { permission: QueuePermission.CALL_TOKENS, granted: false },
  );
  const revoked = await send(callPath(fixture), {
    userId: revokedOperator.userId,
  });
  assert.equal(revoked.status, 403);

  const ownerResponse = await send(callPath(fixture), {
    userId: fixture.owner.userId,
  });
  assert.equal(ownerResponse.status, 200);
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(ownerResponse)).data.entry.id,
    serviceStaffEntry.id,
  );

  const managerResponse = await send(callPath(fixture), {
    userId: fixture.manager.userId,
  });
  assert.equal(managerResponse.status, 200);
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(managerResponse)).data.entry.id,
    grantEntry.id,
  );
  assert.ok(unauthenticatedEntry.id);
});

test("call-next follows FIFO and persists an exact five-minute deadline", async () => {
  const fixture = await createFixture("fifo", { capacity: 4 });
  const first = await createWaitingEntry(fixture, "fifo-first");
  await createWaitingEntry(fixture, "fifo-second");

  const response = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(response.status, 200);
  const body = await responseBody<{
    data: {
      token: { id: string; status: string };
      entry: { id: string; status: string };
      lane: { id: string; name: string | null };
      session: { id: string; status: string };
      calledAt: string;
      responseDeadline: string;
    };
  }>(response);
  assert.equal(body.data.entry.id, first.id);
  assert.equal(body.data.entry.status, "CALLED");
  assert.equal(body.data.token.id, first.tokenId);
  assert.equal(body.data.token.status, "called");
  assert.equal(body.data.lane.id, fixture.laneId);
  assert.equal(body.data.session.id, fixture.sessionId);
  assert.equal(
    new Date(body.data.responseDeadline).getTime() -
      new Date(body.data.calledAt).getTime(),
    5 * 60_000,
  );

  const entry = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: first.id },
    select: {
      status: true,
      calledAt: true,
      presenceConfirmationDeadlineAt: true,
    },
  });
  assert.equal(entry.status, "CALLED");
  assert.equal(
    entry.presenceConfirmationDeadlineAt!.getTime() - entry.calledAt!.getTime(),
    5 * 60_000,
  );
});

test("call-next respects paused, stopping-incoming, closed, and empty lanes", async () => {
  const paused = await createFixture("paused", { paused: true });
  await createWaitingEntry(paused, "paused-waiter");
  const pausedResponse = await send(callPath(paused), {
    userId: paused.operator.userId,
  });
  assert.equal(pausedResponse.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(pausedResponse)).status,
    "LANE_PAUSED",
  );

  const stopping = await createFixture("stopping", {
    sessionStatus: "stopping_incoming",
  });
  const stoppingEntry = await createWaitingEntry(stopping, "stopping-waiter");
  const stoppingResponse = await send(callPath(stopping), {
    userId: stopping.operator.userId,
  });
  assert.equal(stoppingResponse.status, 200);
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(stoppingResponse))
      .data.entry.id,
    stoppingEntry.id,
  );

  const closed = await createFixture("closed", { sessionStatus: "closed" });
  await createWaitingEntry(closed, "closed-waiter");
  const closedResponse = await send(callPath(closed), {
    userId: closed.operator.userId,
  });
  assert.equal(closedResponse.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(closedResponse)).status,
    "SESSION_CLOSED",
  );

  const empty = await createFixture("empty");
  const emptyResponse = await send(callPath(empty), {
    userId: empty.operator.userId,
  });
  assert.equal(emptyResponse.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(emptyResponse)).status,
    "NO_WAITING_TOKEN",
  );
});

test("missing token and unreserved entries are not called", async () => {
  const fixture = await createFixture("eligibility");
  const unissued = await createWaitingEntry(fixture, "unissued", {
    issueToken: false,
  });
  const noToken = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(noToken.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(noToken)).status,
    "NO_ISSUED_TOKEN",
  );

  await assert.rejects(
    prisma.queueEntry.update({
      where: { id: unissued.id },
      data: { capacityReserved: false },
    }),
  );
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({
      where: { id: unissued.id },
      select: { status: true, capacityReserved: true },
    })).capacityReserved,
    true,
  );
});

test("skips move entries to the back without changing approval order or capacity", async () => {
  const fixture = await createFixture("skip-order", { capacity: 3 });
  const first = await createWaitingEntry(fixture, "skip-first");
  const second = await createWaitingEntry(fixture, "skip-second");
  const third = await createWaitingEntry(fixture, "skip-third");

  const firstCall = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(firstCall.status, 200);
  const deniedSkip = await send(skipPath(fixture, first.id), {
    userId: fixture.serviceStaff.userId,
  });
  assert.equal(deniedSkip.status, 403);
  const reservedBefore = await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: fixture.sessionLaneId },
    select: { reservedCount: true },
  });

  const skipped = await send(skipPath(fixture, first.id), {
    userId: fixture.operator.userId,
    body: { reason: "Customer was not ready" },
  });
  assert.equal(skipped.status, 200);
  const skippedBody = await responseBody<{
    data: {
      token: { status: string };
      entry: { status: string };
      queuePosition: number;
    };
  }>(skipped);
  assert.equal(skippedBody.data.token.status, "waiting");
  assert.equal(skippedBody.data.entry.status, "WAITING");
  assert.ok(skippedBody.data.queuePosition > third.waitingSequence);

  const firstAfter = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: first.id },
    select: {
      waitingSequence: true,
      queuePositionSequence: true,
      skipCount: true,
      presenceConfirmationDeadlineAt: true,
      capacityReserved: true,
    },
  });
  assert.equal(firstAfter.waitingSequence, first.waitingSequence);
  assert.equal(firstAfter.queuePositionSequence, skippedBody.data.queuePosition);
  assert.equal(firstAfter.skipCount, 1);
  assert.equal(firstAfter.presenceConfirmationDeadlineAt, null);
  assert.equal(firstAfter.capacityReserved, true);
  const skipEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: first.id, action: "SKIPPED" },
    select: { actorStaffId: true, reason: true },
  });
  assert.equal(skipEvent.actorStaffId, fixture.operator.branchStaffId);
  assert.equal(skipEvent.reason, "Customer was not ready");
  const tokenEvents = await prisma.queueTokenEvent.findMany({
      where: { queueTokenId: first.tokenId! },
      select: { previousStatus: true, newStatus: true },
    });
  assert.deepEqual(
    tokenEvents
      .map(({ previousStatus, newStatus }) => `${previousStatus}->${newStatus}`)
      .sort(),
    ["called->waiting", "waiting->called"],
  );

  const reservedAfter = await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: fixture.sessionLaneId },
    select: { reservedCount: true },
  });
  assert.equal(reservedAfter.reservedCount, reservedBefore.reservedCount);

  const next = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(next)).data.entry.id,
    second.id,
  );
  const thirdCall = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(thirdCall)).data.entry.id,
    third.id,
  );
  const recalled = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(recalled)).data.entry.id,
    first.id,
  );
});

test("repeated skips are audited and waiting entries cannot be skipped", async () => {
  const fixture = await createFixture("repeat-skip", { capacity: 3 });
  const first = await createWaitingEntry(fixture, "repeat-first");
  const waiting = await createWaitingEntry(fixture, "repeat-waiting");

  const invalidSkip = await send(skipPath(fixture, waiting.id), {
    userId: fixture.operator.userId,
  });
  assert.equal(invalidSkip.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(invalidSkip)).status,
    "ENTRY_NOT_CALLED",
  );

  for (let count = 1; count <= 2; count += 1) {
    const call = await send(callPath(fixture), {
      userId: fixture.operator.userId,
    });
    assert.equal(call.status, 200);
    const calledId = (
      await responseBody<{ data: { entry: { id: string } } }>(call)
    ).data.entry.id;
    if (calledId !== first.id) {
      await send(skipPath(fixture, calledId), {
        userId: fixture.operator.userId,
      });
      const callAgain = await send(callPath(fixture), {
        userId: fixture.operator.userId,
      });
      assert.equal(
        (await responseBody<{ data: { entry: { id: string } } }>(callAgain))
          .data.entry.id,
        first.id,
      );
    }
    const skipped = await send(skipPath(fixture, first.id), {
      userId: fixture.operator.userId,
    });
    assert.equal(skipped.status, 200);
  }

  const state = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: first.id },
    select: { skipCount: true },
  });
  assert.equal(state.skipCount, 2);
  const skips = await prisma.queueEntryEvent.count({
    where: { queueEntryId: first.id, action: "SKIPPED" },
  });
  assert.equal(skips, 2);
});

test("presence confirmation is idempotent and transitions to ready-for-service", async () => {
  const fixture = await createFixture("presence");
  const entry = await createWaitingEntry(fixture, "presence-entry");
  const call = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(call.status, 200);

  const confirmation = await send(presencePath(fixture, entry.id), {
    userId: fixture.serviceStaff.userId,
  });
  assert.equal(confirmation.status, 403);
  const confirmed = await send(presencePath(fixture, entry.id), {
    userId: fixture.operator.userId,
  });
  assert.equal(confirmed.status, 200);
  const body = await responseBody<{
    data: {
      token: { status: string };
      entry: { status: string };
      confirmedAt: string;
    };
  }>(confirmed);
  assert.equal(body.data.token.status, "ready_for_service");
  assert.equal(body.data.entry.status, "READY_FOR_SERVICE");

  const persisted = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entry.id },
    select: {
      status: true,
      presenceConfirmedAt: true,
      presenceConfirmedByStaffId: true,
      presenceConfirmationDeadlineAt: true,
      assignedStaffId: true,
      serviceStartedAt: true,
    },
  });
  assert.equal(persisted.status, "READY_FOR_SERVICE");
  assert.equal(persisted.presenceConfirmedByStaffId, fixture.operator.branchStaffId);
  assert.equal(persisted.presenceConfirmationDeadlineAt, null);
  assert.equal(persisted.assignedStaffId, null);
  assert.equal(persisted.serviceStartedAt, null);
  const presenceEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: entry.id, action: "PRESENCE_CONFIRMED" },
    select: {
      previousStatus: true,
      newStatus: true,
      actorStaffId: true,
    },
  });
  assert.deepEqual(presenceEvent, {
    previousStatus: "CALLED",
    newStatus: "READY_FOR_SERVICE",
    actorStaffId: fixture.operator.branchStaffId,
  });

  const repeated = await send(presencePath(fixture, entry.id), {
    userId: fixture.operator.userId,
  });
  assert.equal(repeated.status, 200);
  assert.equal(
    (await responseBody<{ data: { entry: { status: string } } }>(repeated))
      .data.entry.status,
    "READY_FOR_SERVICE",
  );
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: entry.id, action: "PRESENCE_CONFIRMED" },
    }),
    1,
  );
});

test("presence rejects waiting, expired, and terminal entries", async () => {
  const fixture = await createFixture("presence-errors");
  const waiting = await createWaitingEntry(fixture, "presence-waiting");
  const waitingResponse = await send(presencePath(fixture, waiting.id), {
    userId: fixture.operator.userId,
  });
  assert.equal(waitingResponse.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(waitingResponse)).status,
    "ENTRY_NOT_CALLED",
  );

  const expired = await createWaitingEntry(fixture, "presence-expired");
  const firstCall = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(firstCall.status, 200);
  const secondCall = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(secondCall.status, 200);
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(secondCall)).data
      .entry.id,
    expired.id,
  );
  await prisma.queueEntry.update({
    where: { id: expired.id },
    data: { presenceConfirmationDeadlineAt: new Date(Date.now() - 1_000) },
  });
  const expiredResponse = await send(presencePath(fixture, expired.id), {
    userId: fixture.operator.userId,
  });
  assert.equal(expiredResponse.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(expiredResponse)).status,
    "RESPONSE_DEADLINE_EXPIRED",
  );

  const terminal = await createWaitingEntry(fixture, "presence-terminal");
  await prisma.queueEntry.update({
    where: { id: terminal.id },
    data: { status: "COMPLETED", capacityReserved: false },
  });
  const terminalResponse = await send(presencePath(fixture, terminal.id), {
    userId: fixture.operator.userId,
  });
  assert.equal(terminalResponse.status, 409);
});

test("concurrent call-next requests serialize and enforce the final call slot", async () => {
  const fixture = await createFixture("call-race", { capacity: 1 });
  await createWaitingEntry(fixture, "call-race-first");
  await createWaitingEntry(fixture, "call-race-second", {
    reserveCapacity: false,
  });

  const results = await Promise.all([
    send(callPath(fixture), { userId: fixture.operator.userId }),
    send(callPath(fixture), { userId: fixture.operator.userId }),
  ]);
  assert.deepEqual(
    results.map(({ status }) => status).sort(),
    [200, 409],
  );
  const conflict = results.find(({ status }) => status === 409);
  assert.ok(conflict);
  assert.equal(
    (await responseBody<{ status: string }>(conflict)).status,
    "CAPACITY_LIMIT_REACHED",
  );
  assert.equal(
    await prisma.queueEntry.count({
      where: { sessionLaneId: fixture.sessionLaneId, status: "CALLED" },
    }),
    1,
  );
});

test("concurrent call-next requests select distinct FIFO entries within capacity", async () => {
  const fixture = await createFixture("concurrent-calls", { capacity: 2 });
  const first = await createWaitingEntry(fixture, "concurrent-first");
  const second = await createWaitingEntry(fixture, "concurrent-second");
  const results = await Promise.all([
    send(callPath(fixture), { userId: fixture.operator.userId }),
    send(callPath(fixture), { userId: fixture.operator.userId }),
  ]);
  assert.deepEqual(results.map(({ status }) => status), [200, 200]);
  const calledPayloads = await Promise.all(
    results.map(async (response) =>
      (await responseBody<{
        data: { entry: { id: string }; calledAt: string };
      }>(response)).data,
    ),
  );
  const calledIds = [...calledPayloads]
    .sort(
      (left, right) =>
        new Date(left.calledAt).getTime() - new Date(right.calledAt).getTime(),
    )
    .map(({ entry }) => entry.id);
  assert.deepEqual(calledIds, [first.id, second.id]);
});

test("presence and skip races produce one consistent transition", async () => {
  const fixture = await createFixture("presence-skip-race");
  const entry = await createWaitingEntry(fixture, "presence-skip-entry");
  await send(callPath(fixture), { userId: fixture.operator.userId });
  const results = await Promise.all([
    send(presencePath(fixture, entry.id), {
      userId: fixture.operator.userId,
    }),
    send(skipPath(fixture, entry.id), { userId: fixture.operator.userId }),
  ]);
  const statuses = results.map(({ status }) => status).sort();
  assert.ok(statuses.includes(200));
  assert.ok(statuses.includes(409));
  const persisted = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entry.id },
    select: { status: true, presenceConfirmedAt: true, skipCount: true },
  });
  assert.ok(
    (persisted.status === "READY_FOR_SERVICE" &&
      persisted.presenceConfirmedAt !== null &&
      persisted.skipCount === 0) ||
      (persisted.status === "WAITING" &&
        persisted.presenceConfirmedAt === null &&
        persisted.skipCount === 1),
  );
});

test("entry and token changes roll back when the audit insert fails", async () => {
  const fixture = await createFixture("audit-rollback");
  const entry = await createWaitingEntry(fixture, "audit-rollback-entry");
  await withQueueEntryAuditFailureTrigger("CALLED", async () => {
    const response = await send(callPath(fixture), {
      userId: fixture.operator.userId,
    });
    assert.equal(response.status, 500);
    assert.equal(
      (await responseBody<{ status: string }>(response)).status,
      "INTERNAL_SERVER_ERROR",
    );
    const persisted = await prisma.queueEntry.findUniqueOrThrow({
      where: { id: entry.id },
      select: {
        status: true,
        calledAt: true,
        presenceConfirmationDeadlineAt: true,
        token: { select: { status: true } },
      },
    });
    assert.equal(persisted.status, "WAITING");
    assert.equal(persisted.calledAt, null);
    assert.equal(persisted.presenceConfirmationDeadlineAt, null);
    assert.equal(persisted.token?.status, "waiting");
    assert.equal(
      await prisma.queueTokenEvent.count({
        where: { queueTokenId: entry.tokenId! },
      }),
      0,
    );
  });
});

test("skip and presence changes roll back when the audit insert fails", async () => {
  const fixture = await createFixture("skip-presence-audit-rollback", {
    capacity: 3,
  });
  const skipEntry = await createWaitingEntry(fixture, "rollback-skip");
  const presenceEntry = await createWaitingEntry(fixture, "rollback-presence");

  const callSkip = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(callSkip.status, 200);
  const callPresence = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(callPresence.status, 200);

  const beforeSkipEntry = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: skipEntry.id },
    select: {
      queuePositionSequence: true,
      skipCount: true,
      presenceConfirmationDeadlineAt: true,
    },
  });
  const beforeLane = await prisma.queueSessionLane.findUniqueOrThrow({
    where: { id: fixture.sessionLaneId },
    select: { lastQueuePositionSequence: true },
  });

  await withQueueEntryAuditFailureTrigger("SKIPPED", async () => {
    const failedSkip = await send(skipPath(fixture, skipEntry.id), {
      userId: fixture.operator.userId,
      body: { reason: "Injected skip audit failure" },
    });
    assert.equal(failedSkip.status, 500);
    assert.equal(
      (await responseBody<{ status: string }>(failedSkip)).status,
      "INTERNAL_SERVER_ERROR",
    );
  });

  const afterSkipFailure = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: skipEntry.id },
    select: {
      status: true,
      queuePositionSequence: true,
      skipCount: true,
      presenceConfirmationDeadlineAt: true,
      token: { select: { status: true } },
    },
  });
  assert.equal(afterSkipFailure.status, "CALLED");
  assert.equal(
    afterSkipFailure.queuePositionSequence,
    beforeSkipEntry.queuePositionSequence,
  );
  assert.equal(afterSkipFailure.skipCount, beforeSkipEntry.skipCount);
  assert.deepEqual(
    afterSkipFailure.presenceConfirmationDeadlineAt,
    beforeSkipEntry.presenceConfirmationDeadlineAt,
  );
  assert.equal(afterSkipFailure.token?.status, "called");
  assert.equal(
    (
      await prisma.queueSessionLane.findUniqueOrThrow({
        where: { id: fixture.sessionLaneId },
        select: { lastQueuePositionSequence: true },
      })
    ).lastQueuePositionSequence,
    beforeLane.lastQueuePositionSequence,
  );
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: skipEntry.id, action: "SKIPPED" },
    }),
    0,
  );
  assert.equal(
    await prisma.queueTokenEvent.count({
      where: {
        queueTokenId: skipEntry.tokenId!,
        previousStatus: "called",
        newStatus: "waiting",
      },
    }),
    0,
  );

  const retrySkip = await send(skipPath(fixture, skipEntry.id), {
    userId: fixture.operator.userId,
  });
  assert.equal(retrySkip.status, 200);

  await withQueueEntryAuditFailureTrigger("PRESENCE_CONFIRMED", async () => {
    const failedPresence = await send(presencePath(fixture, presenceEntry.id), {
      userId: fixture.operator.userId,
    });
    assert.equal(failedPresence.status, 500);
    assert.equal(
      (await responseBody<{ status: string }>(failedPresence)).status,
      "INTERNAL_SERVER_ERROR",
    );
  });

  const afterPresenceFailure = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: presenceEntry.id },
    select: {
      status: true,
      presenceConfirmedAt: true,
      presenceConfirmedByStaffId: true,
      presenceConfirmationDeadlineAt: true,
      token: { select: { status: true } },
    },
  });
  assert.equal(afterPresenceFailure.status, "CALLED");
  assert.equal(afterPresenceFailure.presenceConfirmedAt, null);
  assert.equal(afterPresenceFailure.presenceConfirmedByStaffId, null);
  assert.notEqual(afterPresenceFailure.presenceConfirmationDeadlineAt, null);
  assert.equal(afterPresenceFailure.token?.status, "called");
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: presenceEntry.id, action: "PRESENCE_CONFIRMED" },
    }),
    0,
  );
  assert.equal(
    await prisma.queueTokenEvent.count({
      where: {
        queueTokenId: presenceEntry.tokenId!,
        previousStatus: "called",
        newStatus: "ready_for_service",
      },
    }),
    0,
  );

  const retryPresence = await send(presencePath(fixture, presenceEntry.id), {
    userId: fixture.operator.userId,
  });
  assert.equal(retryPresence.status, 200);
});

test("invalid identifiers and cross-branch lanes and entries return stable errors", async () => {
  const branchA = await createFixture("cross-branch-a");
  const branchB = await createFixture("cross-branch-b");
  const entryA = await createWaitingEntry(branchA, "cross-a-entry");
  const entryB = await createWaitingEntry(branchB, "cross-b-entry");

  assert.equal(
    (await send(callPath(branchA), { userId: branchA.operator.userId })).status,
    200,
  );
  assert.equal(
    (await send(callPath(branchB), { userId: branchB.operator.userId })).status,
    200,
  );

  const invalidLane = await send(
    `/api/v1/staff/branches/${branchA.branchId}/queue/lanes/not-a-uuid/call-next`,
    { userId: branchA.operator.userId },
  );
  assert.equal(invalidLane.status, 400);

  const invalidEntry = await send(
    `/api/v1/staff/branches/${branchA.branchId}/queue/entries/not-a-uuid/skip`,
    { userId: branchA.operator.userId },
  );
  assert.equal(invalidEntry.status, 400);

  const missingBranch = await send(
    `/api/v1/staff/branches/${randomUUID()}/queue/lanes/${branchA.laneId}/call-next`,
    { userId: branchA.operator.userId },
  );
  assert.equal(missingBranch.status, 404);
  assert.equal(
    (await responseBody<{ status: string }>(missingBranch)).status,
    "BRANCH_NOT_FOUND",
  );

  const crossBranchLaneCall = await send(
    `/api/v1/staff/branches/${branchA.branchId}/queue/lanes/${branchB.laneId}/call-next`,
    { userId: branchA.operator.userId },
  );
  assert.equal(crossBranchLaneCall.status, 404);
  assert.equal(
    (await responseBody<{ status: string }>(crossBranchLaneCall)).status,
    "LANE_NOT_FOUND",
  );

  const crossBranchCallStaff = await send(callPath(branchA), {
    userId: branchB.operator.userId,
  });
  assert.equal(crossBranchCallStaff.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(crossBranchCallStaff)).status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );

  const crossBranchSkipEntry = await send(skipPath(branchA, entryB.id), {
    userId: branchA.operator.userId,
  });
  assert.equal(crossBranchSkipEntry.status, 404);
  assert.equal(
    (await responseBody<{ status: string }>(crossBranchSkipEntry)).status,
    "ENTRY_NOT_FOUND",
  );

  const crossBranchSkipStaff = await send(skipPath(branchA, entryA.id), {
    userId: branchB.operator.userId,
  });
  assert.equal(crossBranchSkipStaff.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(crossBranchSkipStaff)).status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );

  const crossBranchPresenceEntry = await send(
    presencePath(branchA, entryB.id),
    { userId: branchA.operator.userId },
  );
  assert.equal(crossBranchPresenceEntry.status, 404);
  assert.equal(
    (await responseBody<{ status: string }>(crossBranchPresenceEntry)).status,
    "ENTRY_NOT_FOUND",
  );

  const crossBranchPresenceStaff = await send(
    presencePath(branchA, entryA.id),
    { userId: branchB.operator.userId },
  );
  assert.equal(crossBranchPresenceStaff.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(crossBranchPresenceStaff)).status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );

  const [persistedA, persistedB] = await Promise.all([
    prisma.queueEntry.findUniqueOrThrow({
      where: { id: entryA.id },
      select: { status: true, skipCount: true, presenceConfirmedAt: true },
    }),
    prisma.queueEntry.findUniqueOrThrow({
      where: { id: entryB.id },
      select: { status: true, skipCount: true, presenceConfirmedAt: true },
    }),
  ]);
  assert.deepEqual(persistedA, {
    status: "CALLED",
    skipCount: 0,
    presenceConfirmedAt: null,
  });
  assert.deepEqual(persistedB, {
    status: "CALLED",
    skipCount: 0,
    presenceConfirmedAt: null,
  });
});

test("newly approved entry after skip is queued behind skipped entry (B, C, A, D)", async () => {
  const fixture = await createFixture("post-skip-approval", {
    capacity: 5,
    withService: true,
  });

  const submitCustomerEntry = async (label: string) => {
    const customerId = await createUser(`post-skip-${label}`);
    const submitted = await send(submitPath(fixture), {
      userId: customerId,
      body: {
        branchServiceIds: [fixture.branchServiceId!],
        idempotencyKey: `${prefix}-post-skip-${label}`,
      },
    });
    assert.equal(submitted.status, 201);
    const id = (await responseBody<{ data: { id: string } }>(submitted)).data.id;
    entryIds.push(id);
    return id;
  };

  const entryA = await submitCustomerEntry("a");
  const entryB = await submitCustomerEntry("b");
  const entryC = await submitCustomerEntry("c");

  for (const [index, entryId] of [entryA, entryB, entryC].entries()) {
    const approved = await send(approvePath(fixture, entryId), {
      userId: fixture.operator.userId,
    });
    assert.equal(approved.status, 200);

    const issued = await send(issueTokenPath(fixture, entryId), {
      userId: fixture.operator.userId,
    });
    assert.equal(issued.status, 200);
    const issuedBody = await responseBody<{
      data: { token: { id: string; display: string } };
    }>(issued);
    tokenIds.push(issuedBody.data.token.id);
    assert.equal(issuedBody.data.token.display, `A${index + 1}`);
  }

  const firstCall = await send(callPath(fixture), {
    userId: fixture.operator.userId,
  });
  assert.equal(firstCall.status, 200);
  assert.equal(
    (await responseBody<{ data: { entry: { id: string } } }>(firstCall)).data
      .entry.id,
    entryA,
  );

  const skippedA = await send(skipPath(fixture, entryA), {
    userId: fixture.operator.userId,
    body: { reason: "Customer stepped out" },
  });
  assert.equal(skippedA.status, 200);

  const entryD = await submitCustomerEntry("d");
  const approvedD = await send(approvePath(fixture, entryD), {
    userId: fixture.operator.userId,
  });
  assert.equal(approvedD.status, 200);

  const issuedD = await send(issueTokenPath(fixture, entryD), {
    userId: fixture.operator.userId,
  });
  assert.equal(issuedD.status, 200);
  const issuedDBody = await responseBody<{
    data: { token: { id: string; display: string } };
  }>(issuedD);
  tokenIds.push(issuedDBody.data.token.id);
  assert.equal(issuedDBody.data.token.display, "A4");

  const calledIds: string[] = [];
  const calledTokens: string[] = [];
  for (let step = 0; step < 4; step += 1) {
    const called = await send(callPath(fixture), {
      userId: fixture.operator.userId,
    });
    assert.equal(called.status, 200);
    const body = await responseBody<{
      data: { entry: { id: string }; token: { display: string } };
    }>(called);
    calledIds.push(body.data.entry.id);
    calledTokens.push(body.data.token.display);
  }

  assert.deepEqual(calledIds, [entryB, entryC, entryA, entryD]);
  assert.deepEqual(calledTokens, ["A2", "A3", "A1", "A4"]);
});

test("authorization enforces SKIP_TOKENS and CONFIRM_PRESENCE across roles and overrides", async () => {
  const skipFixture = await createFixture("skip-auth", { capacity: 5 });
  const skipGrantStaff = await createStaff(
    skipFixture,
    "service-skip-grant",
    QueueStaffRole.SERVICE_STAFF,
    { permission: QueuePermission.SKIP_TOKENS, granted: true },
  );
  const skipRevokedOperator = await createStaff(
    skipFixture,
    "operator-skip-revoke",
    QueueStaffRole.QUEUE_OPERATOR,
    { permission: QueuePermission.SKIP_TOKENS, granted: false },
  );
  const skipOutsiderId = await createUser("skip-outsider-customer");

  // Create all 4 waiting entries upfront so skipped entries move behind them
  const skipTarget1 = await createWaitingEntry(skipFixture, "skip-auth-1");
  const skipTarget2 = await createWaitingEntry(skipFixture, "skip-auth-2");
  const skipTarget3 = await createWaitingEntry(skipFixture, "skip-auth-3");
  const skipTarget4 = await createWaitingEntry(skipFixture, "skip-auth-4");

  const callExpected = async (fixture: QueueFixture, expectedId: string) => {
    const called = await send(callPath(fixture), {
      userId: fixture.operator.userId,
    });
    assert.equal(called.status, 200);
    const body = await responseBody<{ data: { entry: { id: string } } }>(called);
    assert.equal(body.data.entry.id, expectedId);
    return body.data.entry.id;
  };

  // SKIP_TOKENS checks
  await callExpected(skipFixture, skipTarget1.id);
  assert.equal((await send(skipPath(skipFixture, skipTarget1.id))).status, 401);

  const nonStaffSkip = await send(skipPath(skipFixture, skipTarget1.id), {
    userId: skipOutsiderId,
  });
  assert.equal(nonStaffSkip.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(nonStaffSkip)).status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );

  const serviceStaffSkip = await send(skipPath(skipFixture, skipTarget1.id), {
    userId: skipFixture.serviceStaff.userId,
  });
  assert.equal(serviceStaffSkip.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(serviceStaffSkip)).status,
    "INSUFFICIENT_PERMISSION",
  );

  const revokedOperatorSkip = await send(
    skipPath(skipFixture, skipTarget1.id),
    { userId: skipRevokedOperator.userId },
  );
  assert.equal(revokedOperatorSkip.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(revokedOperatorSkip)).status,
    "INSUFFICIENT_PERMISSION",
  );

  assert.equal(
    (
      await prisma.queueEntry.findUniqueOrThrow({
        where: { id: skipTarget1.id },
        select: { status: true },
      })
    ).status,
    "CALLED",
  );

  const grantedStaffSkip = await send(skipPath(skipFixture, skipTarget1.id), {
    userId: skipGrantStaff.userId,
  });
  assert.equal(grantedStaffSkip.status, 200);

  await callExpected(skipFixture, skipTarget2.id);
  assert.equal(
    (
      await send(skipPath(skipFixture, skipTarget2.id), {
        userId: skipFixture.operator.userId,
      })
    ).status,
    200,
  );

  await callExpected(skipFixture, skipTarget3.id);
  assert.equal(
    (
      await send(skipPath(skipFixture, skipTarget3.id), {
        userId: skipFixture.manager.userId,
      })
    ).status,
    200,
  );

  await callExpected(skipFixture, skipTarget4.id);
  assert.equal(
    (
      await send(skipPath(skipFixture, skipTarget4.id), {
        userId: skipFixture.owner.userId,
      })
    ).status,
    200,
  );
  const ownerSkipEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: skipTarget4.id, action: "SKIPPED" },
    select: { actorType: true, actorUserId: true, actorStaffId: true },
  });
  assert.deepEqual(ownerSkipEvent, {
    actorType: "BUSINESS_OWNER",
    actorUserId: skipFixture.owner.userId,
    actorStaffId: null,
  });

  // CONFIRM_PRESENCE checks
  const presenceFixture = await createFixture("presence-auth", { capacity: 5 });
  const presenceGrantStaff = await createStaff(
    presenceFixture,
    "service-presence-grant",
    QueueStaffRole.SERVICE_STAFF,
    { permission: QueuePermission.CONFIRM_PRESENCE, granted: true },
  );
  const presenceRevokedOperator = await createStaff(
    presenceFixture,
    "operator-presence-revoke",
    QueueStaffRole.QUEUE_OPERATOR,
    { permission: QueuePermission.CONFIRM_PRESENCE, granted: false },
  );
  const presenceOutsiderId = await createUser("presence-outsider-customer");

  const p1 = await createWaitingEntry(presenceFixture, "presence-auth-1");
  await callExpected(presenceFixture, p1.id);
  assert.equal((await send(presencePath(presenceFixture, p1.id))).status, 401);

  const nonStaffPresence = await send(presencePath(presenceFixture, p1.id), {
    userId: presenceOutsiderId,
  });
  assert.equal(nonStaffPresence.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(nonStaffPresence)).status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );

  const serviceStaffPresence = await send(
    presencePath(presenceFixture, p1.id),
    { userId: presenceFixture.serviceStaff.userId },
  );
  assert.equal(serviceStaffPresence.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(serviceStaffPresence)).status,
    "INSUFFICIENT_PERMISSION",
  );

  const revokedOperatorPresence = await send(
    presencePath(presenceFixture, p1.id),
    { userId: presenceRevokedOperator.userId },
  );
  assert.equal(revokedOperatorPresence.status, 403);
  assert.equal(
    (await responseBody<{ status: string }>(revokedOperatorPresence)).status,
    "INSUFFICIENT_PERMISSION",
  );

  assert.equal(
    (
      await prisma.queueEntry.findUniqueOrThrow({
        where: { id: p1.id },
        select: { status: true },
      })
    ).status,
    "CALLED",
  );

  assert.equal(
    (
      await send(presencePath(presenceFixture, p1.id), {
        userId: presenceGrantStaff.userId,
      })
    ).status,
    200,
  );

  const p2 = await createWaitingEntry(presenceFixture, "presence-auth-2");
  await callExpected(presenceFixture, p2.id);
  assert.equal(
    (
      await send(presencePath(presenceFixture, p2.id), {
        userId: presenceFixture.operator.userId,
      })
    ).status,
    200,
  );

  const p3 = await createWaitingEntry(presenceFixture, "presence-auth-3");
  await callExpected(presenceFixture, p3.id);
  assert.equal(
    (
      await send(presencePath(presenceFixture, p3.id), {
        userId: presenceFixture.manager.userId,
      })
    ).status,
    200,
  );

  const p4 = await createWaitingEntry(presenceFixture, "presence-auth-4");
  await callExpected(presenceFixture, p4.id);
  assert.equal(
    (
      await send(presencePath(presenceFixture, p4.id), {
        userId: presenceFixture.owner.userId,
      })
    ).status,
    200,
  );
  const ownerPresencePersisted = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: p4.id },
    select: { status: true, presenceConfirmedByStaffId: true },
  });
  assert.deepEqual(ownerPresencePersisted, {
    status: "READY_FOR_SERVICE",
    presenceConfirmedByStaffId: null,
  });
  const ownerPresenceEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: p4.id, action: "PRESENCE_CONFIRMED" },
    select: { actorType: true, actorUserId: true, actorStaffId: true },
  });
  assert.deepEqual(ownerPresenceEvent, {
    actorType: "BUSINESS_OWNER",
    actorUserId: presenceFixture.owner.userId,
    actorStaffId: null,
  });
});

test("skip and call-next races serialize cleanly across called and waiting entries", async () => {
  const fixture = await createFixture("skip-call-next-race", { capacity: 2 });
  const first = await createWaitingEntry(fixture, "skip-call-first");
  const second = await createWaitingEntry(fixture, "skip-call-second");
  assert.equal(
    (await send(callPath(fixture), { userId: fixture.operator.userId })).status,
    200,
  );

  const [skipRes, callRes] = await Promise.all([
    send(skipPath(fixture, first.id), { userId: fixture.operator.userId }),
    send(callPath(fixture), { userId: fixture.operator.userId }),
  ]);
  assert.equal(skipRes.status, 200);
  assert.equal(callRes.status, 200);

  const callBody = await responseBody<{
    data: { entry: { id: string; status: string } };
  }>(callRes);
  assert.equal(callBody.data.entry.id, second.id);
  assert.equal(callBody.data.entry.status, "CALLED");

  const [firstState, secondState, laneState] = await Promise.all([
    prisma.queueEntry.findUniqueOrThrow({
      where: { id: first.id },
      select: { status: true, skipCount: true, capacityReserved: true },
    }),
    prisma.queueEntry.findUniqueOrThrow({
      where: { id: second.id },
      select: { status: true, capacityReserved: true },
    }),
    prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: fixture.sessionLaneId },
      select: { reservedCount: true },
    }),
  ]);
  assert.deepEqual(firstState, {
    status: "WAITING",
    skipCount: 1,
    capacityReserved: true,
  });
  assert.deepEqual(secondState, {
    status: "CALLED",
    capacityReserved: true,
  });
  assert.equal(laneState.reservedCount, 2);
});
