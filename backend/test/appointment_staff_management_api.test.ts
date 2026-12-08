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
  QueuePermission,
  QueueStaffRole,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.APPOINTMENT_STAFF_TEST_DATABASE_URL ??
  process.env.APPOINTMENT_TEST_DATABASE_URL ??
  process.env.QUEUE_APPOINTMENT_CHECKIN_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set APPOINTMENT_STAFF_TEST_DATABASE_URL, APPOINTMENT_TEST_DATABASE_URL, QUEUE_APPOINTMENT_CHECKIN_TEST_DATABASE_URL, or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The appointment staff test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

const prefix = `appt-staff-api-${randomUUID()}`;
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

const formatDateInTz = (date: Date, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")!.value;
  const month = parts.find((p) => p.type === "month")!.value;
  const day = parts.find((p) => p.type === "day")!.value;
  return `${year}-${month}-${day}`;
};

const weekdayOfDateString = (dateStr: string): number =>
  new Date(`${dateStr}T00:00:00.000Z`).getUTCDay();

const futureLocalDate = (daysAhead: number, timeZone = "Asia/Kolkata") => {
  const target = new Date(Date.now() + daysAhead * 86_400_000);
  const dateStr = formatDateInTz(target, timeZone);
  return {
    dateStr,
    dayOfWeek: weekdayOfDateString(dateStr),
  };
};

const addStaffToBranch = async (options: {
  businessId: string;
  branchId: string;
  label: string;
  role?: QueueStaffRole | null;
  status?: string;
  branchServiceIds?: string[];
  schedules?: Array<{
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    isAvailable?: boolean;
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
      status: options.status ?? "active",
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
        isAvailable: sched.isAvailable ?? true,
      },
    });
  }
  return { userId, memberId: member.id, staffId: staff.id };
};

const createBranchFixture = async (
  label: string,
  options: {
    createConfig?: boolean;
    acceptsAppointments?: boolean;
    timezone?: string;
  } = {},
) => {
  const ownerId = await createUser(`${label}-owner`);
  const business = await prisma.business.create({
    data: {
      name: `${prefix}-${label}-biz`,
      status: "active",
      verificationStatus: "APPROVED",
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
      address: "100 Staff Management Way",
      city: "Testville",
      latitude: "28.6139000",
      longitude: "77.2090000",
      phone: "+919999911111",
      isActive: true,
    },
    select: { id: true },
  });
  branchIds.push(branch.id);

  if (options.createConfig) {
    await prisma.branchAppointmentConfiguration.create({
      data: {
        branchId: branch.id,
        acceptsAppointments: options.acceptsAppointments ?? true,
        timezone: options.timezone ?? "Asia/Kolkata",
        slotIntervalMinutes: 15,
        bufferMinutes: 0,
        bookingCutoffMinutes: 15,
        cancellationCutoffMinutes: 60,
        reschedulingCutoffMinutes: 60,
        maxAdvanceBookingDays: 30,
      },
    });
  }

  const branchServiceIds: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    const svc = await prisma.service.create({
      data: {
        businessId: business.id,
        name: `${prefix}-${label}-svc-${i + 1}`,
      },
      select: { id: true },
    });
    serviceIds.push(svc.id);
    const bs = await prisma.branchService.create({
      data: {
        branchId: branch.id,
        serviceId: svc.id,
        price: i === 0 ? "250.00" : "400.00",
        durationMinutes: 30,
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
    manager,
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

  await prisma.appointmentConfigurationEvent.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.queueEntryService.deleteMany({
    where: { queueEntry: { branchId: { in: branchIds } } },
  });
  await prisma.queueEntry.deleteMany({
    where: { branchId: { in: branchIds } },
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

test("appointment configuration CRUD, validation, disable preserving confirmed appointments, timezone conflict check, and authorization matrix", async () => {
  const fixture = await createBranchFixture("config");
  const otherFixture = await createBranchFixture("other-branch");
  const customerId = await createUser("config-customer");
  const operator = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "config-operator",
    role: QueueStaffRole.QUEUE_OPERATOR,
  });
  const serviceStaff = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "config-svc-staff",
    role: QueueStaffRole.SERVICE_STAFF,
  });

  // 1. Authorization checks
  const unauthRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
  );
  assert.equal(unauthRes.status, 401);
  assert.equal(unauthRes.body.status, "UNAUTHORIZED");

  const customerRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
    { userId: customerId },
  );
  assert.equal(customerRes.status, 403);
  assert.equal(customerRes.body.status, "STAFF_MEMBERSHIP_REQUIRED");

  const crossBranchRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
    { userId: otherFixture.manager.userId },
  );
  assert.equal(crossBranchRes.status, 403);
  assert.equal(crossBranchRes.body.status, "STAFF_MEMBERSHIP_REQUIRED");

  const operatorGetRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
    { userId: operator.userId },
  );
  assert.equal(operatorGetRes.status, 403);
  assert.equal(operatorGetRes.body.status, "INSUFFICIENT_PERMISSION");

  const serviceStaffPutRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
    {
      method: "PUT",
      userId: serviceStaff.userId,
      body: { acceptsAppointments: true },
    },
  );
  assert.equal(serviceStaffPutRes.status, 403);
  assert.equal(serviceStaffPutRes.body.status, "INSUFFICIENT_PERMISSION");

  // Grant operator MANAGE_APPOINTMENTS override -> allowed, then revoke/deny override -> 403
  const operatorOverride = await prisma.branchPermissionOverride.create({
    data: {
      branchStaffId: operator.staffId,
      permission: QueuePermission.MANAGE_APPOINTMENTS,
      granted: true,
    },
    select: { id: true },
  });

  // Get absent configuration via granted operator override
  const initialGet = await apiRequest<{
    data: { branchId: string; configuration: unknown };
  }>(`/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`, {
    userId: operator.userId,
  });
  assert.equal(initialGet.status, 200);
  assert.equal(initialGet.body.data.branchId, fixture.branchId);
  assert.equal(initialGet.body.data.configuration, null);

  await prisma.branchPermissionOverride.update({
    where: { id: operatorOverride.id },
    data: { granted: false },
  });

  const deniedOperatorRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
    { userId: operator.userId },
  );
  assert.equal(deniedOperatorRes.status, 403);
  assert.equal(deniedOperatorRes.body.status, "INSUFFICIENT_PERMISSION");

  // 3. Create configuration with defaults via PUT as Business Owner (no BranchStaff row)
  const createDefaultRes = await apiRequest<{
    data: {
      branchId: string;
      configuration: {
        acceptsAppointments: boolean;
        slotIntervalMinutes: number;
        bufferMinutes: number;
        bookingCutoffMinutes: number;
        cancellationCutoffMinutes: number;
        reschedulingCutoffMinutes: number;
        maxAdvanceBookingDays: number;
        timezone: string;
      };
    };
  }>(`/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`, {
    method: "PUT",
    userId: fixture.ownerId,
    body: { reason: "Initial enable" },
  });
  assert.equal(createDefaultRes.status, 201);
  assert.deepEqual(
    {
      acceptsAppointments: createDefaultRes.body.data.configuration.acceptsAppointments,
      slotIntervalMinutes: createDefaultRes.body.data.configuration.slotIntervalMinutes,
      bufferMinutes: createDefaultRes.body.data.configuration.bufferMinutes,
      bookingCutoffMinutes: createDefaultRes.body.data.configuration.bookingCutoffMinutes,
      cancellationCutoffMinutes:
        createDefaultRes.body.data.configuration.cancellationCutoffMinutes,
      reschedulingCutoffMinutes:
        createDefaultRes.body.data.configuration.reschedulingCutoffMinutes,
      maxAdvanceBookingDays:
        createDefaultRes.body.data.configuration.maxAdvanceBookingDays,
      timezone: createDefaultRes.body.data.configuration.timezone,
    },
    {
      acceptsAppointments: false,
      slotIntervalMinutes: 15,
      bufferMinutes: 0,
      bookingCutoffMinutes: 15,
      cancellationCutoffMinutes: 60,
      reschedulingCutoffMinutes: 60,
      maxAdvanceBookingDays: 30,
      timezone: "Asia/Kolkata",
    },
  );

  // 4. Reject invalid numeric limits & invalid timezone
  const invalidNumRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { slotIntervalMinutes: 0 },
    },
  );
  assert.equal(invalidNumRes.status, 400);
  assert.equal(invalidNumRes.body.status, "VALIDATION_ERROR");

  const invalidTzRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { timezone: "Mars/Olympus_Mons" },
    },
  );
  assert.equal(invalidTzRes.status, 400);
  assert.equal(invalidTzRes.body.status, "INVALID_TIMEZONE");

  // 5. Update configuration & enable appointments, setup hours+staff, book appointment, then disable acceptsAppointments
  const targetDay = futureLocalDate(3, "Asia/Kolkata");
  const patchEnableRes = await apiRequest<{
    data: {
      configuration: {
        acceptsAppointments: boolean;
        slotIntervalMinutes: number;
        bufferMinutes: number;
        bookingCutoffMinutes: number;
        cancellationCutoffMinutes: number;
        reschedulingCutoffMinutes: number;
        maxAdvanceBookingDays: number;
      };
    };
  }>(`/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`, {
    method: "PATCH",
    userId: fixture.manager.userId,
    body: {
      acceptsAppointments: true,
      slotIntervalMinutes: 15,
      bufferMinutes: 0,
      bookingCutoffMinutes: 15,
      cancellationCutoffMinutes: 60,
      reschedulingCutoffMinutes: 60,
      maxAdvanceBookingDays: 45,
      reason: "Go live",
    },
  });
  assert.equal(patchEnableRes.status, 200);
  assert.equal(patchEnableRes.body.data.configuration.acceptsAppointments, true);
  assert.equal(patchEnableRes.body.data.configuration.maxAdvanceBookingDays, 45);

  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: {
        dayOfWeek: targetDay.dayOfWeek,
        startTime: "09:00",
        endTime: "17:00",
      },
    },
  );

  const worker = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "config-worker",
    role: QueueStaffRole.SERVICE_STAFF,
  });
  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/services`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { branchServiceId: fixture.branchServiceIds[0] },
    },
  );
  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/schedules`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: {
        dayOfWeek: targetDay.dayOfWeek,
        startTime: "09:00",
        endTime: "17:00",
      },
    },
  );

  const bookRes = await apiRequest<{
    data: { id: string; status: string };
  }>(`/api/v1/branches/${fixture.branchId}/appointments`, {
    method: "POST",
    userId: customerId,
    body: {
      branchServiceIds: [fixture.branchServiceIds[0]],
      scheduledStart: `${targetDay.dateStr}T10:00:00+05:30`,
    },
  });
  assert.equal(bookRes.status, 201);
  appointmentIds.push(bookRes.body.data.id);

  // Disabling appointments succeeds and preserves existing confirmed booking while blocking new bookings
  const disableRes = await apiRequest<{
    data: { configuration: { acceptsAppointments: boolean } };
  }>(`/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`, {
    method: "PATCH",
    userId: fixture.manager.userId,
    body: { acceptsAppointments: false, reason: "Pause new bookings" },
  });
  assert.equal(disableRes.status, 200);
  assert.equal(disableRes.body.data.configuration.acceptsAppointments, false);

  const persistedAppt = await prisma.appointment.findUnique({
    where: { id: bookRes.body.data.id },
    select: { status: true },
  });
  assert.equal(persistedAppt?.status, "confirmed");

  const blockedBookRes = await apiRequest<{ status: string }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixture.branchServiceIds[0]],
        scheduledStart: `${targetDay.dateStr}T11:00:00+05:30`,
      },
    },
  );
  assert.equal(blockedBookRes.status, 409);
  assert.equal(blockedBookRes.body.status, "APPOINTMENTS_NOT_ENABLED");

  // Timezone change conflicting with existing 10:00 IST booking (04:30 UTC -> in UTC it's before 09:00 UTC) rejects
  const tzConflictRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/configuration`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { timezone: "UTC" },
    },
  );
  assert.equal(tzConflictRes.status, 409);
  assert.equal(
    tzConflictRes.body.status,
    "CONFIGURATION_CONFLICTS_WITH_APPOINTMENTS",
  );

  // Verify audit trail rows in appointment_configuration_events
  const events = await prisma.appointmentConfigurationEvent.findMany({
    where: { branchId: fixture.branchId },
    orderBy: { createdAt: "asc" },
  });
  assert.ok(events.length >= 3);
  assert.equal(events[0].actorType, "BUSINESS_OWNER");
  assert.equal(events[0].actorUserId, fixture.ownerId);
  assert.equal(events[0].actorStaffId, null);
  assert.equal(events[0].action, "CONFIGURATION_CREATED");
});

test("branch operating hours CRUD, multiple daily ranges, weekday replacement, appointment conflicts, and availability propagation", async () => {
  const fixture = await createBranchFixture("op-hours", { createConfig: true });
  const customerId = await createUser("op-hours-customer");
  const targetDay = futureLocalDate(4, "Asia/Kolkata");
  const closedDayDow = (targetDay.dayOfWeek + 1) % 7;
  const closedDayDate = futureLocalDate(5, "Asia/Kolkata").dateStr;

  const worker = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "op-hours-worker",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixture.branchServiceIds[0]],
    schedules: [
      { dayOfWeek: targetDay.dayOfWeek, startTime: "08:00", endTime: "20:00" },
    ],
  });
  assert.ok(worker.staffId);

  // Add split shifts: 09:00-11:00 and 14:00-16:00
  const morningRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: {
        dayOfWeek: targetDay.dayOfWeek,
        startTime: "09:00",
        endTime: "11:00",
      },
    },
  );
  assert.equal(morningRes.status, 201);

  const afternoonRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: {
        dayOfWeek: targetDay.dayOfWeek,
        startTime: "14:00",
        endTime: "16:00",
      },
    },
  );
  assert.equal(afternoonRes.status, 201);

  // Overlapping range rejected
  const overlapRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: {
        dayOfWeek: targetDay.dayOfWeek,
        startTime: "10:30",
        endTime: "12:30",
      },
    },
  );
  assert.equal(overlapRes.status, 409);
  assert.equal(overlapRes.body.status, "OPERATING_HOURS_OVERLAP");

  // Closed day creation & conflict with open day
  const closedDayRes = await apiRequest<{ data: { id: string; isClosed: boolean } }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: closedDayDow, isClosed: true },
    },
  );
  assert.equal(closedDayRes.status, 201);
  assert.equal(closedDayRes.body.data.isClosed, true);

  const openOnClosedDayRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: closedDayDow, startTime: "10:00", endTime: "12:00" },
    },
  );
  assert.equal(openOnClosedDayRes.status, 409);
  assert.equal(openOnClosedDayRes.body.status, "OPERATING_HOURS_CONFLICT");

  // Verify customer availability reflects split ranges and closed day
  const openSlotsRes = await apiRequest<{
    data: { slots: Array<{ scheduledStart: string }> };
  }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${targetDay.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.equal(openSlotsRes.status, 200);
  const startTimes = openSlotsRes.body.data.slots.map((s) =>
    new Date(s.scheduledStart).toISOString(),
  );
  assert.ok(
    startTimes.includes(new Date(`${targetDay.dateStr}T09:00:00+05:30`).toISOString()),
  );
  assert.ok(
    startTimes.includes(new Date(`${targetDay.dateStr}T14:00:00+05:30`).toISOString()),
  );
  assert.ok(
    !startTimes.includes(new Date(`${targetDay.dateStr}T11:30:00+05:30`).toISOString()),
  );

  const closedSlotsRes = await apiRequest<{ data: { slots: unknown[] } }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${closedDayDate}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.equal(closedSlotsRes.status, 200);
  assert.equal(closedSlotsRes.body.data.slots.length, 0);

  // Book appointment inside afternoon window 14:30-15:00
  const bookRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixture.branchServiceIds[0]],
        scheduledStart: `${targetDay.dateStr}T14:30:00+05:30`,
      },
    },
  );
  assert.equal(bookRes.status, 201);
  appointmentIds.push(bookRes.body.data.id);

  // Reject shrinking afternoon window past 15:00, deleting afternoon row, or closing weekday
  const shrinkConflictRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours/${afternoonRes.body.data.id}`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { endTime: "14:45" },
    },
  );
  assert.equal(shrinkConflictRes.status, 409);
  assert.equal(
    shrinkConflictRes.body.status,
    "OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS",
  );

  const deleteConflictRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours/${afternoonRes.body.data.id}`,
    {
      method: "DELETE",
      userId: fixture.manager.userId,
    },
  );
  assert.equal(deleteConflictRes.status, 409);
  assert.equal(
    deleteConflictRes.body.status,
    "OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS",
  );

  // Replace weekday atomically keeping 14:00-17:00 (still covers 14:30-15:00) & removing morning
  const replaceRes = await apiRequest<{
    data: { dayOfWeek: number; items: Array<{ startTime: string; endTime: string }> };
  }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours/weekdays/${targetDay.dayOfWeek}`,
    {
      method: "PUT",
      userId: fixture.manager.userId,
      body: {
        isClosed: false,
        ranges: [{ startTime: "14:00", endTime: "17:00" }],
      },
    },
  );
  assert.equal(replaceRes.status, 200);
  assert.equal(replaceRes.body.data.items.length, 1);

  const slotsAfterReplace = await apiRequest<{
    data: { slots: Array<{ scheduledStart: string }> };
  }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${targetDay.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  const replacedStarts = slotsAfterReplace.body.data.slots.map((s) =>
    new Date(s.scheduledStart).toISOString(),
  );
  assert.ok(
    !replacedStarts.includes(
      new Date(`${targetDay.dateStr}T09:00:00+05:30`).toISOString(),
    ),
  );
  assert.ok(
    replacedStarts.includes(
      new Date(`${targetDay.dateStr}T16:00:00+05:30`).toISOString(),
    ),
  );
});

test("branch closures (full-day & time-range), validation, appointment conflict protection, and availability updates", async () => {
  const fixture = await createBranchFixture("closures", { createConfig: true });
  const customerId = await createUser("closures-customer");
  const day1 = futureLocalDate(6, "Asia/Kolkata");
  const day2 = futureLocalDate(7, "Asia/Kolkata");

  await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "closures-worker",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixture.branchServiceIds[0]],
    schedules: [
      { dayOfWeek: day1.dayOfWeek, startTime: "09:00", endTime: "18:00" },
      { dayOfWeek: day2.dayOfWeek, startTime: "09:00", endTime: "18:00" },
    ],
  });

  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: day1.dayOfWeek, startTime: "09:00", endTime: "18:00" },
    },
  );
  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: day2.dayOfWeek, startTime: "09:00", endTime: "18:00" },
    },
  );

  // Invalid mixed closure rejected
  const invalidClosureRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/closures`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: {
        closureDate: day2.dateStr,
        startsAt: `${day2.dateStr}T12:00:00+05:30`,
        endsAt: `${day2.dateStr}T14:00:00+05:30`,
      },
    },
  );
  assert.equal(invalidClosureRes.status, 400);
  assert.equal(invalidClosureRes.body.status, "VALIDATION_ERROR");

  // Full-day closure on day2 + duplicate rejected
  const fullDayClosureRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/closures`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { closureDate: day2.dateStr, reason: "Public holiday" },
    },
  );
  assert.equal(fullDayClosureRes.status, 201);

  const dupFullDayRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/closures`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { closureDate: day2.dateStr },
    },
  );
  assert.equal(dupFullDayRes.status, 409);
  assert.equal(dupFullDayRes.body.status, "CLOSURE_ALREADY_EXISTS");

  const day2Slots = await apiRequest<{ data: { slots: unknown[] } }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${day2.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.equal(day2Slots.body.data.slots.length, 0);

  // Delete full-day closure restores slots
  const delFullDayRes = await apiRequest<{ status?: string; data: { deletedId: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/closures/${fullDayClosureRes.body.data.id}`,
    {
      method: "DELETE",
      userId: fixture.manager.userId,
    },
  );
  assert.equal(delFullDayRes.status, 200);

  const day2RestoredSlots = await apiRequest<{ data: { slots: unknown[] } }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${day2.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.ok(day2RestoredSlots.body.data.slots.length > 0);

  // Book on day1 10:00-10:30, then test closure conflict & non-conflicting partial closure
  const bookRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixture.branchServiceIds[0]],
        scheduledStart: `${day1.dateStr}T10:00:00+05:30`,
      },
    },
  );
  assert.equal(bookRes.status, 201);
  appointmentIds.push(bookRes.body.data.id);

  const conflictFullDayRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/closures`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { closureDate: day1.dateStr },
    },
  );
  assert.equal(conflictFullDayRes.status, 409);
  assert.equal(conflictFullDayRes.body.status, "CLOSURE_CONFLICTS_WITH_APPOINTMENTS");

  const conflictRangeRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/closures`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: {
        startsAt: `${day1.dateStr}T10:15:00+05:30`,
        endsAt: `${day1.dateStr}T11:30:00+05:30`,
      },
    },
  );
  assert.equal(conflictRangeRes.status, 409);
  assert.equal(conflictRangeRes.body.status, "CLOSURE_CONFLICTS_WITH_APPOINTMENTS");

  // Non-overlapping partial closure 13:00-14:00 succeeds and hides only those slots
  const rangeClosureRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/closures`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: {
        startsAt: `${day1.dateStr}T13:00:00+05:30`,
        endsAt: `${day1.dateStr}T14:00:00+05:30`,
        reason: "Staff lunch",
      },
    },
  );
  assert.equal(rangeClosureRes.status, 201);

  const listClosuresRes = await apiRequest<{
    data: { items: Array<{ id: string }>; pagination: { total: number } };
  }>(`/api/v1/staff/branches/${fixture.branchId}/appointments/closures?page=1&limit=10`, {
    userId: fixture.manager.userId,
  });
  assert.equal(listClosuresRes.status, 200);
  assert.equal(listClosuresRes.body.data.pagination.total, 1);

  const day1SlotsRes = await apiRequest<{
    data: { slots: Array<{ scheduledStart: string }> };
  }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${day1.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  const starts = day1SlotsRes.body.data.slots.map((s) =>
    new Date(s.scheduledStart).toISOString(),
  );
  assert.ok(
    !starts.includes(new Date(`${day1.dateStr}T13:00:00+05:30`).toISOString()),
  );
  assert.ok(
    starts.includes(new Date(`${day1.dateStr}T15:00:00+05:30`).toISOString()),
  );
});

test("staff listing, schedules, qualifications, activation/deactivation, active queue/appointment guards, and availability reflection", async () => {
  const fixture = await createBranchFixture("staff-mgmt", { createConfig: true });
  const otherBranch = await createBranchFixture("other-svc-branch", {
    createConfig: true,
  });
  const customerId = await createUser("staff-mgmt-customer");
  const targetDay = futureLocalDate(8, "Asia/Kolkata");

  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: targetDay.dayOfWeek, startTime: "09:00", endTime: "18:00" },
    },
  );

  const worker = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "worker-alpha",
    role: QueueStaffRole.SERVICE_STAFF,
  });

  // List & get detail
  const listRes = await apiRequest<{
    data: { items: Array<{ id: string }>; pagination: { total: number } };
  }>(`/api/v1/staff/branches/${fixture.branchId}/staff`, {
    userId: fixture.manager.userId,
  });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data.pagination.total, 2);

  // Reject cross-branch service qualification
  const crossServiceRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/services`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { branchServiceId: otherBranch.branchServiceIds[0] },
    },
  );
  assert.equal(crossServiceRes.status, 404);
  assert.equal(crossServiceRes.body.status, "BRANCH_SERVICE_NOT_FOUND");

  // Assign qualification + duplicate rejection
  const assignRes = await apiRequest<{ status?: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/services`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { branchServiceId: fixture.branchServiceIds[0] },
    },
  );
  assert.equal(assignRes.status, 201);

  const dupAssignRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/services`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { branchServiceId: fixture.branchServiceIds[0] },
    },
  );
  assert.equal(dupAssignRes.status, 409);
  assert.equal(dupAssignRes.body.status, "STAFF_SERVICE_ALREADY_ASSIGNED");

  // Create schedule + reject overlapping schedule
  const sched1Res = await apiRequest<{ data: { id: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/schedules`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: targetDay.dayOfWeek, startTime: "09:00", endTime: "12:00" },
    },
  );
  assert.equal(sched1Res.status, 201);

  const schedOverlapRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/schedules`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: targetDay.dayOfWeek, startTime: "11:30", endTime: "14:00" },
    },
  );
  assert.equal(schedOverlapRes.status, 409);
  assert.equal(schedOverlapRes.body.status, "STAFF_SCHEDULE_OVERLAP");

  // Slots now open 09:00-12:00
  const slotsBeforeBook = await apiRequest<{
    data: { slots: Array<{ startTime: string }> };
  }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${targetDay.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.ok(slotsBeforeBook.body.data.slots.length > 0);

  // Book 10:00-10:30
  const bookRes = await apiRequest<{ data: { id: string } }>(
    `/api/v1/branches/${fixture.branchId}/appointments`,
    {
      method: "POST",
      userId: customerId,
      body: {
        branchServiceIds: [fixture.branchServiceIds[0]],
        scheduledStart: `${targetDay.dateStr}T10:00:00+05:30`,
      },
    },
  );
  assert.equal(bookRes.status, 201);
  appointmentIds.push(bookRes.body.data.id);

  // Reject schedule shrink/delete, qualification removal, and staff deactivation while booked
  const shrinkSchedRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/schedules/${sched1Res.body.data.id}`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { startTime: "10:15" },
    },
  );
  assert.equal(shrinkSchedRes.status, 409);
  assert.equal(
    shrinkSchedRes.body.status,
    "STAFF_SCHEDULE_CONFLICTS_WITH_APPOINTMENTS",
  );

  const removeQualConflictRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/services/${fixture.branchServiceIds[0]}`,
    {
      method: "DELETE",
      userId: fixture.manager.userId,
    },
  );
  assert.equal(removeQualConflictRes.status, 409);
  assert.equal(
    removeQualConflictRes.body.status,
    "STAFF_QUALIFICATION_CONFLICTS_WITH_APPOINTMENTS",
  );

  const deactivateApptConflictRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/status`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { status: "inactive" },
    },
  );
  assert.equal(deactivateApptConflictRes.status, 409);
  assert.equal(
    deactivateApptConflictRes.body.status,
    "STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS",
  );

  // Cancel appointment, test active queue entry guard for deactivation
  const cancelApptRes = await apiRequest<{ status?: string }>(
    `/api/v1/appointments/${bookRes.body.data.id}/cancel`,
    {
      method: "POST",
      userId: customerId,
      body: { reason: "No longer needed" },
    },
  );
  assert.equal(cancelApptRes.status, 200);

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: fixture.branchId,
      operatingModel: "VISIT",
      timezone: "Asia/Kolkata",
      closingTime: new Date("1970-01-01T23:59:00.000Z"),
      appointmentEarlyCheckInMinutes: 15,
      appointmentLateGraceMinutes: 10,
    },
  });

  const lane = await prisma.queueLane.create({
    data: {
      branchId: fixture.branchId,
      kind: QueueLaneKind.VISIT,
      name: "Visit Lane",
      tokenPrefix: "V",
      capacity: 10,
      isActive: true,
    },
    select: { id: true },
  });
  laneIds.push(lane.id);

  const session = await prisma.queueSession.create({
    data: {
      branchId: fixture.branchId,
      sessionDate: new Date(`${targetDay.dateStr}T00:00:00.000Z`),
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 8 * 3_600_000),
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
    data: { status: "open", openedAt: new Date() },
  });

  const queueEntry = await prisma.queueEntry.create({
    data: {
      branchId: fixture.branchId,
      customerId,
      queueLaneId: lane.id,
      sessionLaneId: sessionLane.id,
      entryType: QueueEntryType.CUSTOMER_VISIT,
      status: QueueEntryStatus.IN_SERVICE,
      capacityReserved: true,
      waitingSequence: 1,
      queuePositionSequence: 1,
      approvedAt: new Date(),
      presenceConfirmedAt: new Date(),
      assignedStaffId: worker.staffId,
      assignedAt: new Date(),
      serviceStartedAt: new Date(),
    },
    select: { id: true },
  });

  const deactivateQueueConflictRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/status`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { status: "inactive" },
    },
  );
  assert.equal(deactivateQueueConflictRes.status, 409);
  assert.equal(
    deactivateQueueConflictRes.body.status,
    "STAFF_HAS_ACTIVE_QUEUE_ENTRIES",
  );

  // Complete queue entry, then test deactivation/reactivation and inactive guard
  await prisma.queueEntry.update({
    where: { id: queueEntry.id },
    data: {
      status: QueueEntryStatus.COMPLETED,
      capacityReserved: false,
      capacityReleasedAt: new Date(),
      completedAt: new Date(),
    },
  });

  const deactivateOkRes = await apiRequest<{ data: { status: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/status`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { status: "inactive", reason: "On leave" },
    },
  );
  assert.equal(deactivateOkRes.status, 200);
  assert.equal(deactivateOkRes.body.data.status, "inactive");

  const slotsWhileInactive = await apiRequest<{ data: { slots: unknown[] } }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${targetDay.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.equal(slotsWhileInactive.body.data.slots.length, 0);

  const scheduleWhileInactiveRes = await apiRequest<{ status: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/schedules`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: targetDay.dayOfWeek, startTime: "14:00", endTime: "16:00" },
    },
  );
  assert.equal(scheduleWhileInactiveRes.status, 409);
  assert.equal(scheduleWhileInactiveRes.body.status, "STAFF_INACTIVE");

  // Reactivate -> slots return; remove qualification -> slots vanish
  const reactivateRes = await apiRequest<{ data: { status: string } }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/status`,
    {
      method: "PATCH",
      userId: fixture.manager.userId,
      body: { status: "active" },
    },
  );
  assert.equal(reactivateRes.status, 200);
  assert.equal(reactivateRes.body.data.status, "active");

  const slotsAfterReactivate = await apiRequest<{ data: { slots: unknown[] } }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${targetDay.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.ok(slotsAfterReactivate.body.data.slots.length > 0);

  const removeQualOkRes = await apiRequest<{ status?: string }>(
    `/api/v1/staff/branches/${fixture.branchId}/staff/${worker.staffId}/services/${fixture.branchServiceIds[0]}`,
    {
      method: "DELETE",
      userId: fixture.manager.userId,
    },
  );
  assert.equal(removeQualOkRes.status, 200);

  const slotsAfterQualRemoved = await apiRequest<{ data: { slots: unknown[] } }>(
    `/api/v1/branches/${fixture.branchId}/appointment-slots?date=${targetDay.dateStr}&branchServiceIds=${fixture.branchServiceIds[0]}`,
  );
  assert.equal(slotsAfterQualRemoved.body.data.slots.length, 0);
});

test("concurrency races between booking and staff schedule removal, qualification removal, closure creation, and operating-hours shrink serialize cleanly", async () => {
  const fixture = await createBranchFixture("concurrency", { createConfig: true });
  const customerId = await createUser("concurrency-customer");
  const day = futureLocalDate(9, "Asia/Kolkata");

  await apiRequest(
    `/api/v1/staff/branches/${fixture.branchId}/appointments/operating-hours`,
    {
      method: "POST",
      userId: fixture.manager.userId,
      body: { dayOfWeek: day.dayOfWeek, startTime: "09:00", endTime: "18:00" },
    },
  );

  const staffA = await addStaffToBranch({
    businessId: fixture.businessId,
    branchId: fixture.branchId,
    label: "race-staff-a",
    role: QueueStaffRole.SERVICE_STAFF,
    branchServiceIds: [fixture.branchServiceIds[0]],
    schedules: [
      { dayOfWeek: day.dayOfWeek, startTime: "09:00", endTime: "18:00" },
    ],
  });

  // Race 1: Customer booking at 10:00 vs removing Staff A's qualification
  const [raceBook1, raceQualRemove] = await Promise.all([
    apiRequest<{ data?: { id: string }; status?: string }>(
      `/api/v1/branches/${fixture.branchId}/appointments`,
      {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [fixture.branchServiceIds[0]],
          scheduledStart: `${day.dateStr}T10:00:00+05:30`,
        },
      },
    ),
    apiRequest<{ status?: string }>(
      `/api/v1/staff/branches/${fixture.branchId}/staff/${staffA.staffId}/services/${fixture.branchServiceIds[0]}`,
      {
        method: "DELETE",
        userId: fixture.manager.userId,
      },
    ),
  ]);

  if (raceBook1.status === 201 && raceBook1.body.data?.id) {
    appointmentIds.push(raceBook1.body.data.id);
    assert.equal(raceQualRemove.status, 409);
    assert.equal(
      raceQualRemove.body.status,
      "STAFF_QUALIFICATION_CONFLICTS_WITH_APPOINTMENTS",
    );
  } else {
    assert.equal(raceQualRemove.status, 200);
    assert.equal(raceBook1.status, 409);
    assert.equal(raceBook1.body.status, "SLOT_UNAVAILABLE");

    // Re-assign qualification for Race 2
    await apiRequest(
      `/api/v1/staff/branches/${fixture.branchId}/staff/${staffA.staffId}/services`,
      {
        method: "POST",
        userId: fixture.manager.userId,
        body: { branchServiceId: fixture.branchServiceIds[0] },
      },
    );
  }

  // Race 2: Customer booking at 12:00 vs creating closure overlapping 11:30-13:00
  const [raceBook2, raceClosure] = await Promise.all([
    apiRequest<{ data?: { id: string }; status?: string }>(
      `/api/v1/branches/${fixture.branchId}/appointments`,
      {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [fixture.branchServiceIds[0]],
          scheduledStart: `${day.dateStr}T12:00:00+05:30`,
        },
      },
    ),
    apiRequest<{ status?: string }>(
      `/api/v1/staff/branches/${fixture.branchId}/appointments/closures`,
      {
        method: "POST",
        userId: fixture.manager.userId,
        body: {
          startsAt: `${day.dateStr}T11:30:00+05:30`,
          endsAt: `${day.dateStr}T13:00:00+05:30`,
        },
      },
    ),
  ]);

  if (raceBook2.status === 201 && raceBook2.body.data?.id) {
    appointmentIds.push(raceBook2.body.data.id);
    assert.equal(raceClosure.status, 409);
    assert.equal(raceClosure.body.status, "CLOSURE_CONFLICTS_WITH_APPOINTMENTS");
  } else {
    assert.equal(raceClosure.status, 201);
    assert.equal(raceBook2.status, 409);
    assert.equal(raceBook2.body.status, "SLOT_UNAVAILABLE");
  }

  // Race 3: Customer booking at 15:00 vs clearing Staff A's weekday schedule
  const [raceBook3, raceClearSched] = await Promise.all([
    apiRequest<{ data?: { id: string }; status?: string }>(
      `/api/v1/branches/${fixture.branchId}/appointments`,
      {
        method: "POST",
        userId: customerId,
        body: {
          branchServiceIds: [fixture.branchServiceIds[0]],
          scheduledStart: `${day.dateStr}T15:00:00+05:30`,
        },
      },
    ),
    apiRequest<{ status?: string }>(
      `/api/v1/staff/branches/${fixture.branchId}/staff/${staffA.staffId}/schedules/weekdays/${day.dayOfWeek}`,
      {
        method: "PUT",
        userId: fixture.manager.userId,
        body: { ranges: [] },
      },
    ),
  ]);

  if (raceBook3.status === 201 && raceBook3.body.data?.id) {
    appointmentIds.push(raceBook3.body.data.id);
    assert.equal(raceClearSched.status, 409);
    assert.equal(
      raceClearSched.body.status,
      "STAFF_SCHEDULE_CONFLICTS_WITH_APPOINTMENTS",
    );
  } else {
    assert.equal(raceClearSched.status, 200);
    assert.equal(raceBook3.status, 409);
    assert.equal(raceBook3.body.status, "SLOT_UNAVAILABLE");
  }
});
