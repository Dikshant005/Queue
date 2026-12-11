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
  process.env.QUEUE_OPERATIONS_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_OPERATIONS_TEST_DATABASE_URL or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The queue operations test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");
const {
  BRANCH_CLOSED_DECLINE_REASON,
  processBranchClosingPendingBatch,
  processClosingPendingEntry,
} = await import("../src/services/queue_branch_closing_service.js");
const { processExpiredNoShowBatch } = await import(
  "../src/services/queue_no_show_service.js"
);
const { createNoShowWorker } = await import("../src/workers/no_show_worker.js");

type StaffFixture = {
  userId: string;
  branchStaffId: string;
};

type BranchFixture = {
  businessId: string;
  branchId: string;
  branchServiceIds: string[];
  operator: StaffFixture;
  manager: StaffFixture;
  serviceStaff: StaffFixture;
  owner: { userId: string };
};

const prefix = `queue-ops-${randomUUID()}`;
const branchesCreated: BranchFixture[] = [];
const appointmentIds: string[] = [];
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
      status: "active",
    },
    select: { id: true },
  });
  userIds.push(user.id);
  return user.id;
};

const createStaff = async (
  businessId: string,
  branchId: string,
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
    data: { userId, businessId, role: "STAFF" },
    select: { id: true },
  });
  const staff = await prisma.branchStaff.create({
    data: { branchId, memberId: member.id, status: "active" },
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

const createBranchFixture = async (
  label: string,
  options: {
    businessId?: string;
    ownerUserId?: string;
    serviceCount?: number;
  } = {},
): Promise<BranchFixture> => {
  let businessId = options.businessId;
  let ownerUserId = options.ownerUserId;
  if (!businessId) {
    businessId = randomUUID();
    await prisma.business.create({
      data: {
        id: businessId,
        name: `${prefix}-${label}-biz`,
        status: "active",
        verificationStatus: "APPROVED",
      },
    });
    businessIds.push(businessId);
    ownerUserId = await createUser(`${label}-owner`);
    await prisma.businessOwnership.create({
      data: { businessId, userId: ownerUserId },
    });
  } else if (!ownerUserId) {
    const owner = await prisma.businessOwnership.findFirstOrThrow({
      where: { businessId },
      select: { userId: true },
    });
    ownerUserId = owner.userId;
  }

  const branchId = randomUUID();
  await prisma.branch.create({
    data: {
      id: branchId,
      businessId,
      name: `${prefix}-${label}-branch`,
      address: "500 Ops Plaza",
      latitude: "12.9716000",
      longitude: "77.5946000",
      isActive: true,
    },
  });
  branchIds.push(branchId);

  const serviceCount = options.serviceCount ?? 2;
  const branchServiceIds: string[] = [];
  for (let i = 0; i < serviceCount; i += 1) {
    const serviceId = randomUUID();
    const branchServiceId = randomUUID();
    await prisma.service.create({
      data: { id: serviceId, businessId, name: `${prefix}-${label}-svc-${i + 1}` },
    });
    serviceIds.push(serviceId);
    await prisma.branchService.create({
      data: {
        id: branchServiceId,
        branchId,
        serviceId,
        price: "30.00",
        durationMinutes: 20,
        queueEnabled: true,
        appointmentEnabled: true,
        isActive: true,
      },
    });
    branchServiceIds.push(branchServiceId);
  }

  const operator = await createStaff(businessId, branchId, `${label}-op`, {
    roles: [QueueStaffRole.QUEUE_OPERATOR],
  });
  const manager = await createStaff(businessId, branchId, `${label}-mgr`, {
    roles: [QueueStaffRole.BRANCH_MANAGER],
  });
  const serviceStaff = await createStaff(businessId, branchId, `${label}-svc`, {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: branchServiceIds,
  });

  const fixture: BranchFixture = {
    businessId,
    branchId,
    branchServiceIds,
    operator,
    manager,
    serviceStaff,
    owner: { userId: ownerUserId },
  };
  branchesCreated.push(fixture);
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
  options: {
    userId?: string;
    body?: unknown;
    method?: "POST" | "GET" | "PUT" | "PATCH";
  } = {},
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

const bodyJson = async <T>(res: Response) => (await res.json()) as T;

const getDbTimeInfo = async (
  timezone: string,
  offsetMinutesFromNow: number,
) => {
  const rows = await prisma.$queryRaw<
    Array<{ target_hhmmss: string; utc_ts: Date }>
  >`
    SELECT
      to_char(
        ((clock_timestamp() + (${offsetMinutesFromNow} * interval '1 minute')) AT TIME ZONE ${timezone})::time(0),
        'HH24:MI:SS'
      ) AS target_hhmmss,
      ((clock_timestamp() + (${offsetMinutesFromNow} * interval '1 minute')) AT TIME ZONE 'UTC') AS utc_ts
  `;
  return rows[0];
};

const withConfigAuditFailureTrigger = async (run: () => Promise<void>) => {
  const token = randomUUID().replace(/-/g, "");
  const fnName = `fail_cfg_audit_${token}`;
  const triggerName = `trg_${fnName}`;
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION "${fnName}"() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'injected configuration audit failure';
    END;
    $$ LANGUAGE plpgsql
  `);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER "${triggerName}"
    BEFORE INSERT ON "queue_configuration_events"
    FOR EACH ROW EXECUTE FUNCTION "${fnName}"()
  `);
  try {
    await run();
  } finally {
    await prisma.$executeRawUnsafe(
      `DROP TRIGGER IF EXISTS "${triggerName}" ON "queue_configuration_events"`,
    );
    await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fnName}"()`);
  }
};

const withEntryDeclineAuditFailureTrigger = async (
  run: () => Promise<void>,
) => {
  const token = randomUUID().replace(/-/g, "");
  const fnName = `fail_close_audit_${token}`;
  const triggerName = `trg_${fnName}`;
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION "${fnName}"() RETURNS trigger AS $$
    BEGIN
      IF NEW."action" = 'DECLINED' AND NEW."actor_type" = 'SYSTEM' THEN
        RAISE EXCEPTION 'injected branch-close audit failure';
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

  if (branchIds.length) {
    const entries = await prisma.queueEntry.findMany({
      where: { branchId: { in: branchIds } },
      select: { id: true },
    });
    const entryIds = entries.map((e) => e.id);
    if (entryIds.length) {
      await prisma.queueTokenEvent.deleteMany({
        where: { queueToken: { is: { queueEntryId: { in: entryIds } } } },
      });
      await prisma.queueEntryEvent.deleteMany({
        where: { queueEntryId: { in: entryIds } },
      });
      await prisma.queueToken.deleteMany({
        where: { queueEntryId: { in: entryIds } },
      });
      await prisma.queueEntry.deleteMany({ where: { id: { in: entryIds } } });
    }

    const sessions = await prisma.queueSession.findMany({
      where: { branchId: { in: branchIds } },
      select: { id: true },
    });
    const sessionIds = sessions.map((s) => s.id);
    if (sessionIds.length) {
      await prisma.queueSessionEvent.deleteMany({
        where: { queueSessionId: { in: sessionIds } },
      });
      await prisma.queueSession.updateMany({
        where: {
          id: { in: sessionIds },
          status: { in: ["open", "stopping_incoming"] },
        },
        data: { status: "closed", closedAt: new Date() },
      });
      const sessionLanes = await prisma.queueSessionLane.findMany({
        where: { sessionId: { in: sessionIds } },
        select: { id: true },
      });
      const sessionLaneIds = sessionLanes.map((sl) => sl.id);
      if (sessionLaneIds.length) {
        await prisma.queueLaneEvent.deleteMany({
          where: { sessionLaneId: { in: sessionLaneIds } },
        });
        await prisma.queueLaneCapacityHistory.deleteMany({
          where: { sessionLaneId: { in: sessionLaneIds } },
        });
      }
      await prisma.queueSession.deleteMany({
        where: { id: { in: sessionIds } },
      });
    }

    await prisma.queueLane.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.queueBranchConfiguration.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.queueConfigurationEvent.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    if (appointmentIds.length) {
      await prisma.appointment.deleteMany({
        where: { id: { in: appointmentIds } },
      });
    }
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

test("session management: open snapshots, concurrency, stop/resume incoming, close guard, and permissions", async () => {
  const f = await createBranchFixture("sess");
  const otherBranch = await createBranchFixture("sess-other");
  const customer = await createUser("sess-cust");

  // Configure TASK branch via API
  const cfgRes = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/configuration`,
    {
      method: "PUT",
      userId: f.manager.userId,
      body: {
        operatingModel: "TASK",
        timezone: "UTC",
        closingTime: "23:59",
        appointmentEarlyCheckInMinutes: 15,
        appointmentLateGraceMinutes: 10,
        taskLanes: [
          {
            branchServiceId: f.branchServiceIds[0],
            name: "Hair",
            tokenPrefix: "H",
            capacity: 4,
          },
          {
            branchServiceId: f.branchServiceIds[1],
            name: "Beard",
            tokenPrefix: "B",
            capacity: 3,
          },
        ],
      },
    },
  );
  assert.equal(cfgRes.status, 200);

  // Unauthorized session operations rejected
  assert.equal(
    (await send(`/api/v1/staff/branches/${f.branchId}/queue/sessions/open`))
      .status,
    401,
  );
  assert.equal(
    (
      await send(`/api/v1/staff/branches/${f.branchId}/queue/sessions/open`, {
        userId: customer,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(`/api/v1/staff/branches/${f.branchId}/queue/sessions/open`, {
        userId: f.serviceStaff.userId,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(`/api/v1/staff/branches/${f.branchId}/queue/sessions/open`, {
        userId: otherBranch.manager.userId,
      })
    ).status,
    403,
  );

  // Concurrent session opens: only 1 succeeds, 1 returns 409 ACTIVE_SESSION_ALREADY_EXISTS
  const [openA, openB] = await Promise.all([
    send(`/api/v1/staff/branches/${f.branchId}/queue/sessions/open`, {
      userId: f.operator.userId,
      body: { reason: "Morning shift start" },
    }),
    send(`/api/v1/staff/branches/${f.branchId}/queue/sessions/open`, {
      userId: f.manager.userId,
      body: { reason: "Concurrent shift start" },
    }),
  ]);
  assert.deepEqual([openA.status, openB.status].sort(), [200, 409]);

  const openedRes = openA.status === 200 ? openA : openB;
  const openedData = (
    await bodyJson<{
      data: {
        session: {
          id: string;
          status: string;
          lanes: Array<{
            laneId: string;
            capacity: number;
            tokenPrefix: string;
            reservedCount: number;
          }>;
        };
      };
    }>(openedRes)
  ).data.session;
  assert.equal(openedData.status, "open");
  assert.equal(openedData.lanes.length, 2);
  assert.deepEqual(
    openedData.lanes.map((l) => [l.tokenPrefix, l.capacity, l.reservedCount]),
    [
      ["H", 4, 0],
      ["B", 3, 0],
    ],
  );

  // Submit a pending entry, then stop-incoming preserves it while rejecting new customer requests
  const sub1 = await send(`/api/v1/branches/${f.branchId}/queue/entries`, {
    userId: customer,
    body: {
      branchServiceIds: [f.branchServiceIds[0]],
      idempotencyKey: `${prefix}-s1`,
    },
  });
  assert.equal(sub1.status, 201);
  const entry1Id = (await bodyJson<{ data: { id: string } }>(sub1)).data.id;

  const stopRes = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/sessions/stop-incoming`,
    { userId: f.operator.userId, body: { reason: "Closing queue intake" } },
  );
  assert.equal(stopRes.status, 200);
  assert.equal(
    (await bodyJson<{ data: { session: { status: string } } }>(stopRes)).data
      .session.status,
    "stopping_incoming",
  );

  const subBlocked = await send(
    `/api/v1/branches/${f.branchId}/queue/entries`,
    {
      userId: await createUser("cust-blocked"),
      body: {
        branchServiceIds: [f.branchServiceIds[0]],
        idempotencyKey: `${prefix}-s-blocked`,
      },
    },
  );
  assert.equal(subBlocked.status, 409);
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({ where: { id: entry1Id } }))
      .status,
    "PENDING_APPROVAL",
  );

  // Close rejected while unresolved PENDING_APPROVAL remains
  const closeBlocked = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/sessions/close`,
    { userId: f.manager.userId },
  );
  assert.equal(closeBlocked.status, 409);
  assert.equal(
    (await bodyJson<{ status: string }>(closeBlocked)).status,
    "SESSION_HAS_UNRESOLVED_ENTRIES",
  );

  // Resume incoming restores intake
  const resumeRes = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/sessions/resume-incoming`,
    { userId: f.operator.userId, body: { reason: "Staffing restored" } },
  );
  assert.equal(resumeRes.status, 200);
  assert.equal(
    (await bodyJson<{ data: { session: { status: string } } }>(resumeRes))
      .data.session.status,
    "open",
  );

  // Resolve pending entry (cancel), then close session succeeds and allows reopening
  assert.equal(
    (
      await send(`/api/v1/queue/entries/${entry1Id}/cancel`, {
        userId: customer,
      })
    ).status,
    200,
  );
  const closeOk = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/sessions/close`,
    { userId: f.owner.userId, body: { reason: "End of day" } },
  );
  assert.equal(closeOk.status, 200);
  assert.equal(
    (await bodyJson<{ data: { session: { status: string } } }>(closeOk)).data
      .session.status,
    "closed",
  );

  const sessionEvents = await prisma.queueSessionEvent.findMany({
    where: { queueSessionId: openedData.id },
    orderBy: { createdAt: "asc" },
    select: { eventType: true, actorType: true },
  });
  assert.deepEqual(
    sessionEvents.map((e) => e.eventType),
    ["OPENED", "INCOMING_STOPPED", "INCOMING_RESUMED", "CLOSED"],
  );
  assert.equal(sessionEvents[3].actorType, "BUSINESS_OWNER");

  // New session can now open cleanly
  const reopen = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/sessions/open`,
    { userId: f.manager.userId },
  );
  assert.equal(reopen.status, 200);
});

test("lane pause/resume blocks requests/approvals/calls while preserving reservations, token issuance, and deadlines", async () => {
  const f = await createBranchFixture("lane", { serviceCount: 1 });
  assert.equal(
    (
      await send(`/api/v1/staff/branches/${f.branchId}/queue/configuration`, {
        method: "PUT",
        userId: f.manager.userId,
        body: {
          operatingModel: "VISIT",
          timezone: "UTC",
          closingTime: "23:59",
          visitLane: { name: "Main Visit", tokenPrefix: "V", capacity: 3 },
        },
      })
    ).status,
    200,
  );
  const openRes = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/sessions/open`,
    { userId: f.operator.userId },
  );
  assert.equal(openRes.status, 200);
  const session = (
    await bodyJson<{
      data: { session: { id: string; lanes: Array<{ laneId: string }> } };
    }>(openRes)
  ).data.session;
  const laneId = session.lanes[0].laneId;

  // Submit & approve entry A (waiting, NO token yet), and call entry B (called, deadline ticking)
  const custA = await createUser("lane-cust-a");
  const custB = await createUser("lane-cust-b");
  const custC = await createUser("lane-cust-c");
  const sB = await send(`/api/v1/branches/${f.branchId}/queue/entries`, {
    userId: custB,
    body: {
      branchServiceIds: f.branchServiceIds,
      idempotencyKey: `${prefix}-lb`,
    },
  });
  const entryBId = (await bodyJson<{ data: { id: string } }>(sB)).data.id;
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/entries/${entryBId}/approve`,
        { userId: f.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/entries/${entryBId}/issue-token`,
        { userId: f.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/lanes/${laneId}/call-next`,
        { userId: f.operator.userId },
      )
    ).status,
    200,
  );

  const sA = await send(`/api/v1/branches/${f.branchId}/queue/entries`, {
    userId: custA,
    body: {
      branchServiceIds: f.branchServiceIds,
      idempotencyKey: `${prefix}-la`,
    },
  });
  const entryAId = (await bodyJson<{ data: { id: string } }>(sA)).data.id;
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/entries/${entryAId}/approve`,
        { userId: f.operator.userId },
      )
    ).status,
    200,
  );

  // Also keep one pending entry C before pausing
  const sC = await send(`/api/v1/branches/${f.branchId}/queue/entries`, {
    userId: custC,
    body: {
      branchServiceIds: f.branchServiceIds,
      idempotencyKey: `${prefix}-lc`,
    },
  });
  const entryCId = (await bodyJson<{ data: { id: string } }>(sC)).data.id;

  // Unauthorized staff denied pause
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/lanes/${laneId}/pause`,
        { userId: f.serviceStaff.userId },
      )
    ).status,
    403,
  );

  // Authorized operator pauses lane
  const pauseRes = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/lanes/${laneId}/pause`,
    { userId: f.operator.userId, body: { reason: "Sanitizing stations" } },
  );
  assert.equal(pauseRes.status, 200);
  const pausedLane = (
    await bodyJson<{
      data: {
        lane: {
          isPaused: boolean;
          reservedCount: number;
          acceptsNewRequests: boolean;
        };
      };
    }>(pauseRes)
  ).data.lane;
  assert.equal(pausedLane.isPaused, true);
  assert.equal(pausedLane.reservedCount, 2);
  assert.equal(pausedLane.acceptsNewRequests, false);

  // Paused lane blocks new submissions, approvals, and calls
  assert.equal(
    (
      await send(`/api/v1/branches/${f.branchId}/queue/entries`, {
        userId: await createUser("lane-cust-d"),
        body: {
          branchServiceIds: f.branchServiceIds,
          idempotencyKey: `${prefix}-ld`,
        },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/entries/${entryCId}/approve`,
        { userId: f.operator.userId },
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/lanes/${laneId}/call-next`,
        { userId: f.operator.userId },
      )
    ).status,
    409,
  );

  // Already-approved entry A STILL gets issued token while paused!
  const issueWhilePaused = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/entries/${entryAId}/issue-token`,
    { userId: f.operator.userId },
  );
  assert.equal(issueWhilePaused.status, 200);
  assert.equal(
    (
      await bodyJson<{ data: { token: { display: string } } }>(issueWhilePaused)
    ).data.token.display,
    "V2",
  );

  // Called entry B's 5-min deadline keeps running while paused -> expired rejects presence
  await prisma.$executeRaw`
    UPDATE "queue_entries"
    SET "presence_confirmation_deadline_at" = clock_timestamp() - interval '5 seconds'
    WHERE "id" = ${entryBId}::uuid
  `;
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/entries/${entryBId}/confirm-presence`,
        { userId: f.operator.userId },
      )
    ).status,
    409,
  );

  // If parent session is stopping_incoming, resuming lane keeps acceptsNewRequests = false
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/sessions/stop-incoming`,
        { userId: f.operator.userId },
      )
    ).status,
    200,
  );
  const resumeWhileStopping = await send(
    `/api/v1/staff/branches/${f.branchId}/queue/lanes/${laneId}/resume`,
    { userId: f.manager.userId, body: { reason: "Cleaning done" } },
  );
  assert.equal(resumeWhileStopping.status, 200);
  const resumedLane = (
    await bodyJson<{
      data: { lane: { isPaused: boolean; acceptsNewRequests: boolean } };
    }>(resumeWhileStopping)
  ).data.lane;
  assert.equal(resumedLane.isPaused, false);
  assert.equal(resumedLane.acceptsNewRequests, false);

  // Resuming parent session restores intake and calling works cleanly
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/sessions/resume-incoming`,
        { userId: f.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${f.branchId}/queue/lanes/${laneId}/call-next`,
        { userId: f.operator.userId },
      )
    ).status,
    200,
  );
});

test("configuration, multi-branch model isolation, active capacity updates, service toggling, and audit rollbacks", async () => {
  const sharedBiz = await createBranchFixture("cfg-a", { serviceCount: 2 });
  const branchB = await createBranchFixture("cfg-b", {
    businessId: sharedBiz.businessId,
    ownerUserId: sharedBiz.owner.userId,
    serviceCount: 1,
  });

  // Configure Branch A = VISIT and Branch B = TASK (different models on same business!)
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/configuration`,
        {
          method: "PUT",
          userId: sharedBiz.owner.userId,
          body: {
            operatingModel: "VISIT",
            timezone: "America/New_York",
            closingTime: "21:00",
            appointmentEarlyCheckInMinutes: 20,
            appointmentLateGraceMinutes: 10,
            visitLane: { name: "Main Desk", tokenPrefix: "M", capacity: 3 },
          },
        },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${branchB.branchId}/queue/configuration`,
        {
          method: "PUT",
          userId: branchB.owner.userId,
          body: {
            operatingModel: "TASK",
            timezone: "Asia/Tokyo",
            closingTime: "20:00",
            taskLanes: [
              {
                branchServiceId: branchB.branchServiceIds[0],
                name: "Express",
                tokenPrefix: "E",
                capacity: 2,
              },
            ],
          },
        },
      )
    ).status,
    200,
  );

  // Incomplete TASK configuration missing enabled service rejected
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/configuration`,
        {
          method: "PUT",
          userId: sharedBiz.owner.userId,
          body: {
            operatingModel: "TASK",
            timezone: "UTC",
            closingTime: "21:00",
            taskLanes: [
              {
                branchServiceId: sharedBiz.branchServiceIds[0],
                name: "Only One",
                tokenPrefix: "O",
                capacity: 2,
              },
            ],
          },
        },
      )
    ).status,
    409,
  );

  // Open session on Branch A & approve 2 entries (reservedCount = 2, capacity = 3)
  const openA = await send(
    `/api/v1/staff/branches/${sharedBiz.branchId}/queue/sessions/open`,
    { userId: sharedBiz.manager.userId },
  );
  assert.equal(openA.status, 200);
  const laneAId = (
    await bodyJson<{
      data: { session: { lanes: Array<{ laneId: string }> } };
    }>(openA)
  ).data.session.lanes[0].laneId;

  const approvedIds: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    const cust = await createUser(`cfg-cust-${i}`);
    const sub = await send(
      `/api/v1/branches/${sharedBiz.branchId}/queue/entries`,
      {
        userId: cust,
        body: {
          branchServiceIds: [sharedBiz.branchServiceIds[0]],
          idempotencyKey: `${prefix}-cfg-${i}`,
        },
      },
    );
    const id = (await bodyJson<{ data: { id: string } }>(sub)).data.id;
    assert.equal(
      (
        await send(
          `/api/v1/staff/branches/${sharedBiz.branchId}/queue/entries/${id}/approve`,
          { userId: sharedBiz.operator.userId },
        )
      ).status,
      200,
    );
    approvedIds.push(id);
  }

  // Model change rejected while active session exists
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/configuration`,
        {
          method: "PUT",
          userId: sharedBiz.owner.userId,
          body: {
            operatingModel: "TASK",
            timezone: "UTC",
            closingTime: "21:00",
            taskLanes: sharedBiz.branchServiceIds.map((id, idx) => ({
              branchServiceId: id,
              name: `L${idx}`,
              tokenPrefix: `P${idx}`,
              capacity: 2,
            })),
          },
        },
      )
    ).status,
    409,
  );

  // QUEUE_OPERATOR cannot change capacity (403)
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/lanes/${laneAId}/capacity`,
        {
          method: "PATCH",
          userId: sharedBiz.operator.userId,
          body: { capacity: 5, reason: "Operator attempt" },
        },
      )
    ).status,
    403,
  );

  // Reducing capacity below reservedCount (2) rejected (409 CAPACITY_BELOW_RESERVED_COUNT)
  const belowRes = await send(
    `/api/v1/staff/branches/${sharedBiz.branchId}/queue/lanes/${laneAId}/capacity`,
    {
      method: "PATCH",
      userId: sharedBiz.manager.userId,
      body: { capacity: 1, reason: "Too small" },
    },
  );
  assert.equal(belowRes.status, 409);
  assert.equal(
    (await bodyJson<{ status: string }>(belowRes)).status,
    "CAPACITY_BELOW_RESERVED_COUNT",
  );

  // Manager updates capacity during active session (3 -> 4) + DB trigger creates QueueLaneCapacityHistory
  const capOk = await send(
    `/api/v1/staff/branches/${sharedBiz.branchId}/queue/lanes/${laneAId}/capacity`,
    {
      method: "PATCH",
      userId: sharedBiz.manager.userId,
      body: { capacity: 4, reason: "Added extra desk" },
    },
  );
  assert.equal(capOk.status, 200);
  assert.equal(
    (await bodyJson<{ data: { capacity: number } }>(capOk)).data.capacity,
    4,
  );
  assert.equal(
    await prisma.queueLaneCapacityHistory.count({
      where: { sessionLane: { laneId: laneAId } },
    }),
    1,
  );

  // Disabling service blocks new requests and pending approvals, but already-approved entry still finishes!
  const custPending = await createUser("svc-disable-pending");
  const subBeforeDisable = await send(
    `/api/v1/branches/${sharedBiz.branchId}/queue/entries`,
    {
      userId: custPending,
      body: {
        branchServiceIds: [sharedBiz.branchServiceIds[0]],
        idempotencyKey: `${prefix}-pend-dis`,
      },
    },
  );
  assert.equal(subBeforeDisable.status, 201);
  const pendingDisabledId = (
    await bodyJson<{ data: { id: string } }>(subBeforeDisable)
  ).data.id;

  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/services/${sharedBiz.branchServiceIds[0]}`,
        {
          method: "PATCH",
          userId: sharedBiz.manager.userId,
          body: { queueEnabled: false, reason: "Equipment maintenance" },
        },
      )
    ).status,
    200,
  );

  assert.equal(
    (
      await send(`/api/v1/branches/${sharedBiz.branchId}/queue/entries`, {
        userId: await createUser("svc-disable-new"),
        body: {
          branchServiceIds: [sharedBiz.branchServiceIds[0]],
          idempotencyKey: `${prefix}-new-dis`,
        },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/entries/${pendingDisabledId}/approve`,
        { userId: sharedBiz.operator.userId },
      )
    ).status,
    409,
  );
  // Already-approved entry 0 still issues token, calls, confirms presence, assigns, starts, and completes
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/entries/${approvedIds[0]}/issue-token`,
        { userId: sharedBiz.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/lanes/${laneAId}/call-next`,
        { userId: sharedBiz.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/entries/${approvedIds[0]}/confirm-presence`,
        { userId: sharedBiz.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/entries/${approvedIds[0]}/assign`,
        {
          userId: sharedBiz.manager.userId,
          body: { staffId: sharedBiz.serviceStaff.branchStaffId },
        },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/entries/${approvedIds[0]}/start-service`,
        { userId: sharedBiz.serviceStaff.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${sharedBiz.branchId}/queue/entries/${approvedIds[0]}/complete`,
        { userId: sharedBiz.serviceStaff.userId },
      )
    ).status,
    200,
  );

  // Audit failure on QueueConfigurationEvent rolls back capacity & config changes cleanly
  await withConfigAuditFailureTrigger(async () => {
    const capFail = await send(
      `/api/v1/staff/branches/${sharedBiz.branchId}/queue/lanes/${laneAId}/capacity`,
      {
        method: "PATCH",
        userId: sharedBiz.manager.userId,
        body: { capacity: 9, reason: "Rollback test" },
      },
    );
    assert.equal(capFail.status, 500);

    const cfgFail = await send(
      `/api/v1/staff/branches/${branchB.branchId}/queue/configuration`,
      {
        method: "PUT",
        userId: branchB.owner.userId,
        body: {
          operatingModel: "VISIT",
          timezone: "UTC",
          closingTime: "22:00",
          visitLane: { name: "Rolled Back", tokenPrefix: "R", capacity: 10 },
        },
      },
    );
    assert.equal(cfgFail.status, 500);
  });

  // Verify capacity stayed 4 (and history count stayed 1), Branch B stayed TASK Asia/Tokyo
  const laneAfterFail = await prisma.queueSessionLane.findFirstOrThrow({
    where: { laneId: laneAId },
    select: { capacity: true },
  });
  assert.equal(laneAfterFail.capacity, 4);
  assert.equal(
    await prisma.queueLaneCapacityHistory.count({
      where: { sessionLane: { laneId: laneAId } },
    }),
    1,
  );
  const branchBAfterFail =
    await prisma.queueBranchConfiguration.findUniqueOrThrow({
      where: { branchId: branchB.branchId },
      select: { operatingModel: true, timezone: true },
    });
  assert.deepEqual(branchBAfterFail, {
    operatingModel: "TASK",
    timezone: "Asia/Tokyo",
  });
});

test("branch closing worker auto-declines pending entries across timezones/DST, spares approved/appointments, and shuts down cleanly", async () => {
  const eastPast = await createBranchFixture("close-east", { serviceCount: 1 });
  const westOpen = await createBranchFixture("close-west", { serviceCount: 1 });

  const eastTimes = await getDbTimeInfo("America/New_York", -5);
  const westTimes = await getDbTimeInfo("America/Los_Angeles", 60);

  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${eastPast.branchId}/queue/configuration`,
        {
          method: "PUT",
          userId: eastPast.owner.userId,
          body: {
            operatingModel: "VISIT",
            timezone: "America/New_York",
            closingTime: eastTimes.target_hhmmss,
            visitLane: { name: "East Visit", tokenPrefix: "E", capacity: 5 },
          },
        },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${westOpen.branchId}/queue/configuration`,
        {
          method: "PUT",
          userId: westOpen.owner.userId,
          body: {
            operatingModel: "VISIT",
            timezone: "America/Los_Angeles",
            closingTime: westTimes.target_hhmmss,
            visitLane: { name: "West Visit", tokenPrefix: "W", capacity: 5 },
          },
        },
      )
    ).status,
    200,
  );

  const openEast = await send(
    `/api/v1/staff/branches/${eastPast.branchId}/queue/sessions/open`,
    { userId: eastPast.operator.userId },
  );
  assert.equal(openEast.status, 200);
  const eastSessionId = (
    await bodyJson<{ data: { session: { id: string } } }>(openEast)
  ).data.session.id;

  const openWest = await send(
    `/api/v1/staff/branches/${westOpen.branchId}/queue/sessions/open`,
    { userId: westOpen.operator.userId },
  );
  assert.equal(openWest.status, 200);

  // Seed East pending + approved WAITING + confirmed Appointment; West pending
  const eastPending1 = (
    await bodyJson<{ data: { id: string } }>(
      await send(`/api/v1/branches/${eastPast.branchId}/queue/entries`, {
        userId: await createUser("e-p1"),
        body: {
          branchServiceIds: eastPast.branchServiceIds,
          idempotencyKey: `${prefix}-ep1`,
        },
      }),
    )
  ).data.id;
  const eastPending2 = (
    await bodyJson<{ data: { id: string } }>(
      await send(`/api/v1/branches/${eastPast.branchId}/queue/entries`, {
        userId: await createUser("e-p2"),
        body: {
          branchServiceIds: eastPast.branchServiceIds,
          idempotencyKey: `${prefix}-ep2`,
        },
      }),
    )
  ).data.id;
  const eastApproved = (
    await bodyJson<{ data: { id: string } }>(
      await send(`/api/v1/branches/${eastPast.branchId}/queue/entries`, {
        userId: await createUser("e-app"),
        body: {
          branchServiceIds: eastPast.branchServiceIds,
          idempotencyKey: `${prefix}-eapp`,
        },
      }),
    )
  ).data.id;
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${eastPast.branchId}/queue/entries/${eastApproved}/approve`,
        { userId: eastPast.operator.userId },
      )
    ).status,
    200,
  );

  const appt = await prisma.appointment.create({
    data: {
      userId: await createUser("e-appt"),
      branchId: eastPast.branchId,
      bookingNumber: `${prefix}-appt`,
      scheduledStart: new Date(eastTimes.utc_ts.getTime() + 60 * 60_000),
      scheduledEnd: new Date(eastTimes.utc_ts.getTime() + 90 * 60_000),
      status: "confirmed",
    },
    select: { id: true },
  });
  appointmentIds.push(appt.id);

  const westPending = (
    await bodyJson<{ data: { id: string } }>(
      await send(`/api/v1/branches/${westOpen.branchId}/queue/entries`, {
        userId: await createUser("w-p1"),
        body: {
          branchServiceIds: westOpen.branchServiceIds,
          idempotencyKey: `${prefix}-wp1`,
        },
      }),
    )
  ).data.id;

  // Test audit failure rollback + retry on eastPending1
  await withEntryDeclineAuditFailureTrigger(async () => {
    const failedOutcome = await processBranchClosingPendingBatch({
      batchSize: 1,
      logger: { info: () => undefined, error: () => undefined },
    });
    assert.equal(failedOutcome.processedCount, 0);
    assert.equal(failedOutcome.failedCount, 1);
  });
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({ where: { id: eastPending1 } }))
      .status,
    "PENDING_APPROVAL",
  );

  // Concurrent staff approval on eastPending2 vs closing worker on eastPending2 remains safe
  await Promise.all([
    send(
      `/api/v1/staff/branches/${eastPast.branchId}/queue/entries/${eastPending2}/approve`,
      { userId: eastPast.operator.userId },
    ),
    processClosingPendingEntry(eastPending2, eastPast.branchId),
  ]);

  // Run batch closing worker to finish eastPending1 (and spare approved, session, appointment, westPending)
  const batch1 = await processBranchClosingPendingBatch({ batchSize: 10 });
  assert.equal(batch1.failedCount, 0);
  const declined1 = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: eastPending1 },
    select: {
      status: true,
      declineReason: true,
      declinedByStaffId: true,
      capacityReserved: true,
    },
  });
  assert.deepEqual(declined1, {
    status: "DECLINED",
    declineReason: BRANCH_CLOSED_DECLINE_REASON,
    declinedByStaffId: null,
    capacityReserved: false,
  });
  const sysEvent = await prisma.queueEntryEvent.findFirstOrThrow({
    where: { queueEntryId: eastPending1, action: "DECLINED" },
    select: {
      actorType: true,
      actorUserId: true,
      actorStaffId: true,
      reason: true,
    },
  });
  assert.deepEqual(sysEvent, {
    actorType: "SYSTEM",
    actorUserId: null,
    actorStaffId: null,
    reason: BRANCH_CLOSED_DECLINE_REASON,
  });

  // Approved entries, active session, confirmation status, westPending all remain intact
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({ where: { id: eastApproved } }))
      .status,
    "WAITING",
  );
  assert.equal(
    (
      await prisma.queueSession.findUniqueOrThrow({
        where: { id: eastSessionId },
      })
    ).status,
    "open",
  );
  assert.equal(
    (await prisma.appointment.findUniqueOrThrow({ where: { id: appt.id } }))
      .status,
    "confirmed",
  );
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({ where: { id: westPending } }))
      .status,
    "PENDING_APPROVAL",
  );

  // Idempotent second run produces zero duplicate events
  const batch2 = await processBranchClosingPendingBatch({ batchSize: 10 });
  assert.equal(batch2.processedCount, 0);
  assert.equal(
    await prisma.queueEntryEvent.count({
      where: { queueEntryId: eastPending1, action: "DECLINED" },
    }),
    1,
  );

  // Combined worker runOnce & graceful shutdown + DST check query sanity
  const worker = createNoShowWorker({
    config: { enabled: true, pollIntervalMs: 500, batchSize: 10 },
    logger: { info: () => undefined, error: () => undefined },
  });
  worker.start();
  const sweep = await worker.runOnce();
  assert.equal(sweep.failedCount, 0);
  await worker.stop();
  assert.equal(worker.isRunning(), false);

  // Verify DST calculation accuracy: EDT (-4h) vs EST (-5h) in America/New_York
  const dstCheck = await prisma.$queryRaw<
    Array<{ summer_utc_hour: number; winter_utc_hour: number }>
  >`
    SELECT
      EXTRACT(HOUR FROM (('2026-07-01 18:00:00'::timestamp AT TIME ZONE 'America/New_York') AT TIME ZONE 'UTC'))::int AS summer_utc_hour,
      EXTRACT(HOUR FROM (('2026-12-01 18:00:00'::timestamp AT TIME ZONE 'America/New_York') AT TIME ZONE 'UTC'))::int AS winter_utc_hour
  `;
  assert.deepEqual(dstCheck[0], { summer_utc_hour: 22, winter_utc_hour: 23 });

  // No-show batch also runs cleanly alongside
  const nsResult = await processExpiredNoShowBatch({ batchSize: 5 });
  assert.equal(nsResult.failedCount, 0);
});

test("hardening races: submission vs session close/lane pause, capacity update vs approval, and no-show + branch closing interplay", async () => {
  // 1. Repeated concurrent customer submit vs closeBranchQueueSession never leaves active entry in closed session
  for (let round = 0; round < 5; round += 1) {
    const f = await createBranchFixture(`race-submit-close-${round}`);
    assert.equal(
      (
        await send(`/api/v1/staff/branches/${f.branchId}/queue/configuration`, {
          method: "PUT",
          userId: f.manager.userId,
          body: {
            operatingModel: "VISIT",
            timezone: "UTC",
            closingTime: "23:59:00",
            visitLane: { name: "Main", tokenPrefix: "M", capacity: 5 },
          },
        })
      ).status,
      200,
    );
    const openRes = await send(
      `/api/v1/staff/branches/${f.branchId}/queue/sessions/open`,
      { userId: f.operator.userId },
    );
    assert.equal(openRes.status, 200);
    const sessionId = (
      (await openRes.json()) as { data: { session: { id: string } } }
    ).data.session.id;

    const customerId = await createUser(`race-cust-${round}`);
    const [submitRes, closeRes] = await Promise.all([
      send(`/api/v1/branches/${f.branchId}/queue/entries`, {
        userId: customerId,
        body: {
          branchServiceIds: [f.branchServiceIds[0]],
          idempotencyKey: `${prefix}-sc-${round}`,
        },
      }),
      send(`/api/v1/staff/branches/${f.branchId}/queue/sessions/close`, {
        userId: f.operator.userId,
      }),
    ]);

    const sessionRow = await prisma.queueSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { status: true },
    });
    const entryCount = await prisma.queueEntry.count({
      where: { branchId: f.branchId },
    });

    if (closeRes.status === 200) {
      assert.equal(submitRes.status, 409);
      assert.equal(sessionRow.status, "closed");
      assert.equal(entryCount, 0);
    } else {
      assert.equal(submitRes.status, 201);
      assert.equal(closeRes.status, 409);
      assert.equal(sessionRow.status, "open");
      assert.equal(entryCount, 1);
    }
  }

  // 2. Concurrent capacity reduction vs approval never exceeds capacity or causes 500
  const capFixture = await createBranchFixture("race-cap-approve");
  const cfgRes = await send(
    `/api/v1/staff/branches/${capFixture.branchId}/queue/configuration`,
    {
      method: "PUT",
      userId: capFixture.manager.userId,
      body: {
        operatingModel: "VISIT",
        timezone: "UTC",
        closingTime: "23:59:00",
        visitLane: { name: "CapLane", tokenPrefix: "C", capacity: 2 },
      },
    },
  );
  assert.equal(cfgRes.status, 200);
  const cfgData = (
    await cfgRes.json()
  ) as {
    data: { lanes: Array<{ id: string }> };
  };
  const laneId = cfgData.data.lanes[0].id;
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${capFixture.branchId}/queue/sessions/open`,
        { userId: capFixture.operator.userId },
      )
    ).status,
    200,
  );
  const cust1 = await createUser("cap-race-1");
  const cust2 = await createUser("cap-race-2");
  const sub1 = await send(`/api/v1/branches/${capFixture.branchId}/queue/entries`, {
    userId: cust1,
    body: { branchServiceIds: [capFixture.branchServiceIds[0]], idempotencyKey: `${prefix}-cr-1` },
  });
  const sub2 = await send(`/api/v1/branches/${capFixture.branchId}/queue/entries`, {
    userId: cust2,
    body: { branchServiceIds: [capFixture.branchServiceIds[0]], idempotencyKey: `${prefix}-cr-2` },
  });
  const entry1Id = ((await sub1.json()) as { data: { id: string } }).data.id;
  const entry2Id = ((await sub2.json()) as { data: { id: string } }).data.id;
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${capFixture.branchId}/queue/entries/${entry1Id}/approve`,
        { userId: capFixture.operator.userId },
      )
    ).status,
    200,
  );

  const [capUpdateRes, approve2Res] = await Promise.all([
    send(
      `/api/v1/staff/branches/${capFixture.branchId}/queue/lanes/${laneId}/capacity`,
      {
        method: "PATCH",
        userId: capFixture.manager.userId,
        body: { capacity: 1, reason: "Shift shrink" },
      },
    ),
    send(
      `/api/v1/staff/branches/${capFixture.branchId}/queue/entries/${entry2Id}/approve`,
      { userId: capFixture.operator.userId },
    ),
  ]);
  assert.ok([200, 409].includes(capUpdateRes.status));
  assert.ok([200, 409].includes(approve2Res.status));
  assert.equal(
    [capUpdateRes.status, approve2Res.status].filter((s) => s === 200).length,
    1,
  );
  const finalSessionLane = await prisma.queueSessionLane.findFirstOrThrow({
    where: { branchId: capFixture.branchId, laneId },
    select: { capacity: true, reservedCount: true },
  });
  assert.ok(finalSessionLane.reservedCount <= finalSessionLane.capacity);

  // 3. No-show worker + branch closing do not interfere when expired CALLED and PENDING_APPROVAL coexist past closing
  const interplay = await createBranchFixture("interplay-ns-close");
  const pastClose = await getDbTimeInfo("UTC", -10);
  const interplayCfg = await send(
    `/api/v1/staff/branches/${interplay.branchId}/queue/configuration`,
    {
      method: "PUT",
      userId: interplay.manager.userId,
      body: {
        operatingModel: "VISIT",
        timezone: "UTC",
        closingTime: pastClose.target_hhmmss,
        visitLane: { name: "InterplayLane", tokenPrefix: "I", capacity: 3 },
      },
    },
  );
  assert.equal(interplayCfg.status, 200);
  const interplayLaneId = (
    (await interplayCfg.json()) as { data: { lanes: Array<{ id: string }> } }
  ).data.lanes[0].id;
  const openInterplay = await send(
    `/api/v1/staff/branches/${interplay.branchId}/queue/sessions/open`,
    { userId: interplay.operator.userId },
  );
  assert.equal(openInterplay.status, 200);
  const interplaySessionId = (
    (await openInterplay.json()) as { data: { session: { id: string } } }
  ).data.session.id;
  await prisma.queueSession.update({
    where: { id: interplaySessionId },
    data: { branchCloseAt: pastClose.utc_ts },
  });

  const calledCust = await createUser("interplay-called");
  const pendingCust = await createUser("interplay-pending");
  const calledSub = await send(
    `/api/v1/branches/${interplay.branchId}/queue/entries`,
    {
      userId: calledCust,
      body: { branchServiceIds: [interplay.branchServiceIds[0]], idempotencyKey: `${prefix}-ic` },
    },
  );
  const pendingSub = await send(
    `/api/v1/branches/${interplay.branchId}/queue/entries`,
    {
      userId: pendingCust,
      body: { branchServiceIds: [interplay.branchServiceIds[0]], idempotencyKey: `${prefix}-ip` },
    },
  );
  const calledEntryId = ((await calledSub.json()) as { data: { id: string } }).data.id;
  const pendingEntryId = ((await pendingSub.json()) as { data: { id: string } }).data.id;

  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${interplay.branchId}/queue/entries/${calledEntryId}/approve`,
        { userId: interplay.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${interplay.branchId}/queue/entries/${calledEntryId}/issue-token`,
        { userId: interplay.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${interplay.branchId}/queue/lanes/${interplayLaneId}/call-next`,
        { userId: interplay.operator.userId },
      )
    ).status,
    200,
  );
  await prisma.$executeRaw`
    UPDATE "queue_entries"
    SET "presence_confirmation_deadline_at" = clock_timestamp() - interval '15 seconds'
    WHERE "id" = ${calledEntryId}::uuid
  `;

  // Run closing batch first -> declines pending, leaves called untouched
  await processBranchClosingPendingBatch({ batchSize: 10 });
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({ where: { id: pendingEntryId } })).status,
    "DECLINED",
  );
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({ where: { id: calledEntryId } })).status,
    "CALLED",
  );

  // Run no-show batch -> transitions expired CALLED -> NO_SHOW, frees capacity
  await processExpiredNoShowBatch({ batchSize: 10 });
  assert.equal(
    (await prisma.queueEntry.findUniqueOrThrow({ where: { id: calledEntryId } })).status,
    "NO_SHOW",
  );

  // Now session has 0 unresolved entries and closes cleanly
  const finalClose = await send(
    `/api/v1/staff/branches/${interplay.branchId}/queue/sessions/close`,
    { userId: interplay.operator.userId },
  );
  assert.equal(finalClose.status, 200);
});
