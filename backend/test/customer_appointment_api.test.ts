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
  process.env.APPOINTMENT_TEST_DATABASE_URL ??
  process.env.QUEUE_APPOINTMENT_CHECKIN_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set APPOINTMENT_TEST_DATABASE_URL, QUEUE_APPOINTMENT_CHECKIN_TEST_DATABASE_URL, or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The appointment test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

const prefix = `appt-api-${randomUUID()}`;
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
    method?: "GET" | "POST";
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

const getDbClockInfo = async (timezone: string, offsetDays = 0) => {
  const rows = await prisma.$queryRaw<
    Array<{
      utc_now: Date;
      target_date: string;
      day_of_week: number;
    }>
  >`
    SELECT
      (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now,
      (((clock_timestamp() AT TIME ZONE ${timezone})::date + ${offsetDays}::int)::date)::text AS target_date,
      EXTRACT(DOW FROM ((clock_timestamp() AT TIME ZONE ${timezone})::date + ${offsetDays}::int))::int AS day_of_week
  `;
  return rows[0];
};

const localTimeToUtc = async (
  dateStr: string,
  timeStr: string,
  timezone: string,
): Promise<Date> => {
  const rows = await prisma.$queryRaw<Array<{ utc_dt: Date }>>`
    SELECT ((${dateStr}::date::timestamp + ${timeStr}::time(0)) AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS utc_dt
  `;
  return rows[0].utc_dt;
};

type StaffSeedInput = {
  label: string;
  status?: string;
  userStatus?: string;
  qualifiedServiceIndexes: number[];
  schedules: Array<{
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    isAvailable?: boolean;
  }>;
  roles?: Array<(typeof QueueStaffRole)[keyof typeof QueueStaffRole]>;
  overrides?: Array<{
    permission: (typeof QueuePermission)[keyof typeof QueuePermission];
    granted: boolean;
  }>;
};

type AppointmentBranchFixture = {
  businessId: string;
  branchId: string;
  ownerId: string;
  branchServiceIds: string[];
  serviceIds: string[];
  staff: Array<{ userId: string; branchStaffId: string }>;
};

const createAppointmentBranchFixture = async (
  label: string,
  options: {
    businessStatus?: string;
    branchActive?: boolean;
    createConfig?: boolean;
    acceptsAppointments?: boolean;
    timezone?: string;
    slotIntervalMinutes?: number;
    bufferMinutes?: number;
    bookingCutoffMinutes?: number;
    cancellationCutoffMinutes?: number;
    reschedulingCutoffMinutes?: number;
    maxAdvanceBookingDays?: number;
    services?: Array<{
      name?: string;
      price?: string;
      durationMinutes?: number;
      isActive?: boolean;
      appointmentEnabled?: boolean;
      queueEnabled?: boolean;
    }>;
    operatingHours?: Array<{
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      isClosed?: boolean;
    }>;
    closures?: Array<{
      closureDate?: string;
      startsAt?: Date;
      endsAt?: Date;
      reason?: string;
    }>;
    staffList?: StaffSeedInput[];
  } = {},
): Promise<AppointmentBranchFixture> => {
  const ownerId = await createUser(`${label}-owner`);
  const businessStatus = options.businessStatus ?? "active";
  const business = await prisma.business.create({
    data: {
      name: `${prefix}-${label}-biz`,
      status: businessStatus,
      verificationStatus: businessStatus === "active" ? "APPROVED" : null,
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
      address: "100 Appointment Way",
      city: "Testville",
      latitude: "28.6139000",
      longitude: "77.2090000",
      phone: "+919999900000",
      isActive: options.branchActive ?? true,
    },
    select: { id: true },
  });
  branchIds.push(branch.id);

  if (options.createConfig !== false) {
    await prisma.branchAppointmentConfiguration.create({
      data: {
        branchId: branch.id,
        acceptsAppointments: options.acceptsAppointments ?? true,
        timezone: options.timezone ?? "Asia/Kolkata",
        slotIntervalMinutes: options.slotIntervalMinutes ?? 15,
        bufferMinutes: options.bufferMinutes ?? 0,
        bookingCutoffMinutes: options.bookingCutoffMinutes ?? 15,
        cancellationCutoffMinutes: options.cancellationCutoffMinutes ?? 60,
        reschedulingCutoffMinutes: options.reschedulingCutoffMinutes ?? 60,
        maxAdvanceBookingDays: options.maxAdvanceBookingDays ?? 30,
      },
    });
  }

  const serviceDefs = options.services ?? [
    { price: "300.00", durationMinutes: 30 },
    { price: "450.50", durationMinutes: 45 },
  ];
  const createdServiceIds: string[] = [];
  const createdBranchServiceIds: string[] = [];

  for (let index = 0; index < serviceDefs.length; index += 1) {
    const def = serviceDefs[index];
    const svc = await prisma.service.create({
      data: {
        businessId: business.id,
        name: def.name ?? `${prefix}-${label}-svc-${index + 1}`,
      },
      select: { id: true },
    });
    serviceIds.push(svc.id);
    createdServiceIds.push(svc.id);

    const bs = await prisma.branchService.create({
      data: {
        branchId: branch.id,
        serviceId: svc.id,
        price: def.price ?? "100.00",
        durationMinutes: def.durationMinutes ?? 30,
        isActive: def.isActive ?? true,
        appointmentEnabled: def.appointmentEnabled ?? true,
        queueEnabled: def.queueEnabled ?? true,
      },
      select: { id: true },
    });
    createdBranchServiceIds.push(bs.id);
  }

  for (const oh of options.operatingHours ?? []) {
    await prisma.branchOperatingHours.create({
      data: {
        branchId: branch.id,
        dayOfWeek: oh.dayOfWeek,
        startTime: new Date(`1970-01-01T${oh.startTime}.000Z`),
        endTime: new Date(`1970-01-01T${oh.endTime}.000Z`),
        isClosed: oh.isClosed ?? false,
      },
    });
  }

  for (const closure of options.closures ?? []) {
    await prisma.branchClosure.create({
      data: {
        branchId: branch.id,
        ...(closure.closureDate
          ? { closureDate: new Date(`${closure.closureDate}T00:00:00.000Z`) }
          : {}),
        ...(closure.startsAt ? { startsAt: closure.startsAt } : {}),
        ...(closure.endsAt ? { endsAt: closure.endsAt } : {}),
        reason: closure.reason ?? "Holiday",
      },
    });
  }

  const createdStaff: Array<{ userId: string; branchStaffId: string }> = [];
  for (const staffDef of options.staffList ?? []) {
    const staffUserId = await createUser(
      `${label}-${staffDef.label}`,
      staffDef.userStatus ?? "active",
    );
    const member = await prisma.businessMember.create({
      data: {
        userId: staffUserId,
        businessId: business.id,
        role: "STAFF",
      },
      select: { id: true },
    });
    const branchStaff = await prisma.branchStaff.create({
      data: {
        branchId: branch.id,
        memberId: member.id,
        status: staffDef.status ?? "active",
      },
      select: { id: true },
    });
    for (const svcIdx of staffDef.qualifiedServiceIndexes) {
      await prisma.staffService.create({
        data: {
          branchStaffId: branchStaff.id,
          branchServiceId: createdBranchServiceIds[svcIdx],
        },
      });
    }
    for (const sched of staffDef.schedules) {
      await prisma.staffSchedule.create({
        data: {
          branchStaffId: branchStaff.id,
          dayOfWeek: sched.dayOfWeek,
          startTime: new Date(`1970-01-01T${sched.startTime}.000Z`),
          endTime: new Date(`1970-01-01T${sched.endTime}.000Z`),
          isAvailable: sched.isAvailable ?? true,
        },
      });
    }
    for (const role of staffDef.roles ?? []) {
      await prisma.branchStaffRole.create({
        data: { branchStaffId: branchStaff.id, role },
      });
    }
    for (const override of staffDef.overrides ?? []) {
      await prisma.branchPermissionOverride.create({
        data: {
          branchStaffId: branchStaff.id,
          permission: override.permission,
          granted: override.granted,
        },
      });
    }
    createdStaff.push({ userId: staffUserId, branchStaffId: branchStaff.id });
  }

  return {
    businessId: business.id,
    branchId: branch.id,
    ownerId,
    branchServiceIds: createdBranchServiceIds,
    serviceIds: createdServiceIds,
    staff: createdStaff,
  };
};

const setupOpenVisitQueue = async (
  fixture: AppointmentBranchFixture,
  timezone: string,
) => {
  const clock = await getDbClockInfo(timezone, 0);
  const sessionDate = new Date(`${clock.target_date}T00:00:00.000Z`);

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: fixture.branchId,
      operatingModel: "VISIT",
      timezone,
      closingTime: new Date("1970-01-01T23:59:00.000Z"),
      appointmentEarlyCheckInMinutes: 15,
      appointmentLateGraceMinutes: 10,
    },
  });

  const lane = await prisma.queueLane.create({
    data: {
      branchId: fixture.branchId,
      kind: "VISIT",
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
      branchId: fixture.branchId,
      sessionDate,
      startsAt: new Date(clock.utc_now.getTime() - 60_000),
      endsAt: new Date(clock.utc_now.getTime() + 12 * 60 * 60_000),
      status: "closed",
    },
    select: { id: true },
  });
  sessionIds.push(session.id);

  const sessionLane = await prisma.queueSessionLane.create({
    data: {
      sessionId: session.id,
      laneId: lane.id,
      branchId: fixture.branchId,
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
  }

  if (appointmentIds.length) {
    await prisma.appointment.deleteMany({
      where: { id: { in: appointmentIds } },
    });
  }
  if (branchIds.length) {
    await prisma.appointment.deleteMany({
      where: { branchId: { in: branchIds } },
    });
  }
  if (sessionIds.length) {
    await prisma.queueSession.updateMany({
      where: {
        id: { in: sessionIds },
        status: { in: ["open", "stopping_incoming"] },
      },
      data: { status: "closed", closedAt: new Date() },
    });
    await prisma.queueSession.deleteMany({ where: { id: { in: sessionIds } } });
  }
  if (laneIds.length) {
    await prisma.queueLane.deleteMany({ where: { id: { in: laneIds } } });
  }
  if (branchIds.length) {
    await prisma.queueBranchConfiguration.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branchAppointmentConfiguration.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branchOperatingHours.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branchClosure.deleteMany({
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

test("single-service and multi-service booking with least-loaded staff, immutable snapshots, server totals, and zero queue side effects", async () => {
  const clock = await getDbClockInfo("Asia/Kolkata", 2);
  const fixture = await createAppointmentBranchFixture("booking-core", {
    timezone: "Asia/Kolkata",
    services: [
      { name: "Consultation", price: "250.50", durationMinutes: 30 },
      { name: "Dental Cleaning", price: "499.75", durationMinutes: 45 },
    ],
    operatingHours: [
      { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "12:00:00" },
      { dayOfWeek: clock.day_of_week, startTime: "13:00:00", endTime: "17:00:00" },
    ],
    staffList: [
      {
        label: "staff-a",
        qualifiedServiceIndexes: [0, 1],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
      {
        label: "staff-b",
        qualifiedServiceIndexes: [0, 1],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
    ],
  });
  // Deliberately configure NO QueueBranchConfiguration: appointments must work independently!
  const customerId = await createUser("core-cust");

  // Availability check on split-shift day
  const availRes = await apiRequest<{
    data: {
      branch: { timezone: string; slotIntervalMinutes: number };
      totalDurationMinutes: number;
      totalPrice: number;
      slots: Array<{ scheduledStart: string; scheduledEnd: string; services: unknown[] }>;
    };
  }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${clock.target_date}&branchServiceIds=${fixture.branchServiceIds[0]}&branchServiceIds=${fixture.branchServiceIds[1]}`,
  );
  assert.equal(availRes.status, 200);
  assert.equal(availRes.body.data.branch.timezone, "Asia/Kolkata");
  assert.equal(availRes.body.data.branch.slotIntervalMinutes, 15);
  assert.equal(availRes.body.data.totalDurationMinutes, 75);
  assert.equal(availRes.body.data.totalPrice, 750.25);
  assert.ok(availRes.body.data.slots.length > 0);
  // Cannot offer 11:00 (would end at 12:15 across 12:00-13:00 break)
  const elevenAmUtc = (
    await localTimeToUtc(clock.target_date, "11:00:00", "Asia/Kolkata")
  ).toISOString();
  assert.equal(
    availRes.body.data.slots.some((s) => s.scheduledStart === elevenAmUtc),
    false,
  );

  // 1. Single-service booking
  const singleStart = await localTimeToUtc(
    clock.target_date,
    "09:00:00",
    "Asia/Kolkata",
  );
  const singleRes = await apiRequest<{
    data: {
      id: string;
      bookingNumber: string;
      status: string;
      totalPrice: number;
      totalDurationMinutes: number;
      scheduledStart: string;
      scheduledEnd: string;
      services: Array<{
        id: string;
        branchServiceId: string;
        name: string;
        price: number;
        durationMinutes: number;
        serviceOrder: number;
        scheduledStart: string;
        scheduledEnd: string;
      }>;
    };
  }>(`/api/v1/branches/${fixture.branchId}/appointments`, {
    method: "POST",
    userId: customerId,
    body: {
      branchServiceIds: [fixture.branchServiceIds[0]],
      scheduledStart: singleStart.toISOString(),
    },
  });
  assert.equal(singleRes.status, 201);
  assert.equal(singleRes.body.data.status, "confirmed");
  assert.equal(singleRes.body.data.totalPrice, 250.5);
  assert.equal(singleRes.body.data.totalDurationMinutes, 30);
  assert.equal(singleRes.body.data.services.length, 1);
  assert.equal(singleRes.body.data.services[0].name, "Consultation");
  assert.equal(singleRes.body.data.services[0].scheduledStart, singleStart.toISOString());
  assert.equal(
    singleRes.body.data.services[0].scheduledEnd,
    new Date(singleStart.getTime() + 30 * 60_000).toISOString(),
  );

  // Verify least-loaded deterministic tie-breaker picked min(staffId)
  const sortedStaffIds = fixture.staff.map((s) => s.branchStaffId).sort();
  const dbSingle = await prisma.appointment.findUniqueOrThrow({
    where: { id: singleRes.body.data.id },
    include: { appointmentServices: true, appointmentEvents: true },
  });
  assert.equal(dbSingle.assignedStaffId, null);
  assert.equal(dbSingle.appointmentServices[0].assignedStaffId, sortedStaffIds[0]);
  assert.equal(dbSingle.appointmentEvents.length, 1);
  assert.equal(dbSingle.appointmentEvents[0].eventType, "BOOKED");

  // 2. Multi-service booking (in reverse order [1, 0]) -> contiguous sequential times, least-loaded staff
  const multiStart = await localTimeToUtc(
    clock.target_date,
    "13:00:00",
    "Asia/Kolkata",
  );
  const multiRes = await apiRequest<{
    data: {
      id: string;
      totalPrice: number;
      totalDurationMinutes: number;
      scheduledStart: string;
      scheduledEnd: string;
      services: Array<{
        id: string;
        branchServiceId: string;
        name: string;
        price: number;
        durationMinutes: number;
        serviceOrder: number;
        scheduledStart: string;
        scheduledEnd: string;
      }>;
    };
  }>(`/api/v1/branches/${fixture.branchId}/appointments`, {
    method: "POST",
    userId: customerId,
    body: {
      branchServiceIds: [
        fixture.branchServiceIds[1],
        fixture.branchServiceIds[0],
      ],
      scheduledStart: multiStart.toISOString(),
    },
  });
  assert.equal(multiRes.status, 201);
  assert.equal(multiRes.body.data.totalPrice, 750.25);
  assert.equal(multiRes.body.data.totalDurationMinutes, 75);
  assert.equal(multiRes.body.data.services[0].serviceOrder, 0);
  assert.equal(multiRes.body.data.services[0].name, "Dental Cleaning");
  assert.equal(multiRes.body.data.services[0].durationMinutes, 45);
  assert.equal(multiRes.body.data.services[0].scheduledStart, multiStart.toISOString());
  assert.equal(
    multiRes.body.data.services[0].scheduledEnd,
    new Date(multiStart.getTime() + 45 * 60_000).toISOString(),
  );
  assert.equal(multiRes.body.data.services[1].serviceOrder, 1);
  assert.equal(multiRes.body.data.services[1].name, "Consultation");
  assert.equal(multiRes.body.data.services[1].durationMinutes, 30);
  assert.equal(
    multiRes.body.data.services[1].scheduledStart,
    new Date(multiStart.getTime() + 45 * 60_000).toISOString(),
  );
  assert.equal(
    multiRes.body.data.services[1].scheduledEnd,
    new Date(multiStart.getTime() + 75 * 60_000).toISOString(),
  );

  // Staff-1 had 1 booking, Staff-0 had 0 -> Staff-1 gets serviceOrder 0 (load 0 -> 1), Staff-0 had load 1 -> tie-break picks min staffId for serviceOrder 1
  const dbMultiServices = await prisma.appointmentService.findMany({
    where: { appointmentId: multiRes.body.data.id },
    orderBy: { serviceOrder: "asc" },
  });
  assert.equal(dbMultiServices[0].assignedStaffId, sortedStaffIds[1]);
  assert.equal(dbMultiServices[1].assignedStaffId, sortedStaffIds[0]);

  // 3. Mutate BranchService price & duration; booked snapshots must stay immutable
  await prisma.branchService.update({
    where: { id: fixture.branchServiceIds[0] },
    data: { price: "999.00", durationMinutes: 90 },
  });
  const detailAfterCatalogChange = await apiRequest<{
    data: { totalPrice: number; totalDurationMinutes: number; services: Array<{ price: number; durationMinutes: number }> };
  }>(`/api/v1/appointments/${singleRes.body.data.id}`, { userId: customerId });
  assert.equal(detailAfterCatalogChange.status, 200);
  assert.equal(detailAfterCatalogChange.body.data.totalPrice, 250.5);
  assert.equal(detailAfterCatalogChange.body.data.services[0].price, 250.5);
  assert.equal(detailAfterCatalogChange.body.data.services[0].durationMinutes, 30);

  // 4. Zero queue records or capacity reservations created
  assert.equal(
    await prisma.queueEntry.count({ where: { branchId: fixture.branchId } }),
    0,
  );
  assert.equal(
    await prisma.queueToken.count({ where: { userId: customerId } }),
    0,
  );
});

test("rejects tampering, invalid/foreign/inactive services, inactive branch/business, disabled appointments, operating hours, closures, cutoffs, and advance window", async () => {
  const tz = "America/New_York";
  const day2 = await getDbClockInfo(tz, 2);
  const closedDay = await getDbClockInfo(tz, 3);
  const pastDay = await getDbClockInfo(tz, -1);
  const farDay = await getDbClockInfo(tz, 45);
  const today = await getDbClockInfo(tz, 0);

  const closureStart = await localTimeToUtc(day2.target_date, "11:00:00", tz);
  const closureEnd = await localTimeToUtc(day2.target_date, "12:00:00", tz);

  const mainFixture = await createAppointmentBranchFixture("validation-main", {
    timezone: tz,
    bookingCutoffMinutes: 15,
    maxAdvanceBookingDays: 30,
    services: [
      { price: "50.00", durationMinutes: 30, isActive: true, appointmentEnabled: true },
      { price: "60.00", durationMinutes: 30, isActive: false, appointmentEnabled: true },
      { price: "70.00", durationMinutes: 30, isActive: true, appointmentEnabled: false },
    ],
    operatingHours: [
      { dayOfWeek: today.day_of_week, startTime: "00:00:00", endTime: "23:59:00" },
      { dayOfWeek: day2.day_of_week, startTime: "09:00:00", endTime: "15:00:00" },
      { dayOfWeek: closedDay.day_of_week, startTime: "09:00:00", endTime: "17:00:00", isClosed: true },
    ],
    closures: [
      { startsAt: closureStart, endsAt: closureEnd, reason: "Staff meeting" },
      { closureDate: closedDay.target_date, reason: "Holiday" },
    ],
    staffList: [
      {
        label: "only-staff",
        qualifiedServiceIndexes: [0, 1, 2],
        schedules: [
          { dayOfWeek: today.day_of_week, startTime: "00:00:00", endTime: "23:59:00" },
          { dayOfWeek: day2.day_of_week, startTime: "09:00:00", endTime: "15:00:00" },
          { dayOfWeek: closedDay.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
    ],
  });

  const foreignFixture = await createAppointmentBranchFixture("foreign", { timezone: tz });
  const inactiveBranch = await createAppointmentBranchFixture("inactive-branch", {
    branchActive: false,
  });
  const disabledApptBranch = await createAppointmentBranchFixture("disabled-appts", {
    acceptsAppointments: false,
  });
  const noStaffBranch = await createAppointmentBranchFixture("no-staff", {
    timezone: tz,
    operatingHours: [
      { dayOfWeek: day2.day_of_week, startTime: "09:00:00", endTime: "15:00:00" },
    ],
    staffList: [],
  });

  const customerId = await createUser("val-cust");
  const validStart = (
    await localTimeToUtc(day2.target_date, "09:00:00", tz)
  ).toISOString();

  // Unauthenticated requests across all protected appointment endpoints -> 401
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        body: { branchServiceIds: [mainFixture.branchServiceIds[0]], scheduledStart: validStart },
      })
    ).status,
    401,
  );
  for (const authCheck of [
    { method: "GET" as const, path: "/api/v1/appointments/me" },
    { method: "GET" as const, path: "/api/v1/appointments/me/upcoming" },
    { method: "GET" as const, path: "/api/v1/appointments/me/history" },
    { method: "GET" as const, path: `/api/v1/appointments/${randomUUID()}` },
    { method: "POST" as const, path: `/api/v1/appointments/${randomUUID()}/cancel`, body: {} },
    { method: "POST" as const, path: `/api/v1/appointments/${randomUUID()}/reschedule`, body: { scheduledStart: validStart } },
  ]) {
    assert.equal(
      (await apiRequest(authCheck.path, { method: authCheck.method, body: authCheck.body })).status,
      401,
      authCheck.path,
    );
  }
  assert.equal(
    (await apiRequest("/api/v1/appointments/not-a-uuid", { userId: customerId })).status,
    400,
  );
  assert.equal(
    (await apiRequest("/api/v1/appointments/me/history?page=0", { userId: customerId })).status,
    400,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/branches/${mainFixture.branchId}/appointment-slots?date=2026-02-30&branchServiceIds=${mainFixture.branchServiceIds[0]}`,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [mainFixture.branchServiceIds[0], mainFixture.branchServiceIds[0]],
          scheduledStart: validStart,
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [mainFixture.branchServiceIds[0]],
          scheduledStart: "2026-12-09T09:00:00", // missing timezone offset
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [mainFixture.branchServiceIds[0]],
          scheduledStart: validStart,
          price: 1,
        },
      })
    ).status,
    400,
  );

  // Foreign branch service & inactive/non-bookable service
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [foreignFixture.branchServiceIds[0]],
          scheduledStart: validStart,
        },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [mainFixture.branchServiceIds[1]],
          scheduledStart: validStart,
        },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [mainFixture.branchServiceIds[2]],
          scheduledStart: validStart,
        },
      })
    ).status,
    409,
  );

  // Inactive branch & disabled appointments
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${inactiveBranch.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [inactiveBranch.branchServiceIds[0]],
          scheduledStart: validStart,
        },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/branches/${disabledApptBranch.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [disabledApptBranch.branchServiceIds[0]],
          scheduledStart: validStart,
        },
      })
    ).status,
    409,
  );

  // No qualified staff -> 0 slots
  const noStaffAvail = await apiRequest<{ data: { slots: unknown[] } }>(
    `/api/v1/branches/${noStaffBranch.branchId}/appointment-slots?date=${day2.target_date}&branchServiceIds=${noStaffBranch.branchServiceIds[0]}`,
  );
  assert.equal(noStaffAvail.status, 200);
  assert.equal(noStaffAvail.body.data.slots.length, 0);

  // Outside operating hours, overlapping time-range closure, closed weekday, unaligned slot
  const tooEarly = (await localTimeToUtc(day2.target_date, "08:30:00", tz)).toISOString();
  const duringClosure = (await localTimeToUtc(day2.target_date, "10:45:00", tz)).toISOString();
  const unaligned = (await localTimeToUtc(day2.target_date, "09:05:00", tz)).toISOString();
  const onClosedDay = (await localTimeToUtc(closedDay.target_date, "10:00:00", tz)).toISOString();
  const onPastDay = (await localTimeToUtc(pastDay.target_date, "10:00:00", tz)).toISOString();
  const onFarDay = (await localTimeToUtc(farDay.target_date, "10:00:00", tz)).toISOString();

  assert.equal(
    (
      await apiRequest<{ status: string }>(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: { branchServiceIds: [mainFixture.branchServiceIds[0]], scheduledStart: tooEarly },
      })
    ).body.status,
    "OUTSIDE_OPERATING_HOURS",
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: { branchServiceIds: [mainFixture.branchServiceIds[0]], scheduledStart: duringClosure },
      })
    ).body.status,
    "OUTSIDE_OPERATING_HOURS",
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: { branchServiceIds: [mainFixture.branchServiceIds[0]], scheduledStart: unaligned },
      })
    ).body.status,
    "INVALID_SLOT_ALIGNMENT",
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: { branchServiceIds: [mainFixture.branchServiceIds[0]], scheduledStart: onClosedDay },
      })
    ).body.status,
    "OUTSIDE_OPERATING_HOURS",
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: { branchServiceIds: [mainFixture.branchServiceIds[0]], scheduledStart: onPastDay },
      })
    ).body.status,
    "OUTSIDE_BOOKING_WINDOW",
  );
  assert.equal(
    (
      await apiRequest<{ status: string }>(`/api/v1/branches/${mainFixture.branchId}/appointments`, {
        method: "POST",
        userId: customerId,
        body: { branchServiceIds: [mainFixture.branchServiceIds[0]], scheduledStart: onFarDay },
      })
    ).body.status,
    "OUTSIDE_BOOKING_WINDOW",
  );

  // Booking cutoff (next 15m boundary within <15m of now)
  const nowMs = today.utc_now.getTime();
  const nextGridMs = Math.ceil((nowMs + 60_000) / (15 * 60_000)) * (15 * 60_000);
  if (nextGridMs - nowMs < 15 * 60_000) {
    const cutoffRes = await apiRequest<{ status: string }>(
      `/api/v1/branches/${mainFixture.branchId}/appointments`,
      {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [mainFixture.branchServiceIds[0]],
          scheduledStart: new Date(nextGridMs).toISOString(),
        },
      },
    );
    assert.equal(cutoffRes.status, 409);
    assert.equal(cutoffRes.body.status, "BOOKING_CUTOFF_PASSED");
  }
});

test("concurrent conflicting bookings, overlap prevention, PostgreSQL exclusion constraint, and idempotency", async () => {
  const tz = "Asia/Kolkata";
  const clock = await getDbClockInfo(tz, 2);
  const oneStaffFixture = await createAppointmentBranchFixture("conc-1", {
    timezone: tz,
    services: [{ price: "200.00", durationMinutes: 30 }],
    operatingHours: [
      { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
    ],
    staffList: [
      {
        label: "solo",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
    ],
  });

  const twoStaffFixture = await createAppointmentBranchFixture("conc-2", {
    timezone: tz,
    services: [{ price: "200.00", durationMinutes: 30 }],
    operatingHours: [
      { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
    ],
    staffList: [
      {
        label: "s1",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
      {
        label: "s2",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
    ],
  });

  const c1 = await createUser("conc-c1");
  const c2 = await createUser("conc-c2");
  const c3 = await createUser("conc-c3");
  const slot10 = (await localTimeToUtc(clock.target_date, "10:00:00", tz)).toISOString();
  const slot1015 = (await localTimeToUtc(clock.target_date, "10:15:00", tz)).toISOString();

  // Single staff: 2 concurrent requests for same slot -> [201, 409]
  const [r1, r2] = await Promise.all([
    apiRequest<{ status?: string; data?: { id: string } }>(
      `/api/v1/branches/${oneStaffFixture.branchId}/appointments`,
      {
        method: "POST",
        userId: c1,
        body: { branchServiceIds: [oneStaffFixture.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
    apiRequest<{ status?: string; data?: { id: string } }>(
      `/api/v1/branches/${oneStaffFixture.branchId}/appointments`,
      {
        method: "POST",
        userId: c2,
        body: { branchServiceIds: [oneStaffFixture.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);

  // Overlapping 10:15 slot is also blocked
  const overlapRes = await apiRequest<{ status: string }>(
    `/api/v1/branches/${oneStaffFixture.branchId}/appointments`,
    {
      method: "POST",
      userId: c3,
      body: { branchServiceIds: [oneStaffFixture.branchServiceIds[0]], scheduledStart: slot1015 },
    },
  );
  assert.equal(overlapRes.status, 409);
  assert.equal(overlapRes.body.status, "SLOT_UNAVAILABLE");

  // Availability no longer lists 10:00 or 10:15
  const availAfter = await apiRequest<{ data: { slots: Array<{ scheduledStart: string }> } }>(
    `/api/v1/branches/${oneStaffFixture.branchId}/appointment-slots?date=${clock.target_date}&branchServiceIds=${oneStaffFixture.branchServiceIds[0]}`,
  );
  assert.equal(
    availAfter.body.data.slots.some((s) => s.scheduledStart === slot10 || s.scheduledStart === slot1015),
    false,
  );

  // Direct DB exclusion constraint check (23P01)
  const winnerApptId = r1.status === 201 ? r1.body.data!.id : r2.body.data!.id;
  await assert.rejects(
    prisma.appointment.create({
      data: {
        userId: c3,
        branchId: oneStaffFixture.branchId,
        bookingNumber: `${prefix}-raw-excl`,
        scheduledStart: new Date(slot1015),
        scheduledEnd: new Date(new Date(slot1015).getTime() + 30 * 60_000),
        totalPrice: "200.00",
        totalDurationMinutes: 30,
        status: "confirmed",
        appointmentServices: {
          create: {
            branchServiceId: oneStaffFixture.branchServiceIds[0],
            serviceNameSnapshot: "Raw",
            price: "200.00",
            durationMinutes: 30,
            serviceOrder: 0,
            scheduledStart: new Date(slot1015),
            scheduledEnd: new Date(new Date(slot1015).getTime() + 30 * 60_000),
            assignedStaffId: oneStaffFixture.staff[0].branchStaffId,
          },
        },
      },
    }),
    /23P01|excl_staff_appointment_service_no_overlap/,
  );
  assert.equal(
    await prisma.appointment.count({ where: { branchId: oneStaffFixture.branchId } }),
    1,
  );
  assert.ok(winnerApptId);

  // Two staff: 3 concurrent requests -> 2 succeed (assigned to distinct staff) + 1 fails 409
  const threeResults = await Promise.all([
    apiRequest<{ data?: { id: string } }>(
      `/api/v1/branches/${twoStaffFixture.branchId}/appointments`,
      {
        method: "POST",
        userId: c1,
        body: { branchServiceIds: [twoStaffFixture.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
    apiRequest<{ data?: { id: string } }>(
      `/api/v1/branches/${twoStaffFixture.branchId}/appointments`,
      {
        method: "POST",
        userId: c2,
        body: { branchServiceIds: [twoStaffFixture.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
    apiRequest<{ data?: { id: string } }>(
      `/api/v1/branches/${twoStaffFixture.branchId}/appointments`,
      {
        method: "POST",
        userId: c3,
        body: { branchServiceIds: [twoStaffFixture.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
  ]);
  assert.deepEqual(threeResults.map((r) => r.status).sort(), [201, 201, 409]);

  // Idempotency: concurrent replay with same key & payload, then conflict with different payload
  const idemKey = `idem-${randomUUID()}`;
  const slot14 = (await localTimeToUtc(clock.target_date, "14:00:00", tz)).toISOString();
  const slot15 = (await localTimeToUtc(clock.target_date, "15:00:00", tz)).toISOString();
  const [i1, i2] = await Promise.all([
    apiRequest<{ data: { id: string; bookingNumber: string } }>(
      `/api/v1/branches/${oneStaffFixture.branchId}/appointments`,
      {
        method: "POST",
        userId: c1,
        body: {
          branchServiceIds: [oneStaffFixture.branchServiceIds[0]],
          scheduledStart: slot14,
          idempotencyKey: idemKey,
        },
      },
    ),
    apiRequest<{ data: { id: string; bookingNumber: string } }>(
      `/api/v1/branches/${oneStaffFixture.branchId}/appointments`,
      {
        method: "POST",
        userId: c1,
        body: {
          branchServiceIds: [oneStaffFixture.branchServiceIds[0]],
          scheduledStart: slot14,
          idempotencyKey: idemKey,
        },
      },
    ),
  ]);
  assert.deepEqual([i1.status, i2.status].sort(), [200, 201]);
  assert.equal(i1.body.data.id, i2.body.data.id);
  assert.equal(i1.body.data.bookingNumber, i2.body.data.bookingNumber);

  const idemConflict = await apiRequest<{ status: string }>(
    `/api/v1/branches/${oneStaffFixture.branchId}/appointments`,
    {
      method: "POST",
      userId: c1,
      body: {
        branchServiceIds: [oneStaffFixture.branchServiceIds[0]],
        scheduledStart: slot15,
        idempotencyKey: idemKey,
      },
    },
  );
  assert.equal(idemConflict.status, 409);
  assert.equal(idemConflict.body.status, "IDEMPOTENCY_KEY_CONFLICT");
});

test("listing, upcoming compatibility, history pagination, ownership isolation, and privacy", async () => {
  const tz = "Asia/Kolkata";
  const clock = await getDbClockInfo(tz, 3);
  const fixture = await createAppointmentBranchFixture("queries", {
    timezone: tz,
    services: [{ name: "Checkup", price: "150.00", durationMinutes: 30 }],
    operatingHours: [
      { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "18:00:00" },
    ],
    staffList: [
      {
        label: "qstaff",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "18:00:00" },
        ],
      },
    ],
  });

  const custA = await createUser("query-a");
  const custB = await createUser("query-b");
  const t1 = await localTimeToUtc(clock.target_date, "11:00:00", tz);
  const t2 = await localTimeToUtc(clock.target_date, "09:30:00", tz);
  const t3 = await localTimeToUtc(clock.target_date, "13:00:00", tz);

  const b1 = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: custA,
      body: { branchServiceIds: [fixture.branchServiceIds[0]], scheduledStart: t1.toISOString() },
    },
  );
  const b2 = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: custA,
      body: { branchServiceIds: [fixture.branchServiceIds[0]], scheduledStart: t2.toISOString() },
    },
  );
  const b3 = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: custB,
      body: { branchServiceIds: [fixture.branchServiceIds[0]], scheduledStart: t3.toISOString() },
    },
  );
  assert.equal(b1.status, 201);
  assert.equal(b2.status, 201);
  assert.equal(b3.status, 201);

  // /appointments/me/upcoming preserves single-object format (earliest first -> b2 at 09:30)
  const upcomingRes = await apiRequest<{ data: { id: string } }>(
    "/api/v1/appointments/me/upcoming",
    { userId: custA },
  );
  assert.equal(upcomingRes.status, 200);
  assert.equal(upcomingRes.body.data.id, b2.body.data.id);

  // /appointments/me paginated ascending
  const listRes = await apiRequest<{
    data: { items: Array<{ id: string }>; pagination: { total: number } };
  }>("/api/v1/appointments/me?page=1&limit=10", { userId: custA });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data.pagination.total, 2);
  assert.deepEqual(
    listRes.body.data.items.map((i) => i.id),
    [b2.body.data.id, b1.body.data.id],
  );

  // Detail ownership & privacy
  const detailA = await apiRequest<{ data: Record<string, unknown> }>(
    `/api/v1/appointments/${b1.body.data.id}`,
    { userId: custA },
  );
  assert.equal(detailA.status, 200);
  assert.equal("assignedStaffId" in detailA.body.data, false);
  assert.equal("idempotencyKey" in detailA.body.data, false);
  assert.equal("requestFingerprint" in detailA.body.data, false);
  assert.equal("appointmentEvents" in detailA.body.data, false);

  // Cross-customer and nonexistent return identical 404
  const crossDetail = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${b1.body.data.id}`,
    { userId: custB },
  );
  const missingDetail = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${randomUUID()}`,
    { userId: custB },
  );
  assert.equal(crossDetail.status, 404);
  assert.equal(missingDetail.status, 404);
  assert.deepEqual(crossDetail.body, missingDetail.body);

  // Past confirmed appointment is NOT automatically missed and NOT in history
  const pastConfirmed = await prisma.appointment.create({
    data: {
      userId: custA,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-past-confirmed`,
      scheduledStart: new Date(Date.now() - 24 * 60 * 60_000),
      scheduledEnd: new Date(Date.now() - 23 * 60 * 60_000),
      totalPrice: "150.00",
      totalDurationMinutes: 30,
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceIds[0],
          serviceNameSnapshot: "Checkup",
          price: "150.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: new Date(Date.now() - 24 * 60 * 60_000),
          scheduledEnd: new Date(Date.now() - 23 * 60 * 60_000),
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(pastConfirmed.id);

  // Terminal appointments for history pagination (newest first)
  const completed1 = await prisma.appointment.create({
    data: {
      userId: custA,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-hist-1`,
      scheduledStart: new Date(Date.now() - 48 * 60 * 60_000),
      scheduledEnd: new Date(Date.now() - 47 * 60 * 60_000),
      totalPrice: "150.00",
      totalDurationMinutes: 30,
      status: "completed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceIds[0],
          serviceNameSnapshot: "Checkup",
          price: "150.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: new Date(Date.now() - 48 * 60 * 60_000),
          scheduledEnd: new Date(Date.now() - 47 * 60 * 60_000),
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(completed1.id);

  // Cancel b1 -> now in history (newest)
  const cancelB1 = await apiRequest(`/api/v1/appointments/${b1.body.data.id}/cancel`, {
    method: "POST",
    userId: custA,
    body: { reason: "Change of plans" },
  });
  assert.equal(cancelB1.status, 200);

  const histPage1 = await apiRequest<{
    data: {
      items: Array<{ id: string; status: string }>;
      pagination: { total: number; totalPages: number; hasNext: boolean };
    };
  }>("/api/v1/appointments/me/history?page=1&limit=1", { userId: custA });
  assert.equal(histPage1.status, 200);
  assert.equal(histPage1.body.data.pagination.total, 2);
  assert.equal(histPage1.body.data.pagination.totalPages, 2);
  assert.equal(histPage1.body.data.pagination.hasNext, true);
  assert.equal(histPage1.body.data.items[0].id, b1.body.data.id);

  const histPage2 = await apiRequest<{
    data: {
      items: Array<{ id: string; status: string }>;
      pagination: { hasNext: boolean };
    };
  }>("/api/v1/appointments/me/history?page=2&limit=1", { userId: custA });
  assert.equal(histPage2.status, 200);
  assert.equal(histPage2.body.data.pagination.hasNext, false);
  assert.equal(histPage2.body.data.items[0].id, completed1.id);
});

test("cancellation cutoffs, idempotent retry, status checks, and rescheduling in-place + concurrency + snapshot preservation", async () => {
  const tz = "Asia/Kolkata";
  const clockDay2 = await getDbClockInfo(tz, 2);
  const clockToday = await getDbClockInfo(tz, 0);

  const fixture = await createAppointmentBranchFixture("cancel-resched", {
    timezone: tz,
    bookingCutoffMinutes: 15,
    cancellationCutoffMinutes: 60,
    reschedulingCutoffMinutes: 60,
    services: [
      { name: "Svc A", price: "120.00", durationMinutes: 30 },
      { name: "Svc B", price: "180.00", durationMinutes: 30 },
    ],
    operatingHours: [
      { dayOfWeek: clockToday.day_of_week, startTime: "00:00:00", endTime: "23:59:00" },
      { dayOfWeek: clockDay2.day_of_week, startTime: "09:00:00", endTime: "18:00:00" },
    ],
    staffList: [
      {
        label: "cr-staff",
        qualifiedServiceIndexes: [0, 1],
        schedules: [
          { dayOfWeek: clockToday.day_of_week, startTime: "00:00:00", endTime: "23:59:00" },
          { dayOfWeek: clockDay2.day_of_week, startTime: "09:00:00", endTime: "18:00:00" },
        ],
      },
    ],
  });

  const custA = await createUser("cr-cust-a");
  const custB = await createUser("cr-cust-b");

  const start10 = await localTimeToUtc(clockDay2.target_date, "10:00:00", tz);
  const start1030 = await localTimeToUtc(clockDay2.target_date, "10:30:00", tz);
  const start12 = await localTimeToUtc(clockDay2.target_date, "12:00:00", tz);

  // Book multi-service at 10:00 (10:00-11:00)
  const booked = await apiRequest<{
    data: {
      id: string;
      bookingNumber: string;
      totalPrice: number;
      totalDurationMinutes: number;
      services: Array<{ id: string; price: number; durationMinutes: number }>;
    };
  }>(`/api/v1/branches/${fixture.branchId}/appointments`, {
    method: "POST",
    userId: custA,
    body: {
      branchServiceIds: [fixture.branchServiceIds[0], fixture.branchServiceIds[1]],
      scheduledStart: start10.toISOString(),
    },
  });
  assert.equal(booked.status, 201);
  const apptId = booked.body.data.id;
  const origSvcIds = booked.body.data.services.map((s) => s.id);

  // Mutate catalog price/duration; reschedule must preserve original snapshots
  await prisma.branchService.update({
    where: { id: fixture.branchServiceIds[0] },
    data: { price: "999.00", durationMinutes: 60 },
  });

  // Cross-customer cancel/reschedule rejected with 404
  assert.equal(
    (
      await apiRequest(`/api/v1/appointments/${apptId}/cancel`, {
        method: "POST",
        userId: custB,
        body: {},
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/appointments/${apptId}/reschedule`, {
        method: "POST",
        userId: custB,
        body: { scheduledStart: start12.toISOString() },
      })
    ).status,
    404,
  );

  // Reschedule shifting overlapping multi-service from 10:00-11:00 to 10:30-11:30 for same single staff!
  const reschedShift = await apiRequest<{
    data: {
      id: string;
      bookingNumber: string;
      totalPrice: number;
      totalDurationMinutes: number;
      scheduledStart: string;
      scheduledEnd: string;
      services: Array<{
        id: string;
        price: number;
        durationMinutes: number;
        scheduledStart: string;
        scheduledEnd: string;
      }>;
    };
  }>(`/api/v1/appointments/${apptId}/reschedule`, {
    method: "POST",
    userId: custA,
    body: { scheduledStart: start1030.toISOString() },
  });
  assert.equal(reschedShift.status, 200);
  assert.equal(reschedShift.body.data.id, apptId);
  assert.equal(reschedShift.body.data.bookingNumber, booked.body.data.bookingNumber);
  assert.deepEqual(
    reschedShift.body.data.services.map((s) => s.id),
    origSvcIds,
  );
  assert.equal(reschedShift.body.data.totalPrice, 300);
  assert.equal(reschedShift.body.data.totalDurationMinutes, 60);
  assert.equal(reschedShift.body.data.services[0].price, 120);
  assert.equal(reschedShift.body.data.services[0].durationMinutes, 30);
  assert.equal(reschedShift.body.data.scheduledStart, start1030.toISOString());

  // Rescheduling into an unavailable slot (outside operating hours & occupied slot) fails 409 without mutating appointment
  const outsideHoursTarget = await localTimeToUtc(clockDay2.target_date, "17:30:00", tz);
  const badReschedHours = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${apptId}/reschedule`,
    {
      method: "POST",
      userId: custA,
      body: { scheduledStart: outsideHoursTarget.toISOString() },
    },
  );
  assert.equal(badReschedHours.status, 409);
  assert.equal(badReschedHours.body.status, "OUTSIDE_OPERATING_HOURS");

  const start14 = await localTimeToUtc(clockDay2.target_date, "14:00:00", tz);
  const occupiedBook = await apiRequest(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: custB,
      body: {
        branchServiceIds: [fixture.branchServiceIds[0]],
        scheduledStart: start14.toISOString(),
      },
    },
  );
  assert.equal(occupiedBook.status, 201);
  const badReschedOccupied = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${apptId}/reschedule`,
    {
      method: "POST",
      userId: custA,
      body: { scheduledStart: start14.toISOString() },
    },
  );
  assert.equal(badReschedOccupied.status, 409);
  assert.equal(badReschedOccupied.body.status, "SLOT_UNAVAILABLE");

  // Concurrent reschedule to 12:00 + booking by custB at 12:00 -> exactly one wins 12:00!
  const [crResched, crBook] = await Promise.all([
    apiRequest(`/api/v1/appointments/${apptId}/reschedule`, {
      method: "POST",
      userId: custA,
      body: { scheduledStart: start12.toISOString() },
    }),
    apiRequest(`/api/v1/branches/${fixture.branchId}/appointments`, {
      method: "POST",
      userId: custB,
      body: {
        branchServiceIds: [fixture.branchServiceIds[1]],
        scheduledStart: start12.toISOString(),
      },
    }),
  ]);
  const reschedWon = crResched.status === 200 && crBook.status === 409;
  const bookWon = crResched.status === 409 && crBook.status === 201;
  assert.ok(
    reschedWon || bookWon,
    `Expected [200, 409] or [409, 201], got [${crResched.status}, ${crBook.status}]`,
  );

  // Cancel before cutoff + idempotent retry + free slot
  const cancelRes = await apiRequest<{
    data: { status: string; cancellationReason: string; cancellationNotes: string };
  }>(`/api/v1/appointments/${apptId}/cancel`, {
    method: "POST",
    userId: custA,
    body: { reason: "Travel", notes: "Flight delayed" },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.body.data.status, "cancelled");
  assert.equal(cancelRes.body.data.cancellationReason, "Travel");
  assert.equal(cancelRes.body.data.cancellationNotes, "Flight delayed");

  const cancelRetry = await apiRequest<{ data: { status: string } }>(
    `/api/v1/appointments/${apptId}/cancel`,
    { method: "POST", userId: custA, body: { reason: "Retry" } },
  );
  assert.equal(cancelRetry.status, 200);
  assert.equal(cancelRetry.body.data.status, "cancelled");

  // Re-booking cancelled slot succeeds because is_active_slot flipped to false
  const rebookCancelled = await apiRequest(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: custB,
      body: {
        branchServiceIds: [fixture.branchServiceIds[1]],
        scheduledStart: start1030.toISOString(),
      },
    },
  );
  assert.equal(rebookCancelled.status, 201);

  // Cutoff rejections: appointment 30m from now (< 60m cutoff) cannot be cancelled or rescheduled
  const soonStart = new Date(clockToday.utc_now.getTime() + 30 * 60_000);
  const soonAppt = await prisma.appointment.create({
    data: {
      userId: custA,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-soon`,
      scheduledStart: soonStart,
      scheduledEnd: new Date(soonStart.getTime() + 30 * 60_000),
      totalPrice: "180.00",
      totalDurationMinutes: 30,
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceIds[1],
          serviceNameSnapshot: "Svc B",
          price: "180.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: soonStart,
          scheduledEnd: new Date(soonStart.getTime() + 30 * 60_000),
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(soonAppt.id);

  const lateCancel = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${soonAppt.id}/cancel`,
    { method: "POST", userId: custA, body: {} },
  );
  assert.equal(lateCancel.status, 409);
  assert.equal(lateCancel.body.status, "CANCELLATION_CUTOFF_PASSED");

  const lateResched = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${soonAppt.id}/reschedule`,
    {
      method: "POST",
      userId: custA,
      body: { scheduledStart: (await localTimeToUtc(clockDay2.target_date, "15:00:00", tz)).toISOString() },
    },
  );
  assert.equal(lateResched.status, 409);
  assert.equal(lateResched.body.status, "RESCHEDULING_CUTOFF_PASSED");

  // Completed appointment cannot be cancelled
  const completedAppt = await prisma.appointment.create({
    data: {
      userId: custA,
      branchId: fixture.branchId,
      bookingNumber: `${prefix}-completed-cancel`,
      scheduledStart: start10,
      scheduledEnd: start1030,
      totalPrice: "180.00",
      totalDurationMinutes: 30,
      status: "completed",
      appointmentServices: {
        create: {
          branchServiceId: fixture.branchServiceIds[1],
          serviceNameSnapshot: "Svc B",
          price: "180.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: start10,
          scheduledEnd: start1030,
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(completedAppt.id);

  const cancelCompleted = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${completedAppt.id}/cancel`,
    { method: "POST", userId: custA, body: {} },
  );
  assert.equal(cancelCompleted.status, 409);
  assert.equal(cancelCompleted.body.status, "INVALID_APPOINTMENT_STATUS");
});

test("check-in uses per-service scheduledStart, partially checked-in appointments reject cancel and reschedule, and queue entries stay untouched", async () => {
  const tz = "Asia/Kolkata";
  const clockToday = await getDbClockInfo(tz, 0);
  const clockDay2 = await getDbClockInfo(tz, 2);

  const fixture = await createAppointmentBranchFixture("checkin-link", {
    timezone: tz,
    bookingCutoffMinutes: 0,
    cancellationCutoffMinutes: 0,
    reschedulingCutoffMinutes: 0,
    services: [
      { name: "First Svc", price: "100.00", durationMinutes: 45 },
      { name: "Second Svc", price: "150.00", durationMinutes: 30 },
    ],
    operatingHours: [
      { dayOfWeek: clockToday.day_of_week, startTime: "00:00:00", endTime: "23:59:00" },
      { dayOfWeek: clockDay2.day_of_week, startTime: "09:00:00", endTime: "18:00:00" },
    ],
    staffList: [
      {
        label: "mgr",
        qualifiedServiceIndexes: [0, 1],
        schedules: [
          { dayOfWeek: clockToday.day_of_week, startTime: "00:00:00", endTime: "23:59:00" },
          { dayOfWeek: clockDay2.day_of_week, startTime: "09:00:00", endTime: "18:00:00" },
        ],
        roles: [QueueStaffRole.BRANCH_MANAGER],
      },
    ],
  });
  const queueInfo = await setupOpenVisitQueue(fixture, tz);
  const cust = await createUser("ci-cust");

  // Book for day 2, then reschedule to day 2 +1h, verify check-in rejects too early
  const day2Start = await localTimeToUtc(clockDay2.target_date, "10:00:00", tz);
  const day2Later = await localTimeToUtc(clockDay2.target_date, "11:00:00", tz);
  const booked = await apiRequest<{
    data: { id: string; services: Array<{ id: string }> };
  }>(`/api/v1/branches/${fixture.branchId}/appointments`, {
    method: "POST",
    userId: cust,
    body: {
      branchServiceIds: fixture.branchServiceIds,
      scheduledStart: day2Start.toISOString(),
    },
  });
  assert.equal(booked.status, 201);
  const apptId = booked.body.data.id;
  const [svc1Id, svc2Id] = booked.body.data.services.map((s) => s.id);

  // Check-in before reschedule -> TOO EARLY
  const earlyCheckIn = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}/services/${svc1Id}/check-in`,
    { method: "POST", userId: fixture.staff[0].userId },
  );
  assert.equal(earlyCheckIn.status, 409);
  assert.equal(earlyCheckIn.body.status, "CHECK_IN_TOO_EARLY");

  // Reschedule still succeeds before check-in
  const resched1 = await apiRequest(
    `/api/v1/appointments/${apptId}/reschedule`,
    {
      method: "POST",
      userId: cust,
      body: { scheduledStart: day2Later.toISOString() },
    },
  );
  assert.equal(resched1.status, 200);

  // Move appointment to "now" (in DB via future-valid reschedule or direct start for check-in window) so svc1 is now and svc2 is +45m (> 15m early check-in window!)
  const nowUtc = (await getDbClockInfo(tz, 0)).utc_now;
  await prisma.appointment.update({
    where: { id: apptId },
    data: {
      scheduledStart: nowUtc,
      scheduledEnd: new Date(nowUtc.getTime() + 75 * 60_000),
    },
  });
  await prisma.appointmentService.update({
    where: { id: svc1Id },
    data: {
      scheduledStart: nowUtc,
      scheduledEnd: new Date(nowUtc.getTime() + 45 * 60_000),
    },
  });
  await prisma.appointmentService.update({
    where: { id: svc2Id },
    data: {
      scheduledStart: new Date(nowUtc.getTime() + 45 * 60_000),
      scheduledEnd: new Date(nowUtc.getTime() + 75 * 60_000),
    },
  });

  // Service 2 at now + 45m must fail CHECK_IN_TOO_EARLY (even though Appointment.scheduledStart is now!)
  const svc2TooEarly = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}/services/${svc2Id}/check-in`,
    { method: "POST", userId: fixture.staff[0].userId },
  );
  assert.equal(svc2TooEarly.status, 409);
  assert.equal(svc2TooEarly.body.status, "CHECK_IN_TOO_EARLY");

  // Service 1 at now checks in successfully
  const svc1CheckIn = await apiRequest<{
    data: { entry: { id: string; status: string }; token: { display: string } };
  }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/${apptId}/services/${svc1Id}/check-in`,
    { method: "POST", userId: fixture.staff[0].userId },
  );
  assert.equal(svc1CheckIn.status, 200);
  const entryId = svc1CheckIn.body.data.entry.id;

  // Detail endpoint includes customer-visible check-in summary without internal staff fields
  const detailCheckedIn = await apiRequest<{
    data: {
      services: Array<{
        checkedIn: boolean;
        checkIn: { queueEntryId: string; token: { tokenDisplay: string } } | null;
      }>;
    };
  }>(`/api/v1/appointments/${apptId}`, { userId: cust });
  assert.equal(detailCheckedIn.status, 200);
  assert.equal(detailCheckedIn.body.data.services[0].checkedIn, true);
  assert.equal(detailCheckedIn.body.data.services[0].checkIn?.queueEntryId, entryId);
  assert.equal(detailCheckedIn.body.data.services[1].checkedIn, false);

  // Partially checked-in appointment rejects BOTH cancel and reschedule with 409 APPOINTMENT_ALREADY_CHECKED_IN
  const cancelCheckedIn = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${apptId}/cancel`,
    { method: "POST", userId: cust, body: { reason: "Cancel after check-in" } },
  );
  assert.equal(cancelCheckedIn.status, 409);
  assert.equal(cancelCheckedIn.body.status, "APPOINTMENT_ALREADY_CHECKED_IN");

  const reschedCheckedIn = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${apptId}/reschedule`,
    { method: "POST", userId: cust, body: { scheduledStart: day2Start.toISOString() } },
  );
  assert.equal(reschedCheckedIn.status, 409);
  assert.equal(reschedCheckedIn.body.status, "APPOINTMENT_ALREADY_CHECKED_IN");

  // Queue entry and reservedCount remain untouched
  const queueEntryRow = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: entryId },
    select: { status: true, capacityReserved: true },
  });
  assert.deepEqual(queueEntryRow, { status: "WAITING", capacityReserved: true });
  assert.equal(
    (
      await prisma.queueSessionLane.findUniqueOrThrow({
        where: { id: queueInfo.sessionLaneId },
        select: { reservedCount: true },
      })
    ).reservedCount,
    1,
  );

  // Even after queue entry becomes terminal (CANCELLED by staff), cancel/reschedule of appointment still rejects 409 APPOINTMENT_ALREADY_CHECKED_IN
  const staffCancelEntry = await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/queue/entries/${entryId}/cancel`,
    {
      method: "POST",
      userId: fixture.staff[0].userId,
      body: { reason: "Customer left queue" },
    },
  );
  assert.equal(staffCancelEntry.status, 200);

  const cancelAfterTerminalEntry = await apiRequest<{ status: string }>(
    `/api/v1/appointments/${apptId}/cancel`,
    { method: "POST", userId: cust, body: {} },
  );
  assert.equal(cancelAfterTerminalEntry.status, 409);
  assert.equal(
    cancelAfterTerminalEntry.body.status,
    "APPOINTMENT_ALREADY_CHECKED_IN",
  );
});

test("branch timezone midnight boundary maps to correct local weekday, operating hours, and closures", async () => {
  const tz = "Asia/Kolkata"; // UTC+05:30
  const clockDay2 = await getDbClockInfo(tz, 2);
  // 00:30 local on day+2 in Asia/Kolkata is 19:00 UTC on day+1!
  const midnightHalfPastUtc = await localTimeToUtc(
    clockDay2.target_date,
    "00:30:00",
    tz,
  );
  // Verify UTC date differs from local date in Asia/Kolkata
  assert.notEqual(
    midnightHalfPastUtc.toISOString().slice(0, 10),
    clockDay2.target_date,
  );

  const fixture = await createAppointmentBranchFixture("tz-midnight", {
    timezone: tz,
    services: [{ name: "Night Consult", price: "200.00", durationMinutes: 30 }],
    // Only open on clockDay2.day_of_week 00:00-02:00 local (NOT on day+1)
    operatingHours: [
      { dayOfWeek: clockDay2.day_of_week, startTime: "00:00:00", endTime: "02:00:00" },
    ],
    staffList: [
      {
        label: "night-doc",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clockDay2.day_of_week, startTime: "00:00:00", endTime: "02:00:00" },
        ],
      },
    ],
  });

  const cust = await createUser("tz-cust");

  // Availability on local date clockDay2.target_date includes 00:30 IST (= 19:00Z previous UTC day)
  const avail = await apiRequest<{ data: { slots: Array<{ scheduledStart: string }> } }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${clockDay2.target_date}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.equal(avail.status, 200);
  assert.equal(
    avail.body.data.slots.some(
      (s) => s.scheduledStart === midnightHalfPastUtc.toISOString(),
    ),
    true,
  );

  // Booking at 19:00Z (00:30 IST next day) succeeds using local dayOfWeek
  const book = await apiRequest<{ status?: string; data?: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: cust,
      body: {
        branchServiceIds: [fixture.branchServiceIds[0]],
        scheduledStart: midnightHalfPastUtc.toISOString(),
      },
    },
  );
  assert.equal(book.status, 201);
});

test("advisory lock serializes concurrent bookings and reschedules across uppercase and lowercase branch UUIDs", async () => {
  const tz = "Asia/Kolkata";
  const clock = await getDbClockInfo(tz, 2);

  const twoStaff = await createAppointmentBranchFixture("uuid-case-2", {
    timezone: tz,
    services: [{ name: "Consult", price: "200.00", durationMinutes: 30 }],
    operatingHours: [
      { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
    ],
    staffList: [
      {
        label: "s1",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
      {
        label: "s2",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
    ],
  });

  const oneStaff = await createAppointmentBranchFixture("uuid-case-1", {
    timezone: tz,
    services: [{ name: "Consult", price: "200.00", durationMinutes: 30 }],
    operatingHours: [
      { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
    ],
    staffList: [
      {
        label: "solo",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
    ],
  });

  const c1 = await createUser("case-c1");
  const c2 = await createUser("case-c2");
  const slot10 = (await localTimeToUtc(clock.target_date, "10:00:00", tz)).toISOString();
  const slot11 = (await localTimeToUtc(clock.target_date, "11:00:00", tz)).toISOString();

  // 1. Concurrent bookings using UPPERCASE vs lowercase branchId on 2-staff branch:
  // serialized lock lets the second request observe first assignment and pick the second staff.
  const [upRes, lowRes] = await Promise.all([
    apiRequest<{ data: { id: string } }>(
      `/api/v1/branches/${twoStaff.branchId.toUpperCase()}/appointments`,
      {
        method: "POST",
        userId: c1,
        body: { branchServiceIds: [twoStaff.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
    apiRequest<{ data: { id: string } }>(
      `/api/v1/branches/${twoStaff.branchId.toLowerCase()}/appointments`,
      {
        method: "POST",
        userId: c2,
        body: { branchServiceIds: [twoStaff.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
  ]);
  assert.equal(upRes.status, 201);
  assert.equal(lowRes.status, 201);

  const [upSvc, lowSvc] = await Promise.all([
    prisma.appointmentService.findFirstOrThrow({
      where: { appointmentId: upRes.body.data.id },
      select: { assignedStaffId: true },
    }),
    prisma.appointmentService.findFirstOrThrow({
      where: { appointmentId: lowRes.body.data.id },
      select: { assignedStaffId: true },
    }),
  ]);
  assert.notEqual(upSvc.assignedStaffId, lowSvc.assignedStaffId);

  // 2. Concurrent reschedule (uses lowercase DB branchId) vs booking (UPPERCASE branchId) targeting 11:00 on 2-staff branch:
  // both succeed cleanly with distinct staff instead of colliding on the same staff choice.
  const c3 = await createUser("case-c3");
  const [reschedRes, upBook11Res] = await Promise.all([
    apiRequest<{ data: { id: string } }>(
      `/api/v1/appointments/${upRes.body.data.id}/reschedule`,
      {
        method: "POST",
        userId: c1,
        body: { scheduledStart: slot11 },
      },
    ),
    apiRequest<{ data: { id: string } }>(
      `/api/v1/branches/${twoStaff.branchId.toUpperCase()}/appointments`,
      {
        method: "POST",
        userId: c3,
        body: { branchServiceIds: [twoStaff.branchServiceIds[0]], scheduledStart: slot11 },
      },
    ),
  ]);
  assert.equal(reschedRes.status, 200);
  assert.equal(upBook11Res.status, 201);

  // 3. Single-staff concurrent bookings using UPPERCASE vs lowercase branchId serialize cleanly -> [201, 409]
  const [sUp, sLow] = await Promise.all([
    apiRequest(
      `/api/v1/branches/${oneStaff.branchId.toUpperCase()}/appointments`,
      {
        method: "POST",
        userId: c1,
        body: { branchServiceIds: [oneStaff.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
    apiRequest(
      `/api/v1/branches/${oneStaff.branchId.toLowerCase()}/appointments`,
      {
        method: "POST",
        userId: c2,
        body: { branchServiceIds: [oneStaff.branchServiceIds[0]], scheduledStart: slot10 },
      },
    ),
  ]);
  assert.deepEqual([sUp.status, sLow.status].sort(), [201, 409]);
});

test("retiring uq_staff_appointment_slot allows rebooking completed and no_show slots while preserving per-service overlap protection and Appointment.assignedStaffId = null", async () => {
  const tz = "Asia/Kolkata";
  const clock = await getDbClockInfo(tz, 2);

  const fixture = await createAppointmentBranchFixture("legacy-retire", {
    timezone: tz,
    services: [
      { name: "Svc 1", price: "100.00", durationMinutes: 30 },
      { name: "Svc 2", price: "200.00", durationMinutes: 30 },
    ],
    operatingHours: [
      { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
    ],
    staffList: [
      {
        label: "staff-a",
        qualifiedServiceIndexes: [0],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
      {
        label: "staff-b",
        qualifiedServiceIndexes: [1],
        schedules: [
          { dayOfWeek: clock.day_of_week, startTime: "09:00:00", endTime: "17:00:00" },
        ],
      },
    ],
  });

  const c1 = await createUser("retire-c1");
  const c2 = await createUser("retire-c2");
  const c3 = await createUser("retire-c3");
  const slot10 = (await localTimeToUtc(clock.target_date, "10:00:00", tz)).toISOString();
  const slot11 = (await localTimeToUtc(clock.target_date, "11:00:00", tz)).toISOString();
  const slot13 = (await localTimeToUtc(clock.target_date, "13:00:00", tz)).toISOString();

  // 1. Single-service booking leaves Appointment.assignedStaffId = null and sets AppointmentService.assignedStaffId
  const apptA = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: c1,
      body: { branchServiceIds: [fixture.branchServiceIds[0]], scheduledStart: slot10 },
    },
  );
  assert.equal(apptA.status, 201);
  const dbApptA = await prisma.appointment.findUniqueOrThrow({
    where: { id: apptA.body.data.id },
    include: { appointmentServices: true },
  });
  assert.equal(dbApptA.assignedStaffId, null);
  assert.equal(dbApptA.appointmentServices[0].assignedStaffId, fixture.staff[0].branchStaffId);

  // Transition A -> completed; staff-a can receive a new booking at exact same 10:00 start time
  await prisma.appointment.update({
    where: { id: apptA.body.data.id },
    data: { status: "completed" },
  });

  const apptB = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: c2,
      body: { branchServiceIds: [fixture.branchServiceIds[0]], scheduledStart: slot10 },
    },
  );
  assert.equal(apptB.status, 201);

  // Transition B -> no_show; staff-a can receive a new booking at exact same 10:00 start time
  await prisma.appointment.update({
    where: { id: apptB.body.data.id },
    data: { status: "no_show" },
  });

  const apptC = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: c3,
      body: { branchServiceIds: [fixture.branchServiceIds[0]], scheduledStart: slot10 },
    },
  );
  assert.equal(apptC.status, 201);

  // 2. Active confirmed appointment C at 10:00 still blocks overlapping bookings & triggers exclusion constraint
  const conflictD = await apiRequest<{ status: string }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: c1,
      body: { branchServiceIds: [fixture.branchServiceIds[0]], scheduledStart: slot10 },
    },
  );
  assert.equal(conflictD.status, 409);
  assert.equal(conflictD.body.status, "SLOT_UNAVAILABLE");

  await assert.rejects(
    prisma.appointment.create({
      data: {
        userId: c1,
        branchId: fixture.branchId,
        bookingNumber: `${prefix}-active-excl-check`,
        scheduledStart: new Date(slot10),
        scheduledEnd: new Date(new Date(slot10).getTime() + 30 * 60_000),
        totalPrice: "100.00",
        totalDurationMinutes: 30,
        status: "confirmed",
        appointmentServices: {
          create: {
            branchServiceId: fixture.branchServiceIds[0],
            serviceNameSnapshot: "Svc 1",
            price: "100.00",
            durationMinutes: 30,
            serviceOrder: 0,
            scheduledStart: new Date(slot10),
            scheduledEnd: new Date(new Date(slot10).getTime() + 30 * 60_000),
            assignedStaffId: fixture.staff[0].branchStaffId,
          },
        },
      },
    }),
    /23P01|excl_staff_appointment_service_no_overlap/,
  );

  // 3. Rescheduling single-service keeps Appointment.assignedStaffId = null
  const reschedC = await apiRequest(
    `/api/v1/appointments/${apptC.body.data.id}/reschedule`,
    {
      method: "POST",
      userId: c3,
      body: { scheduledStart: slot11 },
    },
  );
  assert.equal(reschedC.status, 200);
  const dbReschedC = await prisma.appointment.findUniqueOrThrow({
    where: { id: apptC.body.data.id },
    select: { assignedStaffId: true },
  });
  assert.equal(dbReschedC.assignedStaffId, null);

  // 4. Multi-service appointment with different assigned staff remains valid and keeps Appointment.assignedStaffId = null
  const multiDiffStaff = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: c1,
      body: { branchServiceIds: fixture.branchServiceIds, scheduledStart: slot13 },
    },
  );
  assert.equal(multiDiffStaff.status, 201);
  const dbMulti = await prisma.appointment.findUniqueOrThrow({
    where: { id: multiDiffStaff.body.data.id },
    include: { appointmentServices: { orderBy: { serviceOrder: "asc" } } },
  });
  assert.equal(dbMulti.assignedStaffId, null);
  assert.equal(dbMulti.appointmentServices[0].assignedStaffId, fixture.staff[0].branchStaffId);
  assert.equal(dbMulti.appointmentServices[1].assignedStaffId, fixture.staff[1].branchStaffId);
});
