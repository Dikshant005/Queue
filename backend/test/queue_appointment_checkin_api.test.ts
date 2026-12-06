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
  process.env.QUEUE_APPOINTMENT_CHECKIN_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_APPOINTMENT_CHECKIN_TEST_DATABASE_URL or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The appointment check-in test database URL must point to a dedicated test database",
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
  laneIds: string[];
  sessionId: string;
  sessionLaneIds: string[];
  operator: StaffFixture;
  manager: StaffFixture;
  owner: { userId: string };
};

const prefix = `queue-appt-${randomUUID()}`;
const fixtures: QueueFixture[] = [];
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

const getDbUtcNow = async (): Promise<Date> => {
  const rows = await prisma.$queryRaw<Array<{ utc_now: Date }>>`
    SELECT (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now
  `;
  return rows[0].utc_now;
};

const createFixture = async (
  label: string,
  options: {
    operatingModel?: "VISIT" | "TASK";
    serviceCount?: number;
    capacity?: number;
    timezone?: string;
    earlyCheckInMinutes?: number;
    lateGraceMinutes?: number;
    sessionStatus?: "open" | "stopping_incoming" | "closed";
    paused?: boolean;
  } = {},
): Promise<QueueFixture> => {
  const now = await getDbUtcNow();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const businessId = randomUUID();
  const branchId = randomUUID();
  const sessionId = randomUUID();
  const operatingModel = options.operatingModel ?? "VISIT";
  const capacity = options.capacity ?? 10;
  const serviceCount = options.serviceCount ?? (operatingModel === "TASK" ? 2 : 2);
  const timezone = options.timezone ?? "America/New_York";

  await prisma.business.create({
    data: { id: businessId, name: `${prefix}-${label}-biz`, status: "active" },
  });
  await prisma.branch.create({
    data: {
      id: branchId,
      businessId,
      name: `${prefix}-${label}-branch`,
      address: "400 Appointment Ave",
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
        price: "50.00",
        durationMinutes: 30,
        queueEnabled: true,
        appointmentEnabled: true,
        isActive: true,
      },
    });
    branchServiceIds.push(branchServiceId);
  }

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId,
      operatingModel,
      timezone,
      closingTime: new Date("1970-01-01T22:00:00.000Z"),
      appointmentEarlyCheckInMinutes: options.earlyCheckInMinutes ?? 15,
      appointmentLateGraceMinutes: options.lateGraceMinutes ?? 10,
    },
  });

  const laneIds: string[] = [];
  const sessionLaneIds: string[] = [];
  if (operatingModel === "VISIT") {
    const laneId = randomUUID();
    laneIds.push(laneId);
    await prisma.queueLane.create({
      data: {
        id: laneId,
        branchId,
        kind: "VISIT",
        branchServiceId: null,
        name: `${prefix}-${label}-visit-lane`,
        capacity,
        tokenPrefix: "V",
      },
    });
  } else {
    for (let index = 0; index < branchServiceIds.length; index += 1) {
      const laneId = randomUUID();
      laneIds.push(laneId);
      await prisma.queueLane.create({
        data: {
          id: laneId,
          branchId,
          kind: "TASK",
          branchServiceId: branchServiceIds[index],
          name: `${prefix}-${label}-task-lane-${index + 1}`,
          capacity,
          tokenPrefix: index === 0 ? "T" : "U",
        },
      });
    }
  }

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

  for (let index = 0; index < laneIds.length; index += 1) {
    const sessionLaneId = randomUUID();
    sessionLaneIds.push(sessionLaneId);
    await prisma.queueSessionLane.create({
      data: {
        id: sessionLaneId,
        sessionId,
        laneId: laneIds[index],
        branchId,
        capacity,
        tokenPrefix:
          operatingModel === "VISIT" ? "V" : index === 0 ? "T" : "U",
        isPaused: false,
      },
    });
  }

  const targetSessionStatus = options.sessionStatus ?? "open";
  if (targetSessionStatus !== "closed") {
    await prisma.queueSession.update({
      where: { id: sessionId },
      data: {
        status: targetSessionStatus,
        openedAt: now,
        ...(targetSessionStatus === "stopping_incoming"
          ? { stoppedIncomingAt: now }
          : {}),
      },
    });
  }
  if (options.paused) {
    for (const sessionLaneId of sessionLaneIds) {
      await prisma.queueSessionLane.update({
        where: { id: sessionLaneId },
        data: { isPaused: true },
      });
    }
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
    laneIds,
    sessionId,
    sessionLaneIds,
    operator,
    manager,
    owner,
  };
  fixtures.push(fixture);
  businessIds.push(businessId);
  branchIds.push(branchId);
  return fixture;
};

const createAppointment = async (
  fixture: QueueFixture,
  label: string,
  options: {
    scheduledStartOffsetMinutes?: number;
    status?: string;
    branchServiceIds?: string[];
    servicePrice?: string;
    durationMinutes?: number;
  } = {},
) => {
  const dbNow = await getDbUtcNow();
  const offsetMs = (options.scheduledStartOffsetMinutes ?? 0) * 60_000;
  const scheduledStart = new Date(dbNow.getTime() + offsetMs);
  const scheduledEnd = new Date(scheduledStart.getTime() + 60 * 60_000);
  const customerId = await createUser(`${label}-appt-cust`);
  const selectedBranchServiceIds =
    options.branchServiceIds ?? fixture.branchServiceIds;

  const appointment = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-${label}-${randomUUID().slice(0, 8)}`,
      scheduledStart,
      scheduledEnd,
      status: options.status ?? "confirmed",
      appointmentServices: {
        create: selectedBranchServiceIds.map((branchServiceId) => ({
          branchServiceId,
          price: options.servicePrice ?? "42.50",
          durationMinutes: options.durationMinutes ?? 25,
        })),
      },
    },
    select: {
      id: true,
      userId: true,
      status: true,
      checkedInAt: true,
      appointmentServices: {
        orderBy: { branchServiceId: "asc" },
        select: { id: true, branchServiceId: true },
      },
    },
  });
  appointmentIds.push(appointment.id);
  return appointment;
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

const checkInPath = (
  branchId: string,
  appointmentId: string,
  appointmentServiceId: string,
) =>
  `/api/v1/staff/branches/${branchId}/appointments/${appointmentId}/services/${appointmentServiceId}/check-in`;

const withAuditFailureTrigger = async (
  action: "CREATED" | "TOKEN_ALLOCATED",
  run: () => Promise<void>,
) => {
  const token = randomUUID().replace(/-/g, "");
  const fnName = `fail_audit_${action.toLowerCase()}_${token}`;
  const triggerName = `trg_${fnName}`;
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION "${fnName}"() RETURNS trigger AS $$
    BEGIN
      IF NEW."action" = '${action}' THEN
        RAISE EXCEPTION 'injected appointment check-in audit failure';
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
    const entryIds = entries.map((entry) => entry.id);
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
  }
  if (appointmentIds.length) {
    await prisma.appointment.deleteMany({
      where: { id: { in: appointmentIds } },
    });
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
      where: { id: { in: fixtures.flatMap(({ laneIds }) => laneIds) } },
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

test("booking leaves queue empty, then VISIT check-in creates independent APPOINTMENT_SERVICE entries with tokens and capacity reservation", async () => {
  const visitFixture = await createFixture("visit", {
    operatingModel: "VISIT",
    serviceCount: 2,
    capacity: 5,
    timezone: "America/New_York",
  });
  const grantedOperator = await createStaff(visitFixture, "op-granted", {
    roles: [QueueStaffRole.QUEUE_OPERATOR],
    overrides: [
      { permission: QueuePermission.CHECK_IN_APPOINTMENTS, granted: true },
    ],
  });

  const appointment = await createAppointment(visitFixture, "visit-appt", {
    scheduledStartOffsetMinutes: 0,
    servicePrice: "37.75",
    durationMinutes: 40,
  });
  // Creating an appointment must NOT create queue entries, tokens, or capacity reservation
  assert.equal(
    await prisma.queueEntry.count({
      where: { branchId: visitFixture.branchId },
    }),
    0,
  );
  assert.equal(
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: visitFixture.sessionLaneIds[0] },
      select: { reservedCount: true },
    }).then((row) => row.reservedCount),
    0,
  );

  // Check in service 1 only
  const [svc1, svc2] = appointment.appointmentServices;
  const res1 = await send(
    checkInPath(visitFixture.branchId, appointment.id, svc1.id),
    { userId: grantedOperator.userId },
  );
  assert.equal(res1.status, 200);
  const body1 = await responseBody<{
    data: {
      appointment: { id: string; status: string };
      appointmentService: { id: string; branchServiceId: string };
      entry: {
        id: string;
        entryType: string;
        status: string;
        capacityReserved: boolean;
        waitingSequence: number;
        queuePosition: number;
        service: { price: number; durationMinutes: number };
      };
      token: { id: string; number: number; display: string; status: string };
      lane: { reservedCount: number };
    };
  }>(res1);
  assert.equal(body1.data.appointment.id, appointment.id);
  assert.equal(body1.data.appointment.status, "confirmed");
  assert.equal(body1.data.appointmentService.id, svc1.id);
  assert.equal(body1.data.entry.entryType, "APPOINTMENT_SERVICE");
  assert.equal(body1.data.entry.status, "WAITING");
  assert.equal(body1.data.entry.capacityReserved, true);
  assert.equal(body1.data.entry.waitingSequence, 1);
  assert.equal(body1.data.entry.queuePosition, 1);
  assert.equal(body1.data.entry.service.price, 37.75);
  assert.equal(body1.data.entry.service.durationMinutes, 40);
  assert.equal(body1.data.token.number, 1);
  assert.equal(body1.data.token.display, "V1");
  assert.equal(body1.data.token.status, "waiting");
  assert.equal(body1.data.lane.reservedCount, 1);

  // Service 2 remains unchecked-in until explicitly checked in
  assert.equal(
    await prisma.queueEntry.count({ where: { appointmentServiceId: svc2.id } }),
    0,
  );

  const events1 = await prisma.queueEntryEvent.findMany({
    where: { queueEntryId: body1.data.entry.id },
    orderBy: { createdAt: "asc" },
  });
  assert.deepEqual(
    events1.map((event) => ({
      action: event.action,
      previousStatus: event.previousStatus,
      newStatus: event.newStatus,
      actorType: event.actorType,
      actorStaffId: event.actorStaffId,
    })),
    [
      {
        action: "CREATED",
        previousStatus: null,
        newStatus: "WAITING",
        actorType: "BRANCH_STAFF",
        actorStaffId: grantedOperator.branchStaffId,
      },
      {
        action: "TOKEN_ALLOCATED",
        previousStatus: "WAITING",
        newStatus: "WAITING",
        actorType: "BRANCH_STAFF",
        actorStaffId: grantedOperator.branchStaffId,
      },
    ],
  );

  // Check in service 2 on same VISIT lane via owner -> creates independent 2nd entry & token
  const res2 = await send(
    checkInPath(visitFixture.branchId, appointment.id, svc2.id),
    { userId: visitFixture.owner.userId },
  );
  assert.equal(res2.status, 200);
  const body2 = await responseBody<{
    data: {
      entry: { id: string; waitingSequence: number; entryType: string };
      token: { number: number; display: string };
      lane: { reservedCount: number };
    };
  }>(res2);
  assert.notEqual(body2.data.entry.id, body1.data.entry.id);
  assert.equal(body2.data.entry.entryType, "APPOINTMENT_SERVICE");
  assert.equal(body2.data.entry.waitingSequence, 2);
  assert.equal(body2.data.token.number, 2);
  assert.equal(body2.data.token.display, "V2");
  assert.equal(body2.data.lane.reservedCount, 2);
});

test("TASK-mode check-in routes each service to its matching TASK lane alongside customer walk-in submissions", async () => {
  const taskFixture = await createFixture("task", {
    operatingModel: "TASK",
    serviceCount: 2,
    capacity: 4,
    timezone: "Asia/Tokyo",
  });

  // Walk-in customer submits pending entry for service 0 & approves WITHOUT issuing token yet
  const walkInCustomer = await createUser("walkin");
  const walkInSubmit = await send(
    `/api/v1/branches/${taskFixture.branchId}/queue/entries`,
    {
      userId: walkInCustomer,
      body: {
        branchServiceIds: [taskFixture.branchServiceIds[0]],
        idempotencyKey: `${prefix}-walkin-${randomUUID()}`,
      },
    },
  );
  assert.equal(walkInSubmit.status, 201);
  const walkInId = (
    await responseBody<{ data: { id: string } }>(walkInSubmit)
  ).data.id;
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${taskFixture.branchId}/queue/entries/${walkInId}/approve`,
        { userId: taskFixture.operator.userId },
      )
    ).status,
    200,
  );

  const appt = await createAppointment(taskFixture, "task-appt");
  const svc0 = appt.appointmentServices.find(
    (item) => item.branchServiceId === taskFixture.branchServiceIds[0],
  )!;
  const svc1 = appt.appointmentServices.find(
    (item) => item.branchServiceId === taskFixture.branchServiceIds[1],
  )!;

  // Service 0 checks into lane 0 (reserved becomes 2 alongside approved walk-in)
  const check0 = await send(
    checkInPath(taskFixture.branchId, appt.id, svc0.id),
    { userId: taskFixture.manager.userId },
  );
  assert.equal(check0.status, 200);
  const b0 = await responseBody<{
    data: {
      lane: { id: string; kind: string; reservedCount: number };
      token: { display: string };
    };
  }>(check0);
  assert.equal(b0.data.lane.id, taskFixture.laneIds[0]);
  assert.equal(b0.data.lane.kind, "TASK");
  assert.equal(b0.data.lane.reservedCount, 2);
  assert.equal(b0.data.token.display, "T1");

  // Service 1 checks into lane 1
  const check1 = await send(
    checkInPath(taskFixture.branchId, appt.id, svc1.id),
    { userId: taskFixture.manager.userId },
  );
  assert.equal(check1.status, 200);
  const b1 = await responseBody<{
    data: {
      lane: { id: string; reservedCount: number };
      token: { display: string };
    };
  }>(check1);
  assert.equal(b1.data.lane.id, taskFixture.laneIds[1]);
  assert.equal(b1.data.lane.reservedCount, 1);
  assert.equal(b1.data.token.display, "U1");
});

test("enforces early check-in and late grace windows using branch config without mutating late appointments", async () => {
  const fixture = await createFixture("window", {
    operatingModel: "VISIT",
    serviceCount: 1,
    capacity: 5,
    timezone: "Europe/London",
    earlyCheckInMinutes: 15,
    lateGraceMinutes: 10,
  });

  // Too early: 25 min in the future (> 15m early window)
  const tooEarlyAppt = await createAppointment(fixture, "too-early", {
    scheduledStartOffsetMinutes: 25,
  });
  const earlyRes = await send(
    checkInPath(
      fixture.branchId,
      tooEarlyAppt.id,
      tooEarlyAppt.appointmentServices[0].id,
    ),
    { userId: fixture.manager.userId },
  );
  assert.equal(earlyRes.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(earlyRes)).status,
    "CHECK_IN_TOO_EARLY",
  );
  assert.equal(
    await prisma.queueEntry.count({ where: { branchId: fixture.branchId } }),
    0,
  );

  // Within early window: 10 min in future (<= 15m early window)
  const validEarlyAppt = await createAppointment(fixture, "valid-early", {
    scheduledStartOffsetMinutes: 10,
  });
  const validEarlyRes = await send(
    checkInPath(
      fixture.branchId,
      validEarlyAppt.id,
      validEarlyAppt.appointmentServices[0].id,
    ),
    { userId: fixture.manager.userId },
  );
  assert.equal(validEarlyRes.status, 200);

  // Within late grace window: 5 min in past (<= 10m grace)
  const validLateAppt = await createAppointment(fixture, "valid-late", {
    scheduledStartOffsetMinutes: -5,
  });
  const validLateRes = await send(
    checkInPath(
      fixture.branchId,
      validLateAppt.id,
      validLateAppt.appointmentServices[0].id,
    ),
    { userId: fixture.manager.userId },
  );
  assert.equal(validLateRes.status, 200);

  // Past late grace period: 15 min in past (> 10m grace) -> rejected and NOT marked missed
  const expiredAppt = await createAppointment(fixture, "expired-late", {
    scheduledStartOffsetMinutes: -15,
  });
  const expiredRes = await send(
    checkInPath(
      fixture.branchId,
      expiredAppt.id,
      expiredAppt.appointmentServices[0].id,
    ),
    { userId: fixture.manager.userId },
  );
  assert.equal(expiredRes.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(expiredRes)).status,
    "CHECK_IN_WINDOW_EXPIRED",
  );
  const unchangedExpired = await prisma.appointment.findUniqueOrThrow({
    where: { id: expiredAppt.id },
    select: { status: true, checkedInAt: true },
  });
  assert.equal(unchangedExpired.status, "confirmed");
  assert.equal(unchangedExpired.checkedInAt, null);
  assert.equal(
    await prisma.queueEntry.count({
      where: { appointmentServiceId: expiredAppt.appointmentServices[0].id },
    }),
    0,
  );
});

test("prevents sequential and concurrent duplicate check-ins while returning existing entry metadata", async () => {
  const fixture = await createFixture("dup", {
    operatingModel: "VISIT",
    serviceCount: 1,
    capacity: 5,
    timezone: "UTC",
  });
  const appt = await createAppointment(fixture, "dup-appt");
  const svcId = appt.appointmentServices[0].id;

  const [r1, r2] = await Promise.all([
    send(checkInPath(fixture.branchId, appt.id, svcId), {
      userId: fixture.manager.userId,
    }),
    send(checkInPath(fixture.branchId, appt.id, svcId), {
      userId: fixture.owner.userId,
    }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const conflictRes = r1.status === 409 ? r1 : r2;
  const conflictBody = await responseBody<{
    status: string;
    data: { entry: { id: string }; token: { display: string } };
  }>(conflictRes);
  assert.equal(conflictBody.status, "ALREADY_CHECKED_IN");
  assert.equal(conflictBody.data.token.display, "V1");

  // Sequential third check-in also returns 409 with the same existing entry
  const r3 = await send(checkInPath(fixture.branchId, appt.id, svcId), {
    userId: fixture.manager.userId,
  });
  assert.equal(r3.status, 409);
  const r3Body = await responseBody<{
    status: string;
    data: { entry: { id: string }; token: { display: string } };
  }>(r3);
  assert.equal(r3Body.data.entry.id, conflictBody.data.entry.id);
  assert.equal(
    await prisma.queueEntry.count({ where: { appointmentServiceId: svcId } }),
    1,
  );
  assert.equal(
    (
      await prisma.queueSessionLane.findUniqueOrThrow({
        where: { id: fixture.sessionLaneIds[0] },
        select: { reservedCount: true, lastTokenNumber: true },
      })
    ).reservedCount,
    1,
  );
});

test("rejects full capacity, paused lanes, missing/closed sessions, wrong branch, unauthorized actors, and body tampering", async () => {
  const openFull = await createFixture("full", {
    serviceCount: 1,
    capacity: 1,
  });
  const paused = await createFixture("paused", {
    serviceCount: 1,
    capacity: 2,
    paused: true,
  });
  const closedSession = await createFixture("closed", {
    serviceCount: 1,
    capacity: 2,
    sessionStatus: "closed",
  });
  const staffNoPerm = await createStaff(openFull, "svc-staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
  });

  const apptFull1 = await createAppointment(openFull, "full-1");
  const apptFull2 = await createAppointment(openFull, "full-2");
  const apptPaused = await createAppointment(paused, "paused");
  const apptClosed = await createAppointment(closedSession, "closed");

  // Fill lane to 1/1
  assert.equal(
    (
      await send(
        checkInPath(
          openFull.branchId,
          apptFull1.id,
          apptFull1.appointmentServices[0].id,
        ),
        { userId: openFull.manager.userId },
      )
    ).status,
    200,
  );

  // Full lane rejects 2nd check-in without partial writes
  const fullRes = await send(
    checkInPath(
      openFull.branchId,
      apptFull2.id,
      apptFull2.appointmentServices[0].id,
    ),
    { userId: openFull.manager.userId },
  );
  assert.equal(fullRes.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(fullRes)).status,
    "LANE_FULL",
  );
  assert.equal(
    await prisma.queueEntry.count({
      where: { appointmentServiceId: apptFull2.appointmentServices[0].id },
    }),
    0,
  );
  assert.deepEqual(
    await prisma.queueSessionLane.findUniqueOrThrow({
      where: { id: openFull.sessionLaneIds[0] },
      select: { reservedCount: true, lastTokenNumber: true },
    }),
    { reservedCount: 1, lastTokenNumber: 1 },
  );
  assert.equal(
    await prisma.queueToken.count({
      where: { queueSessionId: openFull.sessionId },
    }),
    1,
  );

  // Paused lane rejects check-in
  const pausedRes = await send(
    checkInPath(
      paused.branchId,
      apptPaused.id,
      apptPaused.appointmentServices[0].id,
    ),
    { userId: paused.manager.userId },
  );
  assert.equal(pausedRes.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(pausedRes)).status,
    "QUEUE_LANE_PAUSED",
  );
  assert.equal(
    await prisma.queueEntry.count({ where: { branchId: paused.branchId } }),
    0,
  );

  // Closed / missing active session rejects check-in
  const closedRes = await send(
    checkInPath(
      closedSession.branchId,
      apptClosed.id,
      apptClosed.appointmentServices[0].id,
    ),
    { userId: closedSession.manager.userId },
  );
  assert.equal(closedRes.status, 409);
  assert.equal(
    (await responseBody<{ status: string }>(closedRes)).status,
    "NO_ACTIVE_SESSION",
  );

  // Authorization & client tampering checks
  assert.equal(
    (
      await send(
        checkInPath(
          openFull.branchId,
          apptFull2.id,
          apptFull2.appointmentServices[0].id,
        ),
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await send(
        checkInPath(
          openFull.branchId,
          apptFull2.id,
          apptFull2.appointmentServices[0].id,
        ),
        { userId: apptFull2.userId },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await send(
        checkInPath(
          openFull.branchId,
          apptFull2.id,
          apptFull2.appointmentServices[0].id,
        ),
        { userId: openFull.operator.userId },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await send(
        checkInPath(
          openFull.branchId,
          apptFull2.id,
          apptFull2.appointmentServices[0].id,
        ),
        { userId: staffNoPerm.userId },
      )
    ).status,
    403,
  );
  // Client cannot override price/customerId/tokenNumber via request body
  assert.equal(
    (
      await send(
        checkInPath(
          openFull.branchId,
          apptFull2.id,
          apptFull2.appointmentServices[0].id,
        ),
        {
          userId: openFull.manager.userId,
          body: { price: 1, customerId: apptFull1.userId },
        },
      )
    ).status,
    400,
  );
  // Cross-branch lookup fails cleanly
  assert.equal(
    (
      await send(
        checkInPath(
          paused.branchId,
          apptFull2.id,
          apptFull2.appointmentServices[0].id,
        ),
        { userId: paused.manager.userId },
      )
    ).status,
    404,
  );
});

test("audit failure rolls back entire check-in and queue execution/cancellation does not mutate appointment lifecycle", async () => {
  const fixture = await createFixture("rollback-and-indep", {
    operatingModel: "VISIT",
    serviceCount: 2,
    capacity: 5,
    timezone: "UTC",
  });
  const serviceStaff = await createStaff(fixture, "exec-staff", {
    roles: [QueueStaffRole.SERVICE_STAFF],
    qualifiedBranchServiceIds: fixture.branchServiceIds,
  });
  const appt = await createAppointment(fixture, "indep-appt");
  const [svc1, svc2] = appt.appointmentServices;

  // Failure on CREATED or TOKEN_ALLOCATED rolls back everything
  for (const action of ["CREATED", "TOKEN_ALLOCATED"] as const) {
    await withAuditFailureTrigger(action, async () => {
      const failRes = await send(
        checkInPath(fixture.branchId, appt.id, svc1.id),
        { userId: fixture.manager.userId },
      );
      assert.equal(failRes.status, 500);
    });
    assert.equal(
      await prisma.queueEntry.count({ where: { branchId: fixture.branchId } }),
      0,
    );
    assert.equal(
      await prisma.queueToken.count({
        where: { queueSessionId: fixture.sessionId },
      }),
      0,
    );
    assert.deepEqual(
      await prisma.queueSessionLane.findUniqueOrThrow({
        where: { id: fixture.sessionLaneIds[0] },
        select: {
          reservedCount: true,
          lastWaitingSequence: true,
          lastTokenNumber: true,
        },
      }),
      { reservedCount: 0, lastWaitingSequence: 0, lastTokenNumber: 0 },
    );
  }

  // Now check in both services and drive svc1 -> COMPLETED and svc2 -> CANCELLED
  const res1 = await send(checkInPath(fixture.branchId, appt.id, svc1.id), {
    userId: fixture.manager.userId,
  });
  assert.equal(res1.status, 200);
  const entry1Id = (
    await responseBody<{ data: { entry: { id: string } } }>(res1)
  ).data.entry.id;

  const res2 = await send(checkInPath(fixture.branchId, appt.id, svc2.id), {
    userId: fixture.manager.userId,
  });
  assert.equal(res2.status, 200);
  const entry2Id = (
    await responseBody<{ data: { entry: { id: string } } }>(res2)
  ).data.entry.id;

  // Drive entry1 through full execution: call -> presence -> assign -> start -> complete
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${fixture.branchId}/queue/lanes/${fixture.laneIds[0]}/call-next`,
        { userId: fixture.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entry1Id}/confirm-presence`,
        { userId: fixture.operator.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entry1Id}/assign`,
        {
          userId: fixture.manager.userId,
          body: { staffId: serviceStaff.branchStaffId },
        },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entry1Id}/start-service`,
        { userId: serviceStaff.userId },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entry1Id}/complete`,
        { userId: serviceStaff.userId },
      )
    ).status,
    200,
  );

  // Cancel entry2 as staff
  assert.equal(
    (
      await send(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entry2Id}/cancel`,
        {
          userId: fixture.manager.userId,
          body: { reason: "Customer departed early" },
        },
      )
    ).status,
    200,
  );

  // Appointment remains confirmed and unchecked/uncompleted/uncancelled independently
  const finalAppt = await prisma.appointment.findUniqueOrThrow({
    where: { id: appt.id },
    select: { status: true, checkedInAt: true, cancelledAt: true },
  });
  assert.deepEqual(finalAppt, {
    status: "confirmed",
    checkedInAt: null,
    cancelledAt: null,
  });
  assert.equal(
    (
      await prisma.queueSessionLane.findUniqueOrThrow({
        where: { id: fixture.sessionLaneIds[0] },
        select: { reservedCount: true },
      })
    ).reservedCount,
    0,
  );
});
