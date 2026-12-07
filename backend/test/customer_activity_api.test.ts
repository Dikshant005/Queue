import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  QueueEntryAction,
  QueueEntryStatus,
  QueueEntryType,
  QueueLaneKind,
  QueueStaffRole,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.ACTIVITY_TEST_DATABASE_URL ??
  process.env.STAFF_APPOINTMENTS_TEST_DATABASE_URL ??
  process.env.APPOINTMENT_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set ACTIVITY_TEST_DATABASE_URL, STAFF_APPOINTMENTS_TEST_DATABASE_URL, APPOINTMENT_TEST_DATABASE_URL, or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The activity test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

const prefix = `activity-api-${randomUUID()}`;
const userIds: string[] = [];
const businessIds: string[] = [];
const branchIds: string[] = [];
const serviceIds: string[] = [];
const appointmentIds: string[] = [];
const sessionIds: string[] = [];
const laneIds: string[] = [];
const accessTokens = new Map<string, string>();
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const createUser = async (label: string) => {
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix}-${label}`,
      phone: `${prefix}-${label}-${randomUUID().slice(0, 8)}`,
      status: "active",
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

const apiRequest = async <T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    userId?: string;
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

const createActivityFixture = async (label: string) => {
  const ownerId = await createUser(`${label}-owner`);
  const business = await prisma.business.create({
    data: {
      name: `${prefix}-${label}-biz`,
      status: "active",
    },
    select: { id: true },
  });
  businessIds.push(business.id);
  await prisma.businessOwnership.create({
    data: { businessId: business.id, userId: ownerId },
  });

  const branch = await prisma.branch.create({
    data: {
      businessId: business.id,
      name: `${prefix}-${label}-branch`,
      address: "500 Activity Blvd",
      city: "Testville",
      latitude: "28.6139000",
      longitude: "77.2090000",
      phone: "+919999933333",
      isActive: true,
    },
    select: { id: true },
  });
  branchIds.push(branch.id);

  await prisma.branchAppointmentConfiguration.create({
    data: {
      branchId: branch.id,
      acceptsAppointments: true,
      timezone: "Asia/Kolkata",
      slotIntervalMinutes: 15,
      bufferMinutes: 0,
      bookingCutoffMinutes: 0,
      cancellationCutoffMinutes: 0,
      reschedulingCutoffMinutes: 0,
      maxAdvanceBookingDays: 30,
    },
  });

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: branch.id,
      operatingModel: "VISIT",
      timezone: "Asia/Kolkata",
      closingTime: new Date("1970-01-01T23:59:00.000Z"),
      appointmentEarlyCheckInMinutes: 60,
      appointmentLateGraceMinutes: 60,
    },
  });

  for (let dow = 0; dow < 7; dow += 1) {
    await prisma.branchOperatingHours.create({
      data: {
        branchId: branch.id,
        dayOfWeek: dow,
        startTime: new Date("1970-01-01T00:00:00.000Z"),
        endTime: new Date("1970-01-01T23:45:00.000Z"),
        isClosed: false,
      },
    });
  }

  const svc = await prisma.service.create({
    data: {
      businessId: business.id,
      name: "Original Cut",
    },
    select: { id: true },
  });
  serviceIds.push(svc.id);

  const branchService = await prisma.branchService.create({
    data: {
      branchId: branch.id,
      serviceId: svc.id,
      price: "320.00",
      durationMinutes: 45,
      isActive: true,
      appointmentEnabled: true,
      queueEnabled: true,
    },
    select: { id: true },
  });

  const staffUserId = await createUser(`${label}-staff`);
  const member = await prisma.businessMember.create({
    data: { businessId: business.id, userId: staffUserId, role: "staff" },
    select: { id: true },
  });
  const staff = await prisma.branchStaff.create({
    data: { branchId: branch.id, memberId: member.id, status: "active" },
    select: { id: true },
  });
  await prisma.branchStaffRole.create({
    data: { branchStaffId: staff.id, role: QueueStaffRole.BRANCH_MANAGER },
  });
  await prisma.staffService.create({
    data: { branchStaffId: staff.id, branchServiceId: branchService.id },
  });
  for (let dow = 0; dow < 7; dow += 1) {
    await prisma.staffSchedule.create({
      data: {
        branchStaffId: staff.id,
        dayOfWeek: dow,
        startTime: new Date("1970-01-01T00:00:00.000Z"),
        endTime: new Date("1970-01-01T23:45:00.000Z"),
        isAvailable: true,
      },
    });
  }

  const lane = await prisma.queueLane.create({
    data: {
      branchId: branch.id,
      kind: QueueLaneKind.VISIT,
      branchServiceId: null,
      name: "Main Visit Lane",
      capacity: 20,
      tokenPrefix: "V",
      isActive: true,
    },
    select: { id: true },
  });
  laneIds.push(lane.id);

  const session = await prisma.queueSession.create({
    data: {
      branchId: branch.id,
      sessionDate: new Date("2026-12-07T00:00:00.000Z"),
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 12 * 3_600_000),
      status: "closed",
    },
    select: { id: true },
  });
  sessionIds.push(session.id);

  const sessionLane = await prisma.queueSessionLane.create({
    data: {
      sessionId: session.id,
      laneId: lane.id,
      branchId: branch.id,
      capacity: 20,
      tokenPrefix: "V",
      isPaused: false,
    },
    select: { id: true },
  });

  await prisma.queueSession.update({
    where: { id: session.id },
    data: { status: "open", openedAt: new Date() },
  });

  return {
    ownerId,
    businessId: business.id,
    branchId: branch.id,
    serviceId: svc.id,
    branchServiceId: branchService.id,
    staffUserId,
    staffId: staff.id,
    laneId: lane.id,
    sessionId: session.id,
    sessionLaneId: sessionLane.id,
  };
};

before(async () => {
  server = app.listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server!.close((error) => (error ? reject(error) : resolve()));
    });
  }

  await prisma.queueTokenEvent.deleteMany({
    where: { queueToken: { queueSessionId: { in: sessionIds } } },
  });
  await prisma.queueToken.deleteMany({
    where: { queueSessionId: { in: sessionIds } },
  });
  await prisma.queueEntryEvent.deleteMany({
    where: { queueEntry: { branchId: { in: branchIds } } },
  });
  await prisma.queueEntryService.deleteMany({
    where: { queueEntry: { branchId: { in: branchIds } } },
  });
  await prisma.queueEntry.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.appointmentEvent.deleteMany({
    where: {
      OR: [
        { appointmentId: { in: appointmentIds } },
        { appointment: { branchId: { in: branchIds } } },
      ],
    },
  });
  await prisma.appointmentService.deleteMany({
    where: { appointment: { branchId: { in: branchIds } } },
  });
  await prisma.appointment.deleteMany({
    where: {
      OR: [{ id: { in: appointmentIds } }, { branchId: { in: branchIds } }],
    },
  });
  await prisma.branchOperatingHours.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.branchAppointmentConfiguration.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.staffSchedule.deleteMany({
    where: { branchStaff: { branchId: { in: branchIds } } },
  });
  await prisma.staffService.deleteMany({
    where: { branchStaff: { branchId: { in: branchIds } } },
  });
  await prisma.branchStaffRole.deleteMany({
    where: { branchStaff: { branchId: { in: branchIds } } },
  });
  await prisma.branchStaff.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  if (sessionIds.length > 0) {
    await prisma.queueSession.updateMany({
      where: { id: { in: sessionIds } },
      data: { status: "closed" },
    });
  }
  await prisma.queueSessionLane.deleteMany({
    where: { sessionId: { in: sessionIds } },
  });
  await prisma.queueSession.deleteMany({
    where: { id: { in: sessionIds } },
  });
  await prisma.queueLane.deleteMany({
    where: { id: { in: laneIds } },
  });
  await prisma.queueBranchConfiguration.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.branchService.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.service.deleteMany({
    where: { id: { in: serviceIds } },
  });
  await prisma.businessMember.deleteMany({
    where: { businessId: { in: businessIds } },
  });
  await prisma.businessOwnership.deleteMany({
    where: { businessId: { in: businessIds } },
  });
  await prisma.branch.deleteMany({
    where: { id: { in: branchIds } },
  });
  await prisma.business.deleteMany({
    where: { id: { in: businessIds } },
  });
  await prisma.user.deleteMany({
    where: { id: { in: userIds } },
  });

  await prisma.$disconnect();
});

test("activity authentication, empty feed, and query/id parameter validation", async () => {
  const customerId = await createUser("empty-cust");

  assert.equal(
    (await apiRequest<{ status: string }>("/api/v1/activity")).status,
    401,
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/activity/queue:${randomUUID()}`,
      )
    ).status,
    401,
  );

  const emptyRes = await apiRequest<{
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
  }>("/api/v1/activity", { userId: customerId });
  assert.equal(emptyRes.status, 200);
  assert.deepEqual(emptyRes.body.data, {
    items: [],
    pagination: {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
      hasNext: false,
    },
  });

  for (const badPath of [
    "/api/v1/activity?page=0",
    "/api/v1/activity?limit=100",
    "/api/v1/activity?type=OTHER",
    "/api/v1/activity?status=BOGUS",
    "/api/v1/activity?fromDate=2026-12-10&toDate=2026-12-09",
    "/api/v1/activity?extra=1",
    "/api/v1/activity/not-prefixed-uuid",
    `/api/v1/activity/other:${randomUUID()}`,
  ]) {
    const res = await apiRequest<{ status: string }>(badPath, {
      userId: customerId,
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.status, "VALIDATION_ERROR");
  }
});

test("unified queue and appointment activity feed, deduplication, sanitized event timelines, snapshot preservation, and detail/ownership", async () => {
  const fixture = await createActivityFixture("unified");
  const customerId = await createUser("unified-cust");
  const otherCustomerId = await createUser("unified-other");

  // 1. Declined Queue Request (at T0 = 2026-12-01T10:00:00Z) with internal declineNote (must stay hidden)
  const t0 = new Date("2026-12-01T10:00:00.000Z");
  const t0Declined = new Date("2026-12-01T10:05:00.000Z");
  const declinedEntry = await prisma.queueEntry.create({
    data: {
      branchId: fixture.branchId,
      customerId,
      queueLaneId: fixture.laneId,
      sessionLaneId: fixture.sessionLaneId,
      entryType: QueueEntryType.CUSTOMER_TASK,
      status: QueueEntryStatus.DECLINED,
      declinedAt: t0Declined,
      declinedByStaffId: fixture.staffId,
      declineReason: "Counter closed",
      declineNote: "INTERNAL_STAFF_ONLY_NOTE_DO_NOT_LEAK",
      createdAt: t0,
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
          serviceNameSnapshot: "Original Cut",
          servicePriceSnapshot: "320.00",
          durationMinutesSnapshot: 45,
          serviceOrder: 0,
        },
      },
      events: {
        create: [
          {
            previousStatus: null,
            newStatus: QueueEntryStatus.PENDING_APPROVAL,
            action: QueueEntryAction.CREATED,
            actorType: "OTHER_USER",
            actorUserId: customerId,
            createdAt: t0,
          },
          {
            previousStatus: QueueEntryStatus.PENDING_APPROVAL,
            newStatus: QueueEntryStatus.DECLINED,
            action: QueueEntryAction.DECLINED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            reason: "Counter closed",
            createdAt: t0Declined,
          },
        ],
      },
    },
    select: { id: true },
  });

  // 2. Completed Queue Visit (latest event at T1 = 2026-12-02T12:30:00Z) with multiple lifecycle events + internal ASSIGNED event
  const t1Created = new Date("2026-12-02T11:00:00.000Z");
  const t1Completed = new Date("2026-12-02T12:30:00.000Z");
  const completedEntry = await prisma.queueEntry.create({
    data: {
      branchId: fixture.branchId,
      customerId,
      queueLaneId: fixture.laneId,
      sessionLaneId: fixture.sessionLaneId,
      entryType: QueueEntryType.CUSTOMER_VISIT,
      status: QueueEntryStatus.COMPLETED,
      waitingSequence: 1,
      queuePositionSequence: 1,
      approvedAt: new Date("2026-12-02T11:02:00.000Z"),
      approvedByStaffId: fixture.staffId,
      calledAt: new Date("2026-12-02T11:10:00.000Z"),
      presenceConfirmedAt: new Date("2026-12-02T11:12:00.000Z"),
      assignedStaffId: fixture.staffId,
      assignedAt: new Date("2026-12-02T11:15:00.000Z"),
      serviceStartedAt: new Date("2026-12-02T11:20:00.000Z"),
      completedAt: t1Completed,
      createdAt: t1Created,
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
          serviceNameSnapshot: "Original Cut",
          servicePriceSnapshot: "320.00",
          durationMinutesSnapshot: 45,
          serviceOrder: 0,
        },
      },
      events: {
        create: [
          {
            previousStatus: null,
            newStatus: QueueEntryStatus.PENDING_APPROVAL,
            action: QueueEntryAction.CREATED,
            actorType: "OTHER_USER",
            actorUserId: customerId,
            createdAt: t1Created,
          },
          {
            previousStatus: QueueEntryStatus.PENDING_APPROVAL,
            newStatus: QueueEntryStatus.WAITING,
            action: QueueEntryAction.APPROVED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            createdAt: new Date("2026-12-02T11:02:00.000Z"),
          },
          {
            previousStatus: QueueEntryStatus.WAITING,
            newStatus: QueueEntryStatus.WAITING,
            action: QueueEntryAction.TOKEN_ALLOCATED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            createdAt: new Date("2026-12-02T11:03:00.000Z"),
          },
          {
            previousStatus: QueueEntryStatus.WAITING,
            newStatus: QueueEntryStatus.CALLED,
            action: QueueEntryAction.CALLED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            createdAt: new Date("2026-12-02T11:10:00.000Z"),
          },
          {
            previousStatus: QueueEntryStatus.CALLED,
            newStatus: QueueEntryStatus.READY_FOR_SERVICE,
            action: QueueEntryAction.PRESENCE_CONFIRMED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            createdAt: new Date("2026-12-02T11:12:00.000Z"),
          },
          {
            previousStatus: QueueEntryStatus.READY_FOR_SERVICE,
            newStatus: QueueEntryStatus.READY_FOR_SERVICE,
            action: QueueEntryAction.ASSIGNED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            createdAt: new Date("2026-12-02T11:15:00.000Z"),
          },
          {
            previousStatus: QueueEntryStatus.READY_FOR_SERVICE,
            newStatus: QueueEntryStatus.IN_SERVICE,
            action: QueueEntryAction.SERVICE_STARTED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            createdAt: new Date("2026-12-02T11:20:00.000Z"),
          },
          {
            previousStatus: QueueEntryStatus.IN_SERVICE,
            newStatus: QueueEntryStatus.COMPLETED,
            action: QueueEntryAction.COMPLETED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            createdAt: t1Completed,
          },
        ],
      },
    },
    select: { id: true },
  });

  await prisma.queueToken.create({
    data: {
      queueSessionId: fixture.sessionId,
      userId: customerId,
      sessionLaneId: fixture.sessionLaneId,
      queueEntryId: completedEntry.id,
      tokenNumber: 1,
      tokenLetter: "V",
      tokenDisplay: "V-001",
      status: "completed",
      joinedAt: t1Created,
      calledAt: new Date("2026-12-02T11:10:00.000Z"),
      completedAt: t1Completed,
    },
  });

  // 3. Appointment booked -> rescheduled -> cancelled (latest event at T2 = 2026-12-03T15:00:00Z) with internal staff metadata
  const t2Booked = new Date("2026-12-03T09:00:00.000Z");
  const t2Rescheduled = new Date("2026-12-03T12:00:00.000Z");
  const t2Cancelled = new Date("2026-12-03T15:00:00.000Z");
  const cancelledAppt = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-appt-1`,
      scheduledStart: new Date("2026-12-10T10:00:00.000Z"),
      scheduledEnd: new Date("2026-12-10T10:45:00.000Z"),
      totalPrice: "320.00",
      totalDurationMinutes: 45,
      status: "cancelled",
      cancellationReason: "Schedule conflict",
      cancelledAt: t2Cancelled,
      createdAt: t2Booked,
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceId,
          serviceNameSnapshot: "Original Cut",
          price: "320.00",
          durationMinutes: 45,
          serviceOrder: 0,
          scheduledStart: new Date("2026-12-10T10:00:00.000Z"),
          scheduledEnd: new Date("2026-12-10T10:45:00.000Z"),
          assignedStaffId: fixture.staffId,
        },
      },
      appointmentEvents: {
        create: [
          {
            eventType: "BOOKED",
            previousStatus: null,
            newStatus: "confirmed",
            actorType: "CUSTOMER",
            actorUserId: customerId,
            metadata: { scheduledStart: "2026-12-10T09:00:00.000Z" },
            createdAt: t2Booked,
          },
          {
            eventType: "RESCHEDULED",
            previousStatus: "confirmed",
            newStatus: "confirmed",
            actorType: "CUSTOMER",
            actorUserId: customerId,
            metadata: {
              newScheduledStart: "2026-12-10T10:00:00.000Z",
              newScheduledEnd: "2026-12-10T10:45:00.000Z",
            },
            createdAt: t2Rescheduled,
          },
          {
            eventType: "CANCELLED",
            previousStatus: "confirmed",
            newStatus: "cancelled",
            actorType: "BRANCH_STAFF",
            actorUserId: fixture.staffUserId,
            reason: "Schedule conflict",
            metadata: {
              actorStaffId: fixture.staffId,
              notes: "SECRET_INTERNAL_NOTES_DO_NOT_LEAK",
            },
            createdAt: t2Cancelled,
          },
        ],
      },
    },
    select: { id: true },
  });
  appointmentIds.push(cancelledAppt.id);

  // 4. Other customer's appointment (must be completely isolated)
  const otherAppt = await prisma.appointment.create({
    data: {
      userId: otherCustomerId,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-other-appt`,
      scheduledStart: new Date("2026-12-11T10:00:00.000Z"),
      scheduledEnd: new Date("2026-12-11T10:45:00.000Z"),
      totalPrice: "320.00",
      totalDurationMinutes: 45,
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceId,
          serviceNameSnapshot: "Original Cut",
          price: "320.00",
          durationMinutes: 45,
          serviceOrder: 0,
          scheduledStart: new Date("2026-12-11T10:00:00.000Z"),
          scheduledEnd: new Date("2026-12-11T10:45:00.000Z"),
          assignedStaffId: fixture.staffId,
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(otherAppt.id);

  // Mutate underlying live catalog price & name to verify historical snapshots stay intact!
  await prisma.service.update({
    where: { id: fixture.serviceId },
    data: { name: "Renamed Live Service" },
  });
  await prisma.branchService.update({
    where: { id: fixture.branchServiceId },
    data: { price: "999.00", durationMinutes: 90 },
  });

  // Verify unified list: newest first, exactly 3 items (no duplicates across multiple events!)
  const listRes = await apiRequest<{
    data: {
      items: Array<{
        activityId: string;
        activityType: string;
        sourceEntity: { kind: string; id: string };
        latestStatus: string;
        services: Array<{ name: string; price: number; durationMinutes: number }>;
        queue: { token: { tokenDisplay: string } | null; reason: string | null } | null;
        events: Array<{ action: string; reason: string | null; scheduledStart?: string | null }>;
      }>;
      pagination: { total: number };
    };
  }>("/api/v1/activity", { userId: customerId });

  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data.pagination.total, 3);
  assert.deepEqual(
    listRes.body.data.items.map((item) => item.activityId),
    [
      `appointment:${cancelledAppt.id}`,
      `queue:${completedEntry.id}`,
      `queue:${declinedEntry.id}`,
    ],
  );

  // Verify snapshot preservation and no staff leak across entire serialized payload
  const rawJson = JSON.stringify(listRes.body.data);
  assert.ok(!rawJson.includes("Renamed Live Service"));
  assert.ok(!rawJson.includes("999"));
  assert.ok(!rawJson.includes("INTERNAL_STAFF_ONLY_NOTE_DO_NOT_LEAK"));
  assert.ok(!rawJson.includes("SECRET_INTERNAL_NOTES_DO_NOT_LEAK"));
  assert.ok(!rawJson.includes(fixture.staffId));
  assert.ok(!rawJson.includes(fixture.staffUserId));

  const [apptItem, completedItem, declinedItem] = listRes.body.data.items;
  assert.equal(apptItem.activityType, "APPOINTMENT");
  assert.equal(apptItem.latestStatus, "cancelled");
  assert.equal(apptItem.services[0].name, "Original Cut");
  assert.equal(apptItem.services[0].price, 320);
  assert.deepEqual(
    apptItem.events.map((e) => e.action),
    ["BOOKED", "RESCHEDULED", "CANCELLED"],
  );
  assert.equal(apptItem.events[1].scheduledStart, "2026-12-10T10:00:00.000Z");

  assert.equal(completedItem.activityType, "QUEUE");
  assert.equal(completedItem.latestStatus, "COMPLETED");
  assert.equal(completedItem.queue?.token?.tokenDisplay, "V-001");
  assert.deepEqual(
    completedItem.events.map((e) => e.action),
    [
      "CREATED",
      "APPROVED",
      "TOKEN_ALLOCATED",
      "CALLED",
      "PRESENCE_CONFIRMED",
      "SERVICE_STARTED",
      "COMPLETED",
    ],
  );
  assert.ok(!completedItem.events.some((e) => e.action === "ASSIGNED"));

  assert.equal(declinedItem.latestStatus, "DECLINED");
  assert.equal(declinedItem.queue?.reason, "Counter closed");

  // Type, status, and date boundary filters
  const apptOnlyRes = await apiRequest<{
    data: { items: Array<{ activityId: string }>; pagination: { total: number } };
  }>("/api/v1/activity?type=APPOINTMENT", { userId: customerId });
  assert.equal(apptOnlyRes.body.data.pagination.total, 1);
  assert.equal(
    apptOnlyRes.body.data.items[0].activityId,
    `appointment:${cancelledAppt.id}`,
  );

  const cancelledFilterRes = await apiRequest<{
    data: { items: Array<{ activityId: string }> };
  }>("/api/v1/activity?status=cancelled", { userId: customerId });
  assert.deepEqual(
    cancelledFilterRes.body.data.items.map((i) => i.activityId),
    [`appointment:${cancelledAppt.id}`],
  );

  const completedFilterRes = await apiRequest<{
    data: { items: Array<{ activityId: string }> };
  }>("/api/v1/activity?status=COMPLETED", { userId: customerId });
  assert.deepEqual(
    completedFilterRes.body.data.items.map((i) => i.activityId),
    [`queue:${completedEntry.id}`],
  );

  const dateWindowRes = await apiRequest<{
    data: { items: Array<{ activityId: string }> };
  }>("/api/v1/activity?fromDate=2026-12-02&toDate=2026-12-02", {
    userId: customerId,
  });
  assert.deepEqual(
    dateWindowRes.body.data.items.map((i) => i.activityId),
    [`queue:${completedEntry.id}`],
  );

  // Activity details for QUEUE & APPOINTMENT + cross-customer 404 isolation
  const queueDetailRes = await apiRequest<{
    data: {
      activityId: string;
      events: unknown[];
      detail: { id: string; token: { tokenDisplay: string } };
    };
  }>(`/api/v1/activity/queue:${completedEntry.id}`, { userId: customerId });
  assert.equal(queueDetailRes.status, 200);
  assert.equal(queueDetailRes.body.data.detail.id, completedEntry.id);
  assert.equal(queueDetailRes.body.data.detail.token.tokenDisplay, "V-001");
  assert.ok(queueDetailRes.body.data.events.length === 7);

  const apptDetailRes = await apiRequest<{
    data: {
      activityId: string;
      events: unknown[];
      detail: { id: string; bookingNumber: string };
    };
  }>(`/api/v1/activity/appointment:${cancelledAppt.id}`, { userId: customerId });
  assert.equal(apptDetailRes.status, 200);
  assert.equal(apptDetailRes.body.data.detail.id, cancelledAppt.id);
  assert.equal(
    apptDetailRes.body.data.detail.bookingNumber,
    `${prefix}-appt-1`,
  );

  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/activity/appointment:${otherAppt.id}`,
        { userId: customerId },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/activity/queue:${completedEntry.id}`,
        { userId: otherCustomerId },
      )
    ).status,
    404,
  );
});

test("deterministic pagination tie-breaking across identical timestamps", async () => {
  const fixture = await createActivityFixture("tiebreak");
  const customerId = await createUser("tiebreak-cust");
  const sameTs = new Date("2026-12-05T10:00:00.000Z");

  // Create 2 appointments and 2 queue entries with identical created_at and event created_at
  for (let i = 0; i < 2; i += 1) {
    const appt = await prisma.appointment.create({
      data: {
        userId: customerId,
        branchId: fixture.branchId,
        bookingNumber: `${prefix}-tie-appt-${i}`,
        scheduledStart: new Date(`2026-12-1${i + 2}T10:00:00.000Z`),
        scheduledEnd: new Date(`2026-12-1${i + 2}T10:45:00.000Z`),
        totalPrice: "320.00",
        totalDurationMinutes: 45,
        status: "confirmed",
        createdAt: sameTs,
        appointmentServices: {
          create: {
            branchServiceId: fixture.branchServiceId,
            serviceNameSnapshot: "Original Cut",
            price: "320.00",
            durationMinutes: 45,
            serviceOrder: 0,
            scheduledStart: new Date(`2026-12-1${i + 2}T10:00:00.000Z`),
            scheduledEnd: new Date(`2026-12-1${i + 2}T10:45:00.000Z`),
            assignedStaffId: fixture.staffId,
          },
        },
        appointmentEvents: {
          create: {
            eventType: "BOOKED",
            previousStatus: null,
            newStatus: "confirmed",
            actorType: "CUSTOMER",
            actorUserId: customerId,
            createdAt: sameTs,
          },
        },
      },
      select: { id: true },
    });
    appointmentIds.push(appt.id);

    await prisma.queueEntry.create({
      data: {
        branchId: fixture.branchId,
        customerId,
        queueLaneId: fixture.laneId,
        sessionLaneId: fixture.sessionLaneId,
        entryType: QueueEntryType.CUSTOMER_VISIT,
        status: QueueEntryStatus.COMPLETED,
        completedAt: sameTs,
        createdAt: sameTs,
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
            serviceNameSnapshot: "Original Cut",
            servicePriceSnapshot: "320.00",
            durationMinutesSnapshot: 45,
            serviceOrder: 0,
          },
        },
        events: {
          create: {
            previousStatus: null,
            newStatus: QueueEntryStatus.COMPLETED,
            action: QueueEntryAction.COMPLETED,
            actorType: "BRANCH_STAFF",
            actorStaffId: fixture.staffId,
            createdAt: sameTs,
          },
        },
      },
    });
  }

  const p1 = await apiRequest<{
    data: {
      items: Array<{ activityId: string }>;
      pagination: { total: number; totalPages: number; hasNext: boolean };
    };
  }>("/api/v1/activity?page=1&limit=2", { userId: customerId });
  const p2 = await apiRequest<{
    data: {
      items: Array<{ activityId: string }>;
      pagination: { total: number; totalPages: number; hasNext: boolean };
    };
  }>("/api/v1/activity?page=2&limit=2", { userId: customerId });

  assert.equal(p1.status, 200);
  assert.equal(p2.status, 200);
  assert.equal(p1.body.data.pagination.total, 4);
  assert.equal(p1.body.data.pagination.totalPages, 2);
  assert.equal(p1.body.data.pagination.hasNext, true);
  assert.equal(p2.body.data.pagination.hasNext, false);

  const combined = [
    ...p1.body.data.items.map((i) => i.activityId),
    ...p2.body.data.items.map((i) => i.activityId),
  ];
  assert.equal(combined.length, 4);
  assert.equal(new Set(combined).size, 4);
});
