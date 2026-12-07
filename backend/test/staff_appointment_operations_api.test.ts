import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  QueueLaneKind,
  QueuePermission,
  QueueStaffRole,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.STAFF_APPOINTMENTS_TEST_DATABASE_URL ??
  process.env.APPOINTMENT_STAFF_TEST_DATABASE_URL ??
  process.env.APPOINTMENT_TEST_DATABASE_URL ??
  process.env.QUEUE_APPOINTMENT_CHECKIN_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set STAFF_APPOINTMENTS_TEST_DATABASE_URL, APPOINTMENT_STAFF_TEST_DATABASE_URL, APPOINTMENT_TEST_DATABASE_URL, QUEUE_APPOINTMENT_CHECKIN_TEST_DATABASE_URL, or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The staff appointments test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

const prefix = `staff-appt-ops-${randomUUID()}`;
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

const createUser = async (label: string, status = "active") => {
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix}-${label}`,
      phone: `${prefix}-${label}-${randomUUID().slice(0, 8)}`,
      status,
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
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; body: T }> => {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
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

const addStaffToBranch = async (options: {
  businessId: string;
  branchId: string;
  label: string;
  role?: QueueStaffRole | null;
  branchServiceIds?: string[];
  schedules?: Array<{
    dayOfWeek: number;
    startTime: string;
    endTime: string;
  }>;
}) => {
  const userId = await createUser(options.label);
  const member = await prisma.businessMember.create({
    data: {
      businessId: options.businessId,
      userId,
      role: "staff",
    },
    select: { id: true },
  });
  const staff = await prisma.branchStaff.create({
    data: {
      branchId: options.branchId,
      memberId: member.id,
      status: "active",
    },
    select: { id: true },
  });
  if (options.role !== null) {
    await prisma.branchStaffRole.create({
      data: {
        branchStaffId: staff.id,
        role: options.role ?? QueueStaffRole.BRANCH_MANAGER,
      },
    });
  }
  for (const bsId of options.branchServiceIds ?? []) {
    await prisma.staffService.create({
      data: { branchStaffId: staff.id, branchServiceId: bsId },
    });
  }
  for (const sched of options.schedules ?? []) {
    const startNorm =
      sched.startTime.length === 5 ? `${sched.startTime}:00` : sched.startTime;
    const endNorm =
      sched.endTime.length === 5 ? `${sched.endTime}:00` : sched.endTime;
    await prisma.staffSchedule.create({
      data: {
        branchStaffId: staff.id,
        dayOfWeek: sched.dayOfWeek,
        startTime: new Date(`1970-01-01T${startNorm}.000Z`),
        endTime: new Date(`1970-01-01T${endNorm}.000Z`),
        isAvailable: true,
      },
    });
  }
  return { userId, memberId: member.id, staffId: staff.id };
};

const createBranchFixture = async (
  label: string,
  options: {
    timezone?: string;
    bookingCutoffMinutes?: number;
    serviceDurations?: [number, number];
  } = {},
) => {
  const timezone = options.timezone ?? "Asia/Kolkata";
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
      address: "200 Appointment Ops Rd",
      city: "Testville",
      latitude: "28.6139000",
      longitude: "77.2090000",
      phone: "+919999922222",
      isActive: true,
    },
    select: { id: true },
  });
  branchIds.push(branch.id);

  await prisma.branchAppointmentConfiguration.create({
    data: {
      branchId: branch.id,
      acceptsAppointments: true,
      timezone,
      slotIntervalMinutes: 15,
      bufferMinutes: 0,
      bookingCutoffMinutes: options.bookingCutoffMinutes ?? 0,
      cancellationCutoffMinutes: 60,
      reschedulingCutoffMinutes: 60,
      maxAdvanceBookingDays: 30,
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

  const durations = options.serviceDurations ?? [30, 45];
  const branchServiceIds: string[] = [];
  const rootServiceIds: string[] = [];
  for (let i = 0; i < durations.length; i += 1) {
    const svc = await prisma.service.create({
      data: {
        businessId: business.id,
        name: `${prefix}-${label}-svc-${i + 1}`,
      },
      select: { id: true },
    });
    serviceIds.push(svc.id);
    rootServiceIds.push(svc.id);

    const bs = await prisma.branchService.create({
      data: {
        branchId: branch.id,
        serviceId: svc.id,
        price: i === 0 ? "250.00" : "450.00",
        durationMinutes: durations[i],
        isActive: true,
        appointmentEnabled: true,
        queueEnabled: true,
      },
      select: { id: true },
    });
    branchServiceIds.push(bs.id);
  }

  const manager = await addStaffToBranch({
    businessId: business.id,
    branchId: branch.id,
    label: `${label}-mgr`,
    role: QueueStaffRole.BRANCH_MANAGER,
  });

  return {
    ownerId,
    businessId: business.id,
    branchId: branch.id,
    branchServiceIds,
    serviceIds: rootServiceIds,
    manager,
    timezone,
  };
};

const setupOpenVisitQueue = async (
  branchId: string,
  timezone: string,
  options: { earlyCheckInMinutes?: number; lateGraceMinutes?: number } = {},
) => {
  const clock = await getDbClockInfo(timezone, 0);
  await prisma.queueBranchConfiguration.create({
    data: {
      branchId,
      operatingModel: "VISIT",
      timezone,
      closingTime: new Date("1970-01-01T23:59:00.000Z"),
      appointmentEarlyCheckInMinutes: options.earlyCheckInMinutes ?? 15,
      appointmentLateGraceMinutes: options.lateGraceMinutes ?? 10,
    },
  });

  const lane = await prisma.queueLane.create({
    data: {
      branchId,
      kind: QueueLaneKind.VISIT,
      branchServiceId: null,
      name: `${prefix}-visit-lane`,
      capacity: 10,
      tokenPrefix: "V",
      isActive: true,
    },
    select: { id: true },
  });
  laneIds.push(lane.id);

  const session = await prisma.queueSession.create({
    data: {
      branchId,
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
      branchId,
      capacity: 10,
      tokenPrefix: "V",
      isPaused: false,
    },
    select: { id: true },
  });

  await prisma.queueSession.update({
    where: { id: session.id },
    data: { status: "open", openedAt: clock.utc_now },
  });

  return { laneId: lane.id, sessionId: session.id, sessionLaneId: sessionLane.id };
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
  await prisma.branchClosure.deleteMany({
    where: { branchId: { in: branchIds } },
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
  await prisma.branchPermissionOverride.deleteMany({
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

test("staff appointment listing filters (IANA timezone date/range, status, staff, service), pagination, detail, and cross-branch isolation", async () => {
  const fixtureA = await createBranchFixture("ops-list-a", {
    timezone: "Asia/Kolkata",
  });
  const fixtureB = await createBranchFixture("ops-list-b", {
    timezone: "Asia/Kolkata",
  });
  const customerId = await createUser("list-customer");

  const day3 = await getDbClockInfo("Asia/Kolkata", 3);
  const day4 = await getDbClockInfo("Asia/Kolkata", 4);

  const staff1 = await addStaffToBranch({
    businessId: fixtureA.businessId,
    branchId: fixtureA.branchId,
    label: "list-staff-1",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixtureA.branchServiceIds[0]],
    schedules: [
      { dayOfWeek: day3.day_of_week, startTime: "00:00", endTime: "23:45" },
      { dayOfWeek: day4.day_of_week, startTime: "00:00", endTime: "23:45" },
    ],
  });
  const staff2 = await addStaffToBranch({
    businessId: fixtureA.businessId,
    branchId: fixtureA.branchId,
    label: "list-staff-2",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixtureA.branchServiceIds[1]],
    schedules: [
      { dayOfWeek: day3.day_of_week, startTime: "00:00", endTime: "23:45" },
      { dayOfWeek: day4.day_of_week, startTime: "00:00", endTime: "23:45" },
    ],
  });
  const staffB = await addStaffToBranch({
    businessId: fixtureB.businessId,
    branchId: fixtureB.branchId,
    label: "list-staff-b",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixtureB.branchServiceIds[0]],
    schedules: [
      { dayOfWeek: day3.day_of_week, startTime: "00:00", endTime: "23:45" },
    ],
  });
  assert.ok(staffB.staffId);

  // Appointment 1: day3 01:00 IST (note: 19:30 UTC on day2! Tests IANA timezone local date boundary)
  const appt1Res = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixtureA.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixtureA.branchServiceIds[0]],
        scheduledStart: `${day3.target_date}T01:00:00+05:30`,
      },
    },
  );
  assert.equal(appt1Res.status, 201);
  appointmentIds.push(appt1Res.body.data.id);

  // Appointment 2: day3 14:00 IST, service 2 -> assigned staff2
  const appt2Res = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixtureA.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixtureA.branchServiceIds[1]],
        scheduledStart: `${day3.target_date}T14:00:00+05:30`,
      },
    },
  );
  assert.equal(appt2Res.status, 201);
  appointmentIds.push(appt2Res.body.data.id);

  // Appointment 3: day4 10:00 IST, both services -> staff1 + staff2, then cancelled by staff
  const appt3Res = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixtureA.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: fixtureA.branchServiceIds,
        scheduledStart: `${day4.target_date}T10:00:00+05:30`,
      },
    },
  );
  assert.equal(appt3Res.status, 201);
  appointmentIds.push(appt3Res.body.data.id);

  await apiRequest(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments/${appt3Res.body.data.id}/cancel`,
    {
      method: "POST",
      userId: fixtureA.manager.userId,
      body: { reason: "Staff unavailable" },
    },
  );

  // Appointment on Branch B (must never leak into Branch A queries or detail)
  const apptBRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixtureB.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixtureB.branchServiceIds[0]],
        scheduledStart: `${day3.target_date}T09:00:00+05:30`,
      },
    },
  );
  assert.equal(apptBRes.status, 201);
  appointmentIds.push(apptBRes.body.data.id);

  // Rule check: booking alone creates 0 queue_entries and 0 queue_tokens
  assert.equal(
    await prisma.queueEntry.count({ where: { branchId: fixtureA.branchId } }),
    0,
  );
  assert.equal(
    await prisma.queueToken.count({
      where: { userId: customerId },
    }),
    0,
  );

  // Filter by local date day3 -> returns appt1 & appt2 in ascending chronological order
  const byDateRes = await apiRequest<{
    data: {
      timezone: string;
      items: Array<{ id: string }>;
      pagination: { total: number; hasNext: boolean };
    };
  }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments?date=${day3.target_date}`,
    { userId: fixtureA.manager.userId },
  );
  assert.equal(byDateRes.status, 200);
  assert.equal(byDateRes.body.data.timezone, "Asia/Kolkata");
  assert.deepEqual(
    byDateRes.body.data.items.map((item) => item.id),
    [appt1Res.body.data.id, appt2Res.body.data.id],
  );

  // Date range pagination (day3..day4, limit 2)
  const page1Res = await apiRequest<{
    data: {
      items: Array<{ id: string }>;
      pagination: { total: number; totalPages: number; hasNext: boolean };
    };
  }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments?fromDate=${day3.target_date}&toDate=${day4.target_date}&page=1&limit=2`,
    { userId: fixtureA.manager.userId },
  );
  assert.equal(page1Res.status, 200);
  assert.equal(page1Res.body.data.pagination.total, 3);
  assert.equal(page1Res.body.data.pagination.totalPages, 2);
  assert.equal(page1Res.body.data.pagination.hasNext, true);
  assert.deepEqual(
    page1Res.body.data.items.map((i) => i.id),
    [appt1Res.body.data.id, appt2Res.body.data.id],
  );

  const page2Res = await apiRequest<{
    data: {
      items: Array<{ id: string }>;
      pagination: { hasNext: boolean };
    };
  }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments?fromDate=${day3.target_date}&toDate=${day4.target_date}&page=2&limit=2`,
    { userId: fixtureA.manager.userId },
  );
  assert.equal(page2Res.status, 200);
  assert.equal(page2Res.body.data.pagination.hasNext, false);
  assert.deepEqual(
    page2Res.body.data.items.map((i) => i.id),
    [appt3Res.body.data.id],
  );

  // Filter by status, staffId, branchServiceId, serviceId
  const cancelledRes = await apiRequest<{
    data: { items: Array<{ id: string }> };
  }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments?status=cancelled`,
    { userId: fixtureA.manager.userId },
  );
  assert.deepEqual(
    cancelledRes.body.data.items.map((i) => i.id),
    [appt3Res.body.data.id],
  );

  const staff1Res = await apiRequest<{
    data: { items: Array<{ id: string }> };
  }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments?staffId=${staff1.staffId}`,
    { userId: fixtureA.manager.userId },
  );
  assert.deepEqual(
    staff1Res.body.data.items.map((i) => i.id),
    [appt1Res.body.data.id, appt3Res.body.data.id],
  );

  const service2Res = await apiRequest<{
    data: { items: Array<{ id: string }> };
  }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments?serviceId=${fixtureA.serviceIds[1]}`,
    { userId: fixtureA.manager.userId },
  );
  assert.deepEqual(
    service2Res.body.data.items.map((i) => i.id),
    [appt2Res.body.data.id, appt3Res.body.data.id],
  );

  // Validation rejects invalid query combination
  const badRangeRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments?date=${day3.target_date}&fromDate=${day3.target_date}`,
    { userId: fixtureA.manager.userId },
  );
  assert.equal(badRangeRes.status, 400);
  assert.equal(badRangeRes.body.status, "VALIDATION_ERROR");

  // Detail endpoint verifies services ordering, assigned staff, snapshots, events, and cross-branch 404 isolation
  const detailRes = await apiRequest<{
    data: {
      id: string;
      status: string;
      customer: { id: string; fullName: string; phone: string };
      services: Array<{
        serviceOrder: number;
        price: number;
        durationMinutes: number;
        assignedStaff: { id: string } | null;
        checkedIn: boolean;
      }>;
      events: Array<{ eventType: string; newStatus: string }>;
    };
  }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments/${appt3Res.body.data.id}`,
    { userId: fixtureA.manager.userId },
  );
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.body.data.status, "cancelled");
  assert.equal(detailRes.body.data.customer.id, customerId);
  assert.equal(detailRes.body.data.services.length, 2);
  assert.equal(detailRes.body.data.services[0].assignedStaff?.id, staff1.staffId);
  assert.equal(detailRes.body.data.services[1].assignedStaff?.id, staff2.staffId);
  assert.equal(detailRes.body.data.services[0].checkedIn, false);
  assert.deepEqual(
    detailRes.body.data.events.map((e) => e.eventType),
    ["BOOKED", "CANCELLED"],
  );

  const crossBranchDetailRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixtureA.branchId}/appointments/${apptBRes.body.data.id}`,
    { userId: fixtureA.manager.userId },
  );
  assert.equal(crossBranchDetailRes.status, 404);
  assert.equal(crossBranchDetailRes.body.status, "APPOINTMENT_NOT_FOUND");
});

test("staff appointment authorization matrix, status transitions (cancel, complete, no_show), invalid transitions, and atomic audit actor logging", async () => {
  const fixture = await createBranchFixture("ops-auth");
  const otherBranch = await createBranchFixture("ops-other");
  const customerId = await createUser("ops-customer");
  const day2 = await getDbClockInfo("Asia/Kolkata", 2);

  const operator = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "ops-operator",
    role: QueueStaffRole.QUEUE_OPERATOR,
  });
  const serviceStaff = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "ops-svc-staff",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixture.branchServiceIds[0]],
    schedules: [
      { dayOfWeek: day2.day_of_week, startTime: "00:00", endTime: "23:45" },
    ],
  });

  const bookRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixture.branchServiceIds[0]],
        scheduledStart: `${day2.target_date}T10:00:00+05:30`,
      },
    },
  );
  assert.equal(bookRes.status, 201);
  const apptId = bookRes.body.data.id;
  appointmentIds.push(apptId);

  // Unauthenticated, customer, cross-branch manager, queue operator, service staff
  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}`,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}`,
        { userId: customerId },
      )
    ).body.status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}`,
        { userId: otherBranch.manager.userId },
      )
    ).body.status,
    "STAFF_MEMBERSHIP_REQUIRED",
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}`,
        { userId: operator.userId },
      )
    ).body.status,
    "INSUFFICIENT_PERMISSION",
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}/cancel`,
        { method: "POST", userId: serviceStaff.userId, body: { reason: "Test" } },
      )
    ).body.status,
    "INSUFFICIENT_PERMISSION",
  );

  // Grant operator explicit MANAGE_APPOINTMENTS override -> allowed; revoke -> denied
  const opOverride = await prisma.branchPermissionOverride.create({
    data: {
      branchStaffId: operator.staffId,
      permission: QueuePermission.MANAGE_APPOINTMENTS,
      granted: true,
    },
    select: { id: true },
  });
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}`,
        { userId: operator.userId },
      )
    ).status,
    200,
  );
  await prisma.branchPermissionOverride.update({
    where: { id: opOverride.id },
    data: { granted: false },
  });
  assert.equal(
    (
      await apiRequest<{ status: string }>(
        `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}`,
        { userId: operator.userId },
      )
    ).body.status,
    "INSUFFICIENT_PERMISSION",
  );

  // Cancel requires non-empty reason
  const missingReasonRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}/cancel`,
    { method: "POST", userId: fixture.manager.userId, body: {} },
  );
  assert.equal(missingReasonRes.status, 400);
  assert.equal(missingReasonRes.body.status, "VALIDATION_ERROR");

  // Premature no_show on future appointment rejects
  const earlyNoShowRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}/no-show`,
    { method: "POST", userId: fixture.manager.userId, body: {} },
  );
  assert.equal(earlyNoShowRes.status, 409);
  assert.equal(earlyNoShowRes.body.status, "APPOINTMENT_NO_SHOW_TOO_EARLY");

  // Business Owner completes appointment -> atomic COMPLETED event + isActiveSlot false + invalid further transitions
  const completeRes = await apiRequest<{
    data: {
      status: string;
      services: Array<{ isActiveSlot: boolean }>;
      events: Array<{
        eventType: string;
        previousStatus: string | null;
        newStatus: string;
        actorType: string | null;
        actorUserId: string | null;
        reason: string | null;
      }>;
    };
  }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}/complete`,
    {
      method: "POST",
      userId: fixture.ownerId,
      body: { reason: "Finished visit" },
    },
  );
  assert.equal(completeRes.status, 200);
  assert.equal(completeRes.body.data.status, "completed");
  assert.equal(completeRes.body.data.services[0].isActiveSlot, false);
  const completedEvent =
    completeRes.body.data.events[completeRes.body.data.events.length - 1];
  assert.equal(completedEvent.eventType, "COMPLETED");
  assert.equal(completedEvent.previousStatus, "confirmed");
  assert.equal(completedEvent.newStatus, "completed");
  assert.equal(completedEvent.actorType, "BUSINESS_OWNER");
  assert.equal(completedEvent.actorUserId, fixture.ownerId);
  assert.equal(completedEvent.reason, "Finished visit");

  // Further transitions from terminal status rejected
  for (const [action, body] of [
    ["cancel", { reason: "Late cancel" }],
    ["complete", {}],
    ["no-show", {}],
  ] as const) {
    const invalidRes = await apiRequest<{ status: string }>(
      `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}/${action}`,
      { method: "POST", userId: fixture.manager.userId, body },
    );
    assert.equal(invalidRes.status, 409);
    assert.equal(invalidRes.body.status, "INVALID_APPOINTMENT_STATUS");
  }

  // Freed slot after completion is immediately re-bookable!
  const rebookRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixture.branchServiceIds[0]],
        scheduledStart: `${day2.target_date}T10:00:00+05:30`,
      },
    },
  );
  assert.equal(rebookRes.status, 201);
  appointmentIds.push(rebookRes.body.data.id);

  // Staff cancellation with BRANCH_MANAGER records actorType=BRANCH_STAFF and actorStaffId in metadata
  const staffCancelRes = await apiRequest<{
    data: {
      status: string;
      cancellationReason: string;
      cancellationNotes: string;
      events: Array<{
        eventType: string;
        actorType: string | null;
        actorUserId: string | null;
        metadata: { actorStaffId?: string } | null;
      }>;
    };
  }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${rebookRes.body.data.id}/cancel`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { reason: "Customer called branch", notes: "Reschedule later" },
    },
  );
  assert.equal(staffCancelRes.status, 200);
  assert.equal(staffCancelRes.body.data.status, "cancelled");
  assert.equal(
    staffCancelRes.body.data.cancellationReason,
    "Customer called branch",
  );
  assert.equal(staffCancelRes.body.data.cancellationNotes, "Reschedule later");
  const cancelEvent =
    staffCancelRes.body.data.events[staffCancelRes.body.data.events.length - 1];
  assert.equal(cancelEvent.eventType, "CANCELLED");
  assert.equal(cancelEvent.actorType, "BRANCH_STAFF");
  assert.equal(cancelEvent.actorUserId, fixture.manager.userId);
  assert.equal(cancelEvent.metadata?.actorStaffId, fixture.manager.staffId);

  // Manual no-show on past confirmed appointment after grace window
  const nowRows = await prisma.$queryRaw<Array<{ utc_now: Date }>>`
    SELECT (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now
  `;
  const pastStart = new Date(nowRows[0].utc_now.getTime() - 45 * 60_000);
  const pastEnd = new Date(pastStart.getTime() + 30 * 60_000);
  const pastAppt = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-past-ns`,
      scheduledStart: pastStart,
      scheduledEnd: pastEnd,
      totalPrice: "250.00",
      totalDurationMinutes: 30,
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceIds[0],
          serviceNameSnapshot: "Past Svc",
          price: "250.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: pastStart,
          scheduledEnd: pastEnd,
          assignedStaffId: serviceStaff.staffId,
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(pastAppt.id);

  const noShowRes = await apiRequest<{
    data: {
      status: string;
      services: Array<{ isActiveSlot: boolean }>;
      events: Array<{ eventType: string; newStatus: string }>;
    };
  }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${pastAppt.id}/no-show`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { reason: "Did not arrive within grace window" },
    },
  );
  assert.equal(noShowRes.status, 200);
  assert.equal(noShowRes.body.data.status, "no_show");
  assert.equal(noShowRes.body.data.services[0].isActiveSlot, false);
  assert.equal(noShowRes.body.data.events[0].eventType, "NO_SHOW");
});

test("queue integration: independent per-service check-in, duplicate rejection, lifecycle independence on complete, and checked-in cancel/no-show protection", async () => {
  const fixture = await createBranchFixture("ops-checkin", {
    timezone: "Asia/Kolkata",
    serviceDurations: [60, 30],
  });
  const queueInfo = await setupOpenVisitQueue(fixture.branchId, "Asia/Kolkata", {
    earlyCheckInMinutes: 15,
    lateGraceMinutes: 20,
  });
  const customerId = await createUser("checkin-customer");
  const todayClock = await getDbClockInfo("Asia/Kolkata", 0);

  const provider1 = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "checkin-provider-1",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixture.branchServiceIds[0]],
    schedules: [
      { dayOfWeek: todayClock.day_of_week, startTime: "00:00", endTime: "23:45" },
    ],
  });
  const provider2 = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "checkin-provider-2",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixture.branchServiceIds[1]],
    schedules: [
      { dayOfWeek: todayClock.day_of_week, startTime: "00:00", endTime: "23:45" },
    ],
  });

  // Align two contiguous services via check-in window: service 1 starts ~now, service 2 starts now+60m (outside 15m early window)
  const svc1Start = new Date(todayClock.utc_now.getTime() + 60_000);
  const svc1End = new Date(svc1Start.getTime() + 60 * 60_000);
  const svc2Start = svc1End;
  const svc2End = new Date(svc2Start.getTime() + 30 * 60_000);

  const appt = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-ci-multi`,
      scheduledStart: svc1Start,
      scheduledEnd: svc2End,
      totalPrice: "700.00",
      totalDurationMinutes: 90,
      status: "confirmed",
      appointmentServices: {
        create: [
          {
            branchServiceId: fixture.branchServiceIds[0],
            serviceNameSnapshot: "Haircut",
            price: "250.00",
            durationMinutes: 60,
            serviceOrder: 0,
            scheduledStart: svc1Start,
            scheduledEnd: svc1End,
            assignedStaffId: provider1.staffId,
          },
          {
            branchServiceId: fixture.branchServiceIds[1],
            serviceNameSnapshot: "Beard Spa",
            price: "450.00",
            durationMinutes: 30,
            serviceOrder: 1,
            scheduledStart: svc2Start,
            scheduledEnd: svc2End,
            assignedStaffId: provider2.staffId,
          },
        ],
      },
    },
    include: {
      appointmentServices: { orderBy: { serviceOrder: "asc" } },
    },
  });
  appointmentIds.push(appt.id);
  const [svc1, svc2] = appt.appointmentServices;

  // Service 2 rejects CHECK_IN_TOO_EARLY because check-in uses service.scheduledStart
  const earlySvc2Res = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt.id}/services/${svc2.id}/check-in`,
    { method: "POST", userId: fixture.manager.userId, body: {} },
  );
  assert.equal(earlySvc2Res.status, 409);
  assert.equal(earlySvc2Res.body.status, "CHECK_IN_TOO_EARLY");

  // Service 1 checks in independently into VISIT lane
  const checkIn1Res = await apiRequest<{
    data: {
      entry: { id: string; status: string };
      token: { display: string };
      lane: { reservedCount: number };
    };
  }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt.id}/services/${svc1.id}/check-in`,
    { method: "POST", userId: fixture.manager.userId, body: {} },
  );
  assert.equal(checkIn1Res.status, 200);
  assert.equal(checkIn1Res.body.data.entry.status, "WAITING");
  assert.equal(checkIn1Res.body.data.lane.reservedCount, 1);

  // Duplicate check-in returns 409 ALREADY_CHECKED_IN with existing data & does not allocate second entry/capacity
  const dupCheckIn1Res = await apiRequest<{
    status: string;
    data: { entry: { id: string }; lane: { reservedCount: number } };
  }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt.id}/services/${svc1.id}/check-in`,
    { method: "POST", userId: fixture.manager.userId, body: {} },
  );
  assert.equal(dupCheckIn1Res.status, 409);
  assert.equal(dupCheckIn1Res.body.status, "ALREADY_CHECKED_IN");
  assert.equal(dupCheckIn1Res.body.data.entry.id, checkIn1Res.body.data.entry.id);
  assert.equal(dupCheckIn1Res.body.data.lane.reservedCount, 1);

  // Bring svc2 into active check-in window and check it in independently -> separate QueueEntry + Token
  await prisma.appointmentService.update({
    where: { id: svc2.id },
    data: {
      scheduledStart: new Date(svc1Start.getTime() + 5 * 60_000),
      scheduledEnd: new Date(svc1Start.getTime() + 35 * 60_000),
    },
  });
  const checkIn2Res = await apiRequest<{
    data: {
      entry: { id: string; status: string };
      token: { display: string };
      lane: { reservedCount: number };
    };
  }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt.id}/services/${svc2.id}/check-in`,
    { method: "POST", userId: fixture.manager.userId, body: {} },
  );
  assert.equal(checkIn2Res.status, 200);
  assert.notEqual(checkIn2Res.body.data.entry.id, checkIn1Res.body.data.entry.id);
  assert.notEqual(
    checkIn2Res.body.data.token.display,
    checkIn1Res.body.data.token.display,
  );
  assert.equal(checkIn2Res.body.data.lane.reservedCount, 2);

  // Staff appointment detail reflects both independent check-ins & tokens
  const detailAfterCheckIn = await apiRequest<{
    data: {
      services: Array<{
        checkedIn: boolean;
        checkIn: { queueEntryId: string; status: string; token: { display: string } };
      }>;
    };
  }>(`/api/v1/staff/branches/${fixture.branchId}/appointments/${appt.id}`, {
    userId: fixture.manager.userId,
  });
  assert.equal(detailAfterCheckIn.status, 200);
  assert.equal(detailAfterCheckIn.body.data.services[0].checkedIn, true);
  assert.equal(detailAfterCheckIn.body.data.services[1].checkedIn, true);
  assert.equal(
    detailAfterCheckIn.body.data.services[0].checkIn.queueEntryId,
    checkIn1Res.body.data.entry.id,
  );
  assert.equal(
    detailAfterCheckIn.body.data.services[1].checkIn.queueEntryId,
    checkIn2Res.body.data.entry.id,
  );

  // Checked-in appointment rejects staff cancel & no-show
  const cancelCheckedInRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt.id}/cancel`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { reason: "Attempt cancel after check-in" },
    },
  );
  assert.equal(cancelCheckedInRes.status, 409);
  assert.equal(cancelCheckedInRes.body.status, "APPOINTMENT_ALREADY_CHECKED_IN");

  await prisma.appointment.update({
    where: { id: appt.id },
    data: { scheduledStart: new Date(todayClock.utc_now.getTime() - 40 * 60_000) },
  });
  const noShowCheckedInRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt.id}/no-show`,
    { method: "POST", userId: fixture.manager.userId, body: {} },
  );
  assert.equal(noShowCheckedInRes.status, 409);
  assert.equal(noShowCheckedInRes.body.status, "APPOINTMENT_ALREADY_CHECKED_IN");

  // Completing appointment succeeds AND leaves queue entries, tokens, and session-lane capacity completely untouched
  const completeCheckedInRes = await apiRequest<{ data: { status: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt.id}/complete`,
    { method: "POST", userId: fixture.manager.userId, body: {} },
  );
  assert.equal(completeCheckedInRes.status, 200);
  assert.equal(completeCheckedInRes.body.data.status, "completed");

  const entriesAfterComplete = await prisma.queueEntry.findMany({
    where: {
      id: { in: [checkIn1Res.body.data.entry.id, checkIn2Res.body.data.entry.id] },
    },
    include: { token: true },
  });
  assert.equal(entriesAfterComplete.length, 2);
  for (const entry of entriesAfterComplete) {
    assert.equal(entry.status, "WAITING");
    assert.equal(entry.capacityReserved, true);
    assert.equal(entry.token?.status, "waiting");
  }
  const sessionLaneAfter = await prisma.queueSessionLane.findUnique({
    where: { id: queueInfo.sessionLaneId },
    select: { reservedCount: true },
  });
  assert.equal(sessionLaneAfter?.reservedCount, 2);
});

test("concurrency: simultaneous staff cancel vs check-in and staff complete vs cancel serialize without split-brain", async () => {
  const fixture = await createBranchFixture("ops-race", {
    timezone: "Asia/Kolkata",
  });
  await setupOpenVisitQueue(fixture.branchId, "Asia/Kolkata", {
    earlyCheckInMinutes: 60,
    lateGraceMinutes: 60,
  });
  const customerId = await createUser("race-customer");
  const todayClock = await getDbClockInfo("Asia/Kolkata", 0);
  const start = new Date(todayClock.utc_now.getTime() + 5 * 60_000);
  const end = new Date(start.getTime() + 30 * 60_000);

  // Race 1: staff cancel vs appointment-service check-in
  const appt1 = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-race-1`,
      scheduledStart: start,
      scheduledEnd: end,
      totalPrice: "250.00",
      totalDurationMinutes: 30,
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceIds[0],
          serviceNameSnapshot: "Race Svc",
          price: "250.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: start,
          scheduledEnd: end,
        },
      },
    },
    include: { appointmentServices: true },
  });
  appointmentIds.push(appt1.id);
  const svc1Id = appt1.appointmentServices[0].id;

  const [raceCancel, raceCheckIn] = await Promise.all([
    apiRequest<{ status?: string }>(
      `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt1.id}/cancel`,
      {
        method: "POST",
        userId: fixture.manager.userId,
        body: { reason: "Concurrent cancel" },
      },
    ),
    apiRequest<{ status?: string }>(
      `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt1.id}/services/${svc1Id}/check-in`,
      { method: "POST", userId: fixture.manager.userId, body: {} },
    ),
  ]);

  if (raceCancel.status === 200) {
    assert.equal(raceCheckIn.status, 409);
    assert.equal(raceCheckIn.body.status, "APPOINTMENT_NOT_ELIGIBLE");
    assert.equal(
      await prisma.queueEntry.count({ where: { appointmentServiceId: svc1Id } }),
      0,
    );
  } else {
    assert.equal(raceCheckIn.status, 200);
    assert.equal(raceCancel.status, 409);
    assert.equal(raceCancel.body.status, "APPOINTMENT_ALREADY_CHECKED_IN");
    const dbAppt = await prisma.appointment.findUnique({
      where: { id: appt1.id },
      select: { status: true },
    });
    assert.equal(dbAppt?.status, "confirmed");
  }

  // Race 2: complete vs cancel
  const appt2 = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-race-2`,
      scheduledStart: end,
      scheduledEnd: new Date(end.getTime() + 30 * 60_000),
      totalPrice: "250.00",
      totalDurationMinutes: 30,
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceIds[0],
          serviceNameSnapshot: "Race Svc 2",
          price: "250.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: end,
          scheduledEnd: new Date(end.getTime() + 30 * 60_000),
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(appt2.id);

  const [raceComplete, raceCancel2] = await Promise.all([
    apiRequest<{ status?: string }>(
      `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt2.id}/complete`,
      { method: "POST", userId: fixture.manager.userId, body: {} },
    ),
    apiRequest<{ status?: string }>(
      `/api/v1/staff/branches/${fixture.branchId}/appointments/${appt2.id}/cancel`,
      {
        method: "POST",
        userId: fixture.manager.userId,
        body: { reason: "Concurrent cancel" },
      },
    ),
  ]);

  const statuses = [raceComplete.status, raceCancel2.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  const loser = raceComplete.status === 409 ? raceComplete : raceCancel2;
  assert.equal(loser.body.status, "INVALID_APPOINTMENT_STATUS");
});
