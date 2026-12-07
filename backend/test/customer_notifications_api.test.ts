import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  QueueEntryStatus,
  QueueEntryType,
  QueueLaneKind,
  QueueStaffRole,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.NOTIFICATIONS_TEST_DATABASE_URL ??
  process.env.ACTIVITY_TEST_DATABASE_URL ??
  process.env.APPOINTMENT_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set NOTIFICATIONS_TEST_DATABASE_URL, ACTIVITY_TEST_DATABASE_URL, APPOINTMENT_TEST_DATABASE_URL, or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The notifications test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");
const { enqueueNotificationInTx } = await import(
  "../src/services/notification_service.js"
);
const { processNotificationOutboxBatch } = await import(
  "../src/services/notification_delivery_service.js"
);
const { createNotificationWorker } = await import(
  "../src/workers/notification_worker.js"
);
const { processExpiredNoShowEntry } = await import(
  "../src/services/queue_no_show_service.js"
);

const prefix = `notif-api-${randomUUID()}`;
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

const getDbClockInfo = async (timezone: string, offsetDays: number) => {
  const rows = await prisma.$queryRaw<
    Array<{
      utc_now: Date;
      target_date: string;
      day_of_week: number;
    }>
  >`
    SELECT
      (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now,
      ((((clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date + ${offsetDays}::int))::text AS target_date,
      EXTRACT(
        DOW FROM (((clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date + ${offsetDays}::int)
      )::int AS day_of_week
  `;
  return rows[0];
};

const createFullBranchFixture = async (label: string) => {
  const ownerId = await createUser(`${label}-owner`);
  const business = await prisma.business.create({
    data: { name: `${prefix}-${label}-biz`, status: "active" },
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
      address: "10 Notification Ln",
      city: "Testville",
      latitude: "28.6139000",
      longitude: "77.2090000",
      phone: "+919999944444",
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
    data: { businessId: business.id, name: "Notif Svc" },
    select: { id: true },
  });
  serviceIds.push(svc.id);

  const bs = await prisma.branchService.create({
    data: {
      branchId: branch.id,
      serviceId: svc.id,
      price: "150.00",
      durationMinutes: 30,
      isActive: true,
      appointmentEnabled: true,
      queueEnabled: true,
    },
    select: { id: true },
  });

  const managerUserId = await createUser(`${label}-mgr`);
  const mgrMember = await prisma.businessMember.create({
    data: { businessId: business.id, userId: managerUserId, role: "staff" },
    select: { id: true },
  });
  const mgrStaff = await prisma.branchStaff.create({
    data: { branchId: branch.id, memberId: mgrMember.id, status: "active" },
    select: { id: true },
  });
  await prisma.branchStaffRole.create({
    data: { branchStaffId: mgrStaff.id, role: QueueStaffRole.BRANCH_MANAGER },
  });
  await prisma.staffService.create({
    data: { branchStaffId: mgrStaff.id, branchServiceId: bs.id },
  });
  for (let dow = 0; dow < 7; dow += 1) {
    await prisma.staffSchedule.create({
      data: {
        branchStaffId: mgrStaff.id,
        dayOfWeek: dow,
        startTime: new Date("1970-01-01T00:00:00.000Z"),
        endTime: new Date("1970-01-01T23:45:00.000Z"),
        isAvailable: true,
      },
    });
  }

  const clock = await getDbClockInfo("Asia/Kolkata", 0);
  const lane = await prisma.queueLane.create({
    data: {
      branchId: branch.id,
      kind: QueueLaneKind.VISIT,
      branchServiceId: null,
      name: "Visit Lane",
      capacity: 15,
      tokenPrefix: "V",
      isActive: true,
    },
    select: { id: true },
  });
  laneIds.push(lane.id);

  const session = await prisma.queueSession.create({
    data: {
      branchId: branch.id,
      sessionDate: new Date(`${clock.target_date}T00:00:00.000Z`),
      startsAt: new Date(clock.utc_now.getTime() - 60_000),
      endsAt: new Date(clock.utc_now.getTime() + 12 * 3_600_000),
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
      capacity: 15,
      tokenPrefix: "V",
      isPaused: false,
    },
    select: { id: true },
  });

  await prisma.queueSession.update({
    where: { id: session.id },
    data: { status: "open", openedAt: clock.utc_now },
  });

  return {
    ownerId,
    businessId: business.id,
    branchId: branch.id,
    branchServiceId: bs.id,
    managerUserId,
    managerStaffId: mgrStaff.id,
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

  await prisma.notificationOutbox.deleteMany({
    where: { notification: { userId: { in: userIds } } },
  });
  await prisma.notification.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.notificationPreference.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.userDevice.deleteMany({
    where: { userId: { in: userIds } },
  });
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

test("customer notification inbox pagination, filters, unread count, idempotent read, read-all, and cross-customer isolation", async () => {
  const custA = await createUser("inbox-a");
  const custB = await createUser("inbox-b");

  assert.equal((await apiRequest("/api/v1/notifications")).status, 401);
  assert.equal(
    (await apiRequest("/api/v1/notifications/unread-count")).status,
    401,
  );

  // Seed 3 notifications for custA and 1 for custB
  const createdIds: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const res = await prisma.$transaction((tx) =>
      enqueueNotificationInTx(tx, {
        userId: custA,
        category: i === 1 ? "APPOINTMENT" : "QUEUE",
        eventType: i === 1 ? "APPOINTMENT_BOOKED" : "QUEUE_TOKEN_ISSUED",
        title: `Title ${i}`,
        message: `Message ${i}`,
        idempotencyKey: `${prefix}-seed-${i}`,
      }),
    );
    createdIds.push(res.notificationId);
  }
  const bRes = await prisma.$transaction((tx) =>
    enqueueNotificationInTx(tx, {
      userId: custB,
      category: "QUEUE",
      eventType: "QUEUE_REQUEST_APPROVED",
      title: "CustB Title",
      message: "CustB Message",
      idempotencyKey: `${prefix}-seed-b`,
    }),
  );

  // Pagination & newest-first ordering
  const p1 = await apiRequest<{
    data: {
      items: Array<{ id: string; isRead: boolean }>;
      unreadCount: number;
      pagination: { total: number; totalPages: number; hasNext: boolean };
    };
  }>("/api/v1/notifications?page=1&limit=2", { userId: custA });
  assert.equal(p1.status, 200);
  assert.equal(p1.body.data.unreadCount, 3);
  assert.equal(p1.body.data.pagination.total, 3);
  assert.equal(p1.body.data.pagination.totalPages, 2);
  assert.equal(p1.body.data.pagination.hasNext, true);
  assert.deepEqual(
    p1.body.data.items.map((n) => n.id),
    [createdIds[2], createdIds[1]],
  );

  const unreadCountRes = await apiRequest<{ data: { unreadCount: number } }>(
    "/api/v1/notifications/unread-count",
    { userId: custA },
  );
  assert.equal(unreadCountRes.body.data.unreadCount, 3);

  // Category filter
  const apptOnly = await apiRequest<{
    data: { items: Array<{ id: string; category: string }>; unreadCount: number };
  }>("/api/v1/notifications?category=APPOINTMENT", { userId: custA });
  assert.equal(apptOnly.body.data.items.length, 1);
  assert.equal(apptOnly.body.data.items[0].id, createdIds[1]);
  assert.equal(apptOnly.body.data.unreadCount, 3);

  // Mark-one-read + idempotency + cross-customer 404
  const mark1 = await apiRequest<{
    data: { id: string; isRead: boolean; readAt: string };
  }>(`/api/v1/notifications/${createdIds[1]}/read`, {
    method: "PATCH",
    userId: custA,
  });
  assert.equal(mark1.status, 200);
  assert.equal(mark1.body.data.isRead, true);

  const mark1Retry = await apiRequest<{
    data: { id: string; isRead: boolean; readAt: string };
  }>(`/api/v1/notifications/${createdIds[1]}/read`, {
    method: "PATCH",
    userId: custA,
  });
  assert.equal(mark1Retry.status, 200);
  assert.equal(mark1Retry.body.data.readAt, mark1.body.data.readAt);

  const crossRead = await apiRequest<{ status: string }>(
    `/api/v1/notifications/${bRes.notificationId}/read`,
    { method: "PATCH", userId: custA },
  );
  assert.equal(crossRead.status, 404);
  assert.equal(crossRead.body.status, "NOTIFICATION_NOT_FOUND");

  // Unread-only filter
  const unreadOnly = await apiRequest<{
    data: { items: Array<{ id: string }>; unreadCount: number };
  }>("/api/v1/notifications?unreadOnly=true", { userId: custA });
  assert.equal(unreadOnly.body.data.unreadCount, 2);
  assert.deepEqual(
    unreadOnly.body.data.items.map((n) => n.id),
    [createdIds[2], createdIds[0]],
  );

  // Mark-all-read only affects custA, preserving custB's unread notification
  const markAll = await apiRequest<{ data: { updatedCount: number } }>(
    "/api/v1/notifications/read-all",
    { method: "PATCH", userId: custA },
  );
  assert.equal(markAll.status, 200);
  assert.equal(markAll.body.data.updatedCount, 2);

  assert.equal(
    (
      await apiRequest<{ data: { unreadCount: number } }>(
        "/api/v1/notifications/unread-count",
        { userId: custA },
      )
    ).body.data.unreadCount,
    0,
  );
  assert.equal(
    (
      await apiRequest<{ data: { unreadCount: number } }>(
        "/api/v1/notifications/unread-count",
        { userId: custB },
      )
    ).body.data.unreadCount,
    1,
  );
});

test("queue and appointment lifecycle events create idempotent notifications, suppress staff-only events/notes, and roll back cleanly", async () => {
  const fixture = await createFullBranchFixture("lifecycle");
  const cust = await createUser("lifecycle-cust");

  // 1. Queue lifecycle: submit -> approve -> issue-token -> call-next -> skip -> call-next -> confirm-presence -> assign (no notif!) -> start -> complete
  const submitRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/queue/entries`,
    {
      method: "POST",
      userId: cust,
      body: {
        branchServiceIds: [fixture.branchServiceId],
        idempotencyKey: `${prefix}-q1`,
      },
    },
  );
  assert.equal(submitRes.status, 201);
  const entryId = submitRes.body.data.id;

  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/approve`,
        { method: "POST", userId: fixture.managerUserId, body: {} },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/issue-token`,
        { method: "POST", userId: fixture.managerUserId, body: {} },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/lanes/${fixture.laneId}/call-next`,
        { method: "POST", userId: fixture.managerUserId, body: {} },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/skip`,
        { method: "POST", userId: fixture.managerUserId, body: {} },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/lanes/${fixture.laneId}/call-next`,
        { method: "POST", userId: fixture.managerUserId, body: {} },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/confirm-presence`,
        { method: "POST", userId: fixture.managerUserId, body: {} },
      )
    ).status,
    200,
  );
  // Staff assignment MUST NOT generate any customer notification
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/assign`,
        {
          method: "POST",
          userId: fixture.managerUserId,
          body: { staffId: fixture.managerStaffId },
        },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/start-service`,
        { method: "POST", userId: fixture.managerUserId, body: {} },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/complete`,
        { method: "POST", userId: fixture.managerUserId, body: {} },
      )
    ).status,
    200,
  );

  // 2. Queue decline, customer cancel + idempotent retry, and worker no-show
  const submit2 = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/queue/entries`,
    {
      method: "POST",
      userId: cust,
      body: {
        branchServiceIds: [fixture.branchServiceId],
        idempotencyKey: `${prefix}-q2`,
      },
    },
  );
  assert.equal(submit2.status, 201);
  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${submit2.body.data.id}/decline`,
    {
      method: "POST",
      userId: fixture.managerUserId,
      body: { reason: "Full today" },
    },
  );

  const submit3 = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/queue/entries`,
    {
      method: "POST",
      userId: cust,
      body: {
        branchServiceIds: [fixture.branchServiceId],
        idempotencyKey: `${prefix}-q3`,
      },
    },
  );
  assert.equal(submit3.status, 201);
  await apiRequest(
    `/api/v1/queue/entries/${submit3.body.data.id}/cancel`,
    { method: "POST", userId: cust, body: { reason: "Busy" } },
  );
  // Replay customer cancel must NOT create a duplicate QUEUE_ENTRY_CANCELLED notification
  await apiRequest(
    `/api/v1/queue/entries/${submit3.body.data.id}/cancel`,
    { method: "POST", userId: cust, body: { reason: "Busy" } },
  );

  // Seed expired CALLED queue entry & trigger no-show processor
  const expiredEntry = await prisma.queueEntry.create({
    data: {
      branchId: fixture.branchId,
      customerId: cust,
      queueLaneId: fixture.laneId,
      sessionLaneId: fixture.sessionLaneId,
      entryType: QueueEntryType.CUSTOMER_VISIT,
      status: QueueEntryStatus.CALLED,
      capacityReserved: true,
      waitingSequence: 99,
      queuePositionSequence: 99,
      approvedAt: new Date(Date.now() - 120_000),
      calledAt: new Date(Date.now() - 120_000),
      presenceConfirmationDeadlineAt: new Date(Date.now() - 10_000),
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
          serviceNameSnapshot: "Notif Svc",
          servicePriceSnapshot: "150.00",
          durationMinutesSnapshot: 30,
          serviceOrder: 0,
        },
      },
    },
    select: { id: true },
  });
  await prisma.queueSessionLane.update({
    where: { id: fixture.sessionLaneId },
    data: { reservedCount: { increment: 1 } },
  });
  await prisma.queueToken.create({
    data: {
      queueSessionId: fixture.sessionId,
      userId: cust,
      sessionLaneId: fixture.sessionLaneId,
      queueEntryId: expiredEntry.id,
      tokenNumber: 99,
      tokenLetter: "V",
      tokenDisplay: "V99",
      status: "called",
    },
  });
  const noShowOutcome = await processExpiredNoShowEntry(
    expiredEntry.id,
    fixture.branchId,
  );
  assert.equal(noShowOutcome.status, "MARKED_NO_SHOW");

  // 3. Appointment lifecycle: book (+ idempotent replay) -> reschedule -> staff cancel; second appointment -> complete; third -> no-show
  const day2 = await getDbClockInfo("Asia/Kolkata", 2);
  const idemKey = `${prefix}-book-idem`;
  const book1 = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: cust,
      body: {
        branchServiceIds: [fixture.branchServiceId],
        scheduledStart: `${day2.target_date}T10:00:00+05:30`,
        idempotencyKey: idemKey,
      },
    },
  );
  assert.equal(book1.status, 201);
  appointmentIds.push(book1.body.data.id);

  const bookReplay = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: cust,
      body: {
        branchServiceIds: [fixture.branchServiceId],
        scheduledStart: `${day2.target_date}T10:00:00+05:30`,
        idempotencyKey: idemKey,
      },
    },
  );
  assert.equal(bookReplay.status, 200);

  await apiRequest(`/api/v1/appointments/${book1.body.data.id}/reschedule`, {
    method: "POST",
    userId: cust,
    body: { scheduledStart: `${day2.target_date}T11:00:00+05:30` },
  });
  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${book1.body.data.id}/cancel`,
    {
      method: "POST",
      userId: fixture.managerUserId,
      body: { reason: "Staff unavailable", notes: "INTERNAL_NOTE" },
    },
  );

  const book2 = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: cust,
      body: {
        branchServiceIds: [fixture.branchServiceId],
        scheduledStart: `${day2.target_date}T13:00:00+05:30`,
      },
    },
  );
  appointmentIds.push(book2.body.data.id);
  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${book2.body.data.id}/complete`,
    { method: "POST", userId: fixture.managerUserId, body: {} },
  );

  const nowRows = await prisma.$queryRaw<Array<{ utc_now: Date }>>`
    SELECT (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now
  `;
  const pastStart = new Date(nowRows[0].utc_now.getTime() - 90 * 60_000);
  const pastAppt = await prisma.appointment.create({
    data: {
      userId: cust,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-past-ns`,
      scheduledStart: pastStart,
      scheduledEnd: new Date(pastStart.getTime() + 30 * 60_000),
      totalPrice: "150.00",
      totalDurationMinutes: 30,
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceId,
          serviceNameSnapshot: "Notif Svc",
          price: "150.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: pastStart,
          scheduledEnd: new Date(pastStart.getTime() + 30 * 60_000),
          assignedStaffId: fixture.managerStaffId,
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(pastAppt.id);
  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${pastAppt.id}/no-show`,
    { method: "POST", userId: fixture.managerUserId, body: {} },
  );

  // Check notifications in customer inbox
  const inbox = await apiRequest<{
    data: { items: Array<{ eventType: string; message: string }> };
  }>("/api/v1/notifications?limit=50", { userId: cust });
  assert.equal(inbox.status, 200);
  const events = inbox.body.data.items.map((i) => i.eventType);

  for (const expectedEvent of [
    "QUEUE_REQUEST_APPROVED",
    "QUEUE_TOKEN_ISSUED",
    "QUEUE_TOKEN_CALLED",
    "QUEUE_TOKEN_SKIPPED",
    "QUEUE_PRESENCE_CONFIRMED",
    "QUEUE_SERVICE_STARTED",
    "QUEUE_SERVICE_COMPLETED",
    "QUEUE_REQUEST_DECLINED",
    "QUEUE_ENTRY_CANCELLED",
    "QUEUE_NO_SHOW",
    "APPOINTMENT_BOOKED",
    "APPOINTMENT_RESCHEDULED",
    "APPOINTMENT_CANCELLED",
    "APPOINTMENT_COMPLETED",
    "APPOINTMENT_NO_SHOW",
  ]) {
    assert.ok(events.includes(expectedEvent), `Missing ${expectedEvent}`);
  }
  // Twice called (initial + after skip) -> 2 QUEUE_TOKEN_CALLED notifications
  assert.equal(
    events.filter((e) => e === "QUEUE_TOKEN_CALLED").length,
    2,
  );
  // Cancel replay and book replay did NOT create duplicates
  assert.equal(
    events.filter((e) => e === "QUEUE_ENTRY_CANCELLED").length,
    1,
  );
  assert.equal(
    events.filter((e) => e === "APPOINTMENT_BOOKED").length,
    2, // book1 (replayed) + book2
  );
  // Staff assignment never leaked; internal note never leaked
  const rawPayload = JSON.stringify(inbox.body.data);
  assert.ok(!rawPayload.includes("INTERNAL_NOTE"));
  assert.ok(!rawPayload.includes(fixture.managerStaffId));

  // 4. Rollback safety & direct idempotency key deduplication
  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await enqueueNotificationInTx(tx, {
        userId: cust,
        category: "QUEUE",
        eventType: "QUEUE_REQUEST_APPROVED",
        title: "Should Rollback",
        message: "Must never persist",
        idempotencyKey: `${prefix}-rollback-key`,
      });
      throw new Error("Simulated rollback");
    }),
  );
  assert.equal(
    await prisma.notification.count({
      where: { idempotencyKey: `${prefix}-rollback-key` },
    }),
    0,
  );

  const dupResults = await prisma.$transaction(async (tx) => {
    const first = await enqueueNotificationInTx(tx, {
      userId: cust,
      category: "QUEUE",
      eventType: "QUEUE_REQUEST_APPROVED",
      title: "Once",
      message: "Once",
      idempotencyKey: `${prefix}-dup-key`,
    });
    const second = await enqueueNotificationInTx(tx, {
      userId: cust,
      category: "QUEUE",
      eventType: "QUEUE_REQUEST_APPROVED",
      title: "Once",
      message: "Once",
      idempotencyKey: `${prefix}-dup-key`,
    });
    return { first, second };
  });
  assert.equal(dupResults.first.created, true);
  assert.equal(dupResults.second.created, false);
  assert.equal(
    await prisma.notificationOutbox.count({
      where: { notificationId: dupResults.first.notificationId },
    }),
    1,
  );
});

test("device tokens, notification preferences preserving inbox, outbox retry backoff, invalid token handling, and worker concurrency", async () => {
  while (
    (await processNotificationOutboxBatch({ batchSize: 100 })).claimedCount > 0
  ) {
    // Drain outbox rows from earlier tests so counts in this subtest are isolated.
  }

  const cust = await createUser("delivery-cust");
  const otherCust = await createUser("delivery-other");

  // Register two devices for cust
  const dev1 = await apiRequest<{
    data: { id: string; platform: string; isActive: boolean };
  }>("/api/v1/notifications/devices", {
    method: "POST",
    userId: cust,
    body: {
      fcmToken: `${prefix}-token-bad-device-1`,
      platform: "android",
      deviceLabel: "Pixel",
    },
  });
  assert.equal(dev1.status, 201);
  assert.equal(dev1.body.data.platform, "android");

  const dev2 = await apiRequest<{ data: { id: string; platform: string } }>(
    "/api/v1/notifications/devices",
    {
      method: "POST",
      userId: cust,
      body: {
        fcmToken: `${prefix}-token-good-device-2`,
        platform: "ios",
        deviceLabel: "iPhone",
      },
    },
  );
  assert.equal(dev2.status, 201);

  // Foreign revoke rejected 404
  assert.equal(
    (
      await apiRequest(`/api/v1/notifications/devices/${dev1.body.data.id}`, {
        method: "DELETE",
        userId: otherCust,
      })
    ).status,
    404,
  );

  // 1. Default unconfigured provider records PROVIDER_UNCONFIGURED cleanly without faking SENT
  const nUnconf = await prisma.$transaction((tx) =>
    enqueueNotificationInTx(tx, {
      userId: cust,
      category: "QUEUE",
      eventType: "QUEUE_TOKEN_ISSUED",
      title: "Unconfigured check",
      message: "Checking default provider",
      idempotencyKey: `${prefix}-unconf`,
    }),
  );
  await processNotificationOutboxBatch({ batchSize: 10 });
  const unconfOutbox = await prisma.notificationOutbox.findUnique({
    where: { notificationId: nUnconf.notificationId },
  });
  assert.equal(unconfOutbox?.status, "PROVIDER_UNCONFIGURED");

  // 2. Notification preferences suppress push (SKIPPED_PREFERENCE) while preserving in-app inbox record!
  const prefPatch = await apiRequest<{
    data: { pushEnabled: boolean; queueEnabled: boolean; appointmentEnabled: boolean };
  }>("/api/v1/notifications/preferences", {
    method: "PATCH",
    userId: cust,
    body: { queueEnabled: false },
  });
  assert.equal(prefPatch.status, 200);
  assert.equal(prefPatch.body.data.queueEnabled, false);
  assert.equal(prefPatch.body.data.pushEnabled, true);

  const nPrefSuppressed = await prisma.$transaction((tx) =>
    enqueueNotificationInTx(tx, {
      userId: cust,
      category: "QUEUE",
      eventType: "QUEUE_TOKEN_CALLED",
      title: "Called while queue push disabled",
      message: "Inbox still gets this!",
      idempotencyKey: `${prefix}-pref-skip`,
    }),
  );
  await processNotificationOutboxBatch({ batchSize: 10 });
  const prefOutbox = await prisma.notificationOutbox.findUnique({
    where: { notificationId: nPrefSuppressed.notificationId },
  });
  assert.equal(prefOutbox?.status, "SKIPPED_PREFERENCE");

  const inboxCheck = await apiRequest<{
    data: { items: Array<{ id: string }> };
  }>("/api/v1/notifications", { userId: cust });
  assert.ok(
    inboxCheck.body.data.items.some(
      (i) => i.id === nPrefSuppressed.notificationId,
    ),
  );
  // Device tokens must never appear in customer inbox responses
  assert.ok(
    !JSON.stringify(inboxCheck.body).includes(`${prefix}-token-good-device-2`),
  );

  // Re-enable queueEnabled for delivery tests
  await apiRequest("/api/v1/notifications/preferences", {
    method: "PATCH",
    userId: cust,
    body: { queueEnabled: true },
  });

  // 3. Partial invalid token handling + multi-device delivery isolation
  const nMultiDevice = await prisma.$transaction((tx) =>
    enqueueNotificationInTx(tx, {
      userId: cust,
      category: "APPOINTMENT",
      eventType: "APPOINTMENT_BOOKED",
      title: "Booked",
      message: "See you soon",
      idempotencyKey: `${prefix}-multi-dev`,
    }),
  );

  const sentTokens: string[] = [];
  const partialProvider = {
    name: "mock-fcm",
    isConfigured: true,
    async sendToDevice(token: string) {
      sentTokens.push(token);
      if (token.includes("bad-device-1")) {
        return { status: "INVALID_TOKEN" as const, error: "UNREGISTERED" };
      }
      return { status: "DELIVERED" as const, providerMessageId: "msg-1" };
    },
  };

  const multiRes = await processNotificationOutboxBatch({
    batchSize: 10,
    provider: partialProvider,
  });
  assert.equal(multiRes.sentCount, 1);
  assert.equal(sentTokens.length, 2);

  const outboxMulti = await prisma.notificationOutbox.findUnique({
    where: { notificationId: nMultiDevice.notificationId },
  });
  assert.equal(outboxMulti?.status, "SENT");
  assert.equal(outboxMulti?.attempts, 1);

  const badDeviceRow = await prisma.userDevice.findUnique({
    where: { id: dev1.body.data.id },
  });
  assert.equal(badDeviceRow?.isActive, false);
  assert.equal(badDeviceRow?.invalidatedReason, "UNREGISTERED");
  const goodDeviceRow = await prisma.userDevice.findUnique({
    where: { id: dev2.body.data.id },
  });
  assert.equal(goodDeviceRow?.isActive, true);

  // 4. Transient failure exponential backoff & terminal FAILED after maxAttempts=2
  const nRetry = await prisma.$transaction((tx) =>
    enqueueNotificationInTx(tx, {
      userId: cust,
      category: "APPOINTMENT",
      eventType: "APPOINTMENT_COMPLETED",
      title: "Completed",
      message: "Thanks",
      idempotencyKey: `${prefix}-retry`,
    }),
  );
  await prisma.notificationOutbox.update({
    where: { notificationId: nRetry.notificationId },
    data: { maxAttempts: 2 },
  });

  const failingProvider = {
    name: "mock-fcm",
    isConfigured: true,
    async sendToDevice() {
      return { status: "TRANSIENT_FAILURE" as const, error: "FCM 503" };
    },
  };

  const firstFail = await processNotificationOutboxBatch({
    batchSize: 10,
    baseBackoffMs: 100,
    maxBackoffMs: 1000,
    provider: failingProvider,
  });
  assert.equal(firstFail.retriedCount, 1);

  const afterAttempt1 = await prisma.notificationOutbox.findUnique({
    where: { notificationId: nRetry.notificationId },
  });
  assert.equal(afterAttempt1?.status, "PENDING");
  assert.equal(afterAttempt1?.attempts, 1);
  assert.ok(
    afterAttempt1!.nextAttemptAt.getTime() > afterAttempt1!.lastAttemptAt!.getTime(),
  );

  // Make retry immediately due & exhaust maxAttempts -> FAILED
  await prisma.notificationOutbox.update({
    where: { notificationId: nRetry.notificationId },
    data: { nextAttemptAt: new Date(Date.now() - 1000) },
  });
  const secondFail = await processNotificationOutboxBatch({
    batchSize: 10,
    baseBackoffMs: 100,
    maxBackoffMs: 1000,
    provider: failingProvider,
  });
  assert.equal(secondFail.failedCount, 1);

  const afterAttempt2 = await prisma.notificationOutbox.findUnique({
    where: { notificationId: nRetry.notificationId },
  });
  assert.equal(afterAttempt2?.status, "FAILED");
  assert.equal(afterAttempt2?.attempts, 2);

  // 5. Multi-worker concurrency: two workers running runOnce() concurrently claim item once via FOR UPDATE SKIP LOCKED
  const nConcurrent = await prisma.$transaction((tx) =>
    enqueueNotificationInTx(tx, {
      userId: cust,
      category: "QUEUE",
      eventType: "QUEUE_SERVICE_COMPLETED",
      title: "Concurrent Check",
      message: "Skip locked test",
      idempotencyKey: `${prefix}-concurrent`,
    }),
  );
  let deliverCalls = 0;
  const slowProvider = {
    name: "mock-fcm",
    isConfigured: true,
    async sendToDevice() {
      deliverCalls += 1;
      await new Promise((r) => setTimeout(r, 80));
      return { status: "DELIVERED" as const, providerMessageId: "concurrent-1" };
    },
  };
  const workerLogger = { info: () => {}, error: () => {} };
  const worker1 = createNotificationWorker({
    provider: slowProvider,
    logger: workerLogger,
    config: { enabled: false, pollIntervalMs: 5000, batchSize: 10 },
  });
  const worker2 = createNotificationWorker({
    provider: slowProvider,
    logger: workerLogger,
    config: { enabled: false, pollIntervalMs: 5000, batchSize: 10 },
  });

  const [w1Res, w2Res] = await Promise.all([worker1.runOnce(), worker2.runOnce()]);
  assert.equal(w1Res.claimedCount + w2Res.claimedCount, 1);
  assert.equal(w1Res.sentCount + w2Res.sentCount, 1);
  assert.equal(deliverCalls, 1);
  assert.equal(
    (
      await prisma.notificationOutbox.findUnique({
        where: { notificationId: nConcurrent.notificationId },
      })
    )?.status,
    "SENT",
  );
  await Promise.all([worker1.stop(), worker2.stop()]);

  // Revoke remaining device token cleanly
  const revokeRes = await apiRequest<{ data: { isActive: boolean } }>(
    "/api/v1/notifications/devices/revoke",
    {
      method: "POST",
      userId: cust,
      body: { fcmToken: `${prefix}-token-good-device-2` },
    },
  );
  assert.equal(revokeRes.status, 200);
  assert.equal(revokeRes.body.data.isActive, false);
});
