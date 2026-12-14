import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { initTestDatabase } from "./helpers/test_db.js";
import {
  DEVELOPMENT_OTP_TEST_CODE,
  DEVELOPMENT_OTP_TEST_PHONE,
} from "../src/utils/development_otp.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";
import { sendSignupOtpSchema } from "../src/validators/auth_validator.js";

initTestDatabase();
process.env.NODE_ENV = "development";
process.env.OTP_TEST_MODE = "true";

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

const fixturePrefix = `home-api-test-${randomUUID()}`;
const fixtureUserIds: string[] = [];
const fixtureBusinessIds: string[] = [];
const fixtureBranchIds: string[] = [];
const fixtureServiceIds: string[] = [];
const fixtureQueueLaneIds: string[] = [];
const fixtureQueueSessionIds: string[] = [];
const fixtureQueueEntryIds: string[] = [];
const fixtureAppointmentIds: string[] = [];
const fixtureOtpRequestIds: string[] = [];
let fixtureCategoryId: string | undefined;
let fixtureUsers: { first: string; second: string; empty: string };
let fixtureTokenDisplays: { first: string; second: string };
let fixtureBookingNumbers: { first: string; second: string };
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const userToken = new Map<string, string>();

const createUser = async (label: string) => {
  const user = await prisma.user.create({
    data: {
      fullName: `${fixturePrefix} ${label}`,
      phone: `${fixturePrefix}-${label}`,
    },
    select: { id: true },
  });
  fixtureUserIds.push(user.id);
  return user.id;
};

const get = async (path: string, userId?: string) => {
  const headers: Record<string, string> = {};
  if (userId) {
    let token = userToken.get(userId);
    if (!token) {
      token = await generateAccessToken(userId);
      userToken.set(userId, token);
    }
    headers.authorization = `Bearer ${token}`;
  }

  return fetch(`${baseUrl}${path}`, { headers });
};

before(async () => {
  const firstUserId = await createUser("first");
  const secondUserId = await createUser("second");
  const emptyUserId = await createUser("empty");
  fixtureUsers = {
    first: firstUserId,
    second: secondUserId,
    empty: emptyUserId,
  };

  const category = await prisma.category.create({
    data: { name: fixturePrefix, icon: "medical_services" },
    select: { id: true },
  });
  fixtureCategoryId = category.id;

  const latitude = 31 + Math.random() * 10;
  const longitude = -115 + Math.random() * 20;
  const branches: Array<{ id: string; businessId: string }> = [];
  for (const [index, offset] of [0, 0.001, 0.002].entries()) {
    const business = await prisma.business.create({
      data: {
        name: `${fixturePrefix}-business-${index}`,
        status: "active",
        verificationStatus: "APPROVED",
      },
      select: { id: true },
    });
    fixtureBusinessIds.push(business.id);
    await prisma.businessCategory.create({
      data: { businessId: business.id, categoryId: category.id },
    });

    const branch = await prisma.branch.create({
      data: {
        businessId: business.id,
        name: `${fixturePrefix}-branch-${index}`,
        address: `${index} Test Street`,
        city: "Test City",
        latitude: latitude + offset,
        longitude,
        isActive: true,
      },
      select: { id: true },
    });
    fixtureBranchIds.push(branch.id);
    branches.push({ id: branch.id, businessId: business.id });
  }

  const service = await prisma.service.create({
    data: {
      businessId: branches[0].businessId,
      name: `${fixturePrefix}-service`,
      description: "Test service",
    },
    select: { id: true },
  });
  fixtureServiceIds.push(service.id);

  const branchService = await prisma.branchService.create({
    data: {
      branchId: branches[0].id,
      serviceId: service.id,
      price: 25,
      durationMinutes: 15,
      queueEnabled: true,
      appointmentEnabled: true,
      isActive: true,
    },
    select: { id: true },
  });

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: branches[0].id,
      operatingModel: "TASK",
      timezone: "UTC",
      closingTime: new Date("1970-01-01T22:00:00.000Z"),
    },
  });

  const queueLane = await prisma.queueLane.create({
    data: {
      branchId: branches[0].id,
      kind: "TASK",
      branchServiceId: branchService.id,
      name: `${fixturePrefix}-lane`,
      capacity: 10,
      tokenPrefix: "Q",
    },
    select: { id: true },
  });
  fixtureQueueLaneIds.push(queueLane.id);

  const now = new Date();
  const queueSession = await prisma.queueSession.create({
    data: {
      branchId: branches[0].id,
      branchServiceId: branchService.id,
      sessionDate: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      ),
      startsAt: new Date(now.getTime() - 60_000),
      endsAt: new Date(now.getTime() + 60 * 60_000),
      status: "closed",
      lastTokenNumber: 2,
      currentTokenNumber: 0,
    },
    select: { id: true },
  });
  fixtureQueueSessionIds.push(queueSession.id);

  const sessionLane = await prisma.queueSessionLane.create({
    data: {
      sessionId: queueSession.id,
      laneId: queueLane.id,
      branchId: branches[0].id,
      capacity: 10,
      tokenPrefix: "Q",
      isPaused: false,
    },
    select: { id: true },
  });

  await prisma.queueSession.update({
    where: { id: queueSession.id },
    data: { status: "open", openedAt: now },
  });

  await prisma.queueSessionLane.update({
    where: { id: sessionLane.id },
    data: {
      reservedCount: 2,
      lastTokenNumber: 2,
      lastWaitingSequence: 2,
      lastQueuePositionSequence: 2,
    },
  });

  const firstEntry = await prisma.queueEntry.create({
    data: {
      branchId: branches[0].id,
      queueLaneId: queueLane.id,
      sessionLaneId: sessionLane.id,
      customerId: firstUserId,
      entryType: "CUSTOMER_TASK",
      status: "WAITING",
      capacityReserved: true,
      waitingSequence: 1,
      queuePositionSequence: 1,
      approvedAt: now,
    },
    select: { id: true },
  });
  const secondEntry = await prisma.queueEntry.create({
    data: {
      branchId: branches[0].id,
      queueLaneId: queueLane.id,
      sessionLaneId: sessionLane.id,
      customerId: secondUserId,
      entryType: "CUSTOMER_TASK",
      status: "WAITING",
      capacityReserved: true,
      waitingSequence: 2,
      queuePositionSequence: 2,
      approvedAt: now,
    },
    select: { id: true },
  });
  fixtureQueueEntryIds.push(firstEntry.id, secondEntry.id);

  const firstTokenDisplay = `${fixturePrefix}-Q1`;
  const secondTokenDisplay = `${fixturePrefix}-Q2`;
  await prisma.queueToken.createMany({
    data: [
      {
        queueSessionId: queueSession.id,
        sessionLaneId: sessionLane.id,
        queueEntryId: firstEntry.id,
        userId: firstUserId,
        tokenNumber: 1,
        tokenDisplay: firstTokenDisplay,
        status: "waiting",
        origin: "QUEUE_ENTRY",
      },
      {
        queueSessionId: queueSession.id,
        sessionLaneId: sessionLane.id,
        queueEntryId: secondEntry.id,
        userId: secondUserId,
        tokenNumber: 2,
        tokenDisplay: secondTokenDisplay,
        status: "waiting",
        origin: "QUEUE_ENTRY",
      },
    ],
  });
  fixtureTokenDisplays = {
    first: firstTokenDisplay,
    second: secondTokenDisplay,
  };

  const firstBookingNumber = `${fixturePrefix}-A1`;
  const secondBookingNumber = `${fixturePrefix}-A2`;
  const appointmentStart = new Date(now.getTime() + 2 * 60 * 60_000);
  const appointments = await Promise.all([
    prisma.appointment.create({
      data: {
        userId: firstUserId,
        branchId: branches[0].id,
        bookingNumber: firstBookingNumber,
        scheduledStart: appointmentStart,
        scheduledEnd: new Date(appointmentStart.getTime() + 15 * 60_000),
        status: "confirmed",
        appointmentServices: {
          create: {
            branchServiceId: branchService.id,
            price: 25,
            durationMinutes: 15,
          },
        },
      },
      select: { id: true },
    }),
    prisma.appointment.create({
      data: {
        userId: secondUserId,
        branchId: branches[0].id,
        bookingNumber: secondBookingNumber,
        scheduledStart: new Date(appointmentStart.getTime() + 60 * 60_000),
        scheduledEnd: new Date(appointmentStart.getTime() + 75 * 60_000),
        status: "confirmed",
      },
      select: { id: true },
    }),
  ]);
  fixtureAppointmentIds.push(...appointments.map(({ id }) => id));
  fixtureBookingNumbers = {
    first: firstBookingNumber,
    second: secondBookingNumber,
  };

  await prisma.notification.create({
    data: {
      userId: firstUserId,
      title: `${fixturePrefix} unread`,
      message: "Test notification",
      category: "updates",
    },
    select: { id: true },
  });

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

  if (fixtureQueueEntryIds.length > 0) {
    await prisma.queueToken.deleteMany({
      where: { queueEntryId: { in: fixtureQueueEntryIds } },
    });
    await prisma.queueEntry.deleteMany({
      where: { id: { in: fixtureQueueEntryIds } },
    });
  }
  if (fixtureQueueSessionIds.length > 0) {
    await prisma.queueSession.updateMany({
      where: {
        id: { in: fixtureQueueSessionIds },
        status: { in: ["open", "stopping_incoming"] },
      },
      data: { status: "closed", closedAt: new Date() },
    });
    await prisma.queueSession.deleteMany({
      where: { id: { in: fixtureQueueSessionIds } },
    });
  }
  if (fixtureQueueLaneIds.length > 0) {
    await prisma.queueLane.deleteMany({
      where: { id: { in: fixtureQueueLaneIds } },
    });
  }
  if (fixtureBranchIds.length > 0) {
    await prisma.queueBranchConfiguration.deleteMany({
      where: { branchId: { in: fixtureBranchIds } },
    });
  }
  if (fixtureOtpRequestIds.length > 0) {
    await prisma.otpRequest.deleteMany({
      where: { id: { in: fixtureOtpRequestIds } },
    });
  }
  if (fixtureAppointmentIds.length > 0) {
    await prisma.appointment.deleteMany({
      where: { id: { in: fixtureAppointmentIds } },
    });
  }
  if (fixtureUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: fixtureUserIds } } });
  }
  if (fixtureBranchIds.length > 0 || fixtureServiceIds.length > 0) {
    await prisma.branchService.deleteMany({
      where: {
        OR: [
          { branchId: { in: fixtureBranchIds } },
          { serviceId: { in: fixtureServiceIds } },
        ],
      },
    });
  }
  if (fixtureBranchIds.length > 0) {
    await prisma.branch.deleteMany({ where: { id: { in: fixtureBranchIds } } });
  }
  if (fixtureServiceIds.length > 0) {
    await prisma.service.deleteMany({ where: { id: { in: fixtureServiceIds } } });
  }
  if (fixtureBusinessIds.length > 0) {
    await prisma.business.deleteMany({
      where: { id: { in: fixtureBusinessIds } },
    });
  }
  if (fixtureCategoryId) {
    await prisma.category.delete({ where: { id: fixtureCategoryId } });
  }

  await prisma.$disconnect();
});

test("customer endpoints reject unauthenticated requests", async () => {
  const paths = [
    "/api/v1/home",
    "/api/v1/categories",
    "/api/v1/businesses/nearby?latitude=0&longitude=0",
    "/api/v1/queues/me/active",
    "/api/v1/appointments/me/upcoming",
  ];

  for (const path of paths) {
    const response = await get(path);
    assert.equal(response.status, 401, path);
    assert.deepEqual(await response.json(), { status: "UNAUTHORIZED" });
  }
});

test("home returns customer data and empty personal summaries without location", async () => {
  const response = await get("/api/v1/home", fixtureUsers.empty);
  assert.equal(response.status, 200);

  const { data } = await response.json();
  assert.equal(data.customer.id, fixtureUsers.empty);
  assert.equal(data.customer.firstName, `${fixturePrefix}`);
  assert.ok(Array.isArray(data.categories));
  assert.deepEqual(data.nearbyBusinesses.items, []);
  assert.equal(data.nearbyBusinesses.pagination.total, 0);
  assert.equal(data.activeQueue, null);
  assert.equal(data.upcomingAppointment, null);
  assert.equal(data.unreadNotificationCount, 0);

  const invalidCoordinates = await get(
    "/api/v1/home?latitude=91&longitude=0",
    fixtureUsers.empty,
  );
  assert.equal(invalidCoordinates.status, 400);
  const unmatchedCoordinates = await get(
    "/api/v1/home?latitude=35",
    fixtureUsers.empty,
  );
  assert.equal(unmatchedCoordinates.status, 400);
});

test("categories and nearby businesses return supported data with pagination and distance", async () => {
  const categoryResponse = await get(
    "/api/v1/categories",
    fixtureUsers.empty,
  );
  assert.equal(categoryResponse.status, 200);
  const categories = (await categoryResponse.json()).data as Array<{
    id: string;
  }>;
  assert.ok(categories.some(({ id }) => id === fixtureCategoryId));

  const firstBranch = await prisma.branch.findUniqueOrThrow({
    where: { id: fixtureBranchIds[0] },
    select: { latitude: true, longitude: true },
  });
  const latitude = firstBranch.latitude.toNumber();
  const longitude = firstBranch.longitude.toNumber();
  const query = `latitude=${latitude}&longitude=${longitude}&radiusKm=1&limit=1`;
  const firstPageResponse = await get(
    `/api/v1/businesses/nearby?${query}&page=1`,
    fixtureUsers.empty,
  );
  const secondPageResponse = await get(
    `/api/v1/businesses/nearby?${query}&page=2`,
    fixtureUsers.empty,
  );
  assert.equal(firstPageResponse.status, 200);
  assert.equal(secondPageResponse.status, 200);

  const firstPage = (await firstPageResponse.json()).data;
  const secondPage = (await secondPageResponse.json()).data;
  assert.equal(firstPage.pagination.total, 3);
  assert.equal(firstPage.pagination.totalPages, 3);
  assert.equal(firstPage.items[0].business.id, fixtureBusinessIds[0]);
  assert.equal(firstPage.items[0].branch.distanceKm, 0);
  assert.equal(firstPage.items[0].services[0].name, `${fixturePrefix}-service`);
  assert.equal(firstPage.items[0].activeQueueSessions.length, 1);
  assert.notEqual(
    firstPage.items[0].business.id,
    secondPage.items[0].business.id,
  );
  assert.ok(secondPage.items[0].branch.distanceKm > 0.1);
  assert.ok(secondPage.items[0].branch.distanceKm < 0.12);

  const invalidCoordinates = await get(
    "/api/v1/businesses/nearby?latitude=91&longitude=0",
    fixtureUsers.empty,
  );
  assert.equal(invalidCoordinates.status, 400);
  const invalidLongitude = await get(
    "/api/v1/businesses/nearby?latitude=35&longitude=181",
    fixtureUsers.empty,
  );
  assert.equal(invalidLongitude.status, 400);
});

test("active queue and upcoming appointment are scoped to the authenticated customer", async () => {
  const firstQueueResponse = await get(
    "/api/v1/queues/me/active",
    fixtureUsers.first,
  );
  const secondQueueResponse = await get(
    "/api/v1/queues/me/active",
    fixtureUsers.second,
  );
  const emptyQueueResponse = await get(
    "/api/v1/queues/me/active",
    fixtureUsers.empty,
  );
  const firstQueue = (await firstQueueResponse.json()).data;
  const secondQueue = (await secondQueueResponse.json()).data;
  assert.equal(firstQueue.items.length, 1);
  assert.equal(secondQueue.items.length, 1);
  assert.equal(firstQueue.items[0].token.tokenDisplay, fixtureTokenDisplays.first);
  assert.equal(secondQueue.items[0].token.tokenDisplay, fixtureTokenDisplays.second);
  assert.notEqual(firstQueue.items[0].id, secondQueue.items[0].id);
  assert.deepEqual((await emptyQueueResponse.json()).data, { items: [] });

  const firstAppointmentResponse = await get(
    "/api/v1/appointments/me/upcoming",
    fixtureUsers.first,
  );
  const secondAppointmentResponse = await get(
    "/api/v1/appointments/me/upcoming",
    fixtureUsers.second,
  );
  const emptyAppointmentResponse = await get(
    "/api/v1/appointments/me/upcoming",
    fixtureUsers.empty,
  );
  const firstAppointment = (await firstAppointmentResponse.json()).data;
  const secondAppointment = (await secondAppointmentResponse.json()).data;
  assert.equal(firstAppointment.bookingNumber, fixtureBookingNumbers.first);
  assert.equal(secondAppointment.bookingNumber, fixtureBookingNumbers.second);
  assert.notEqual(firstAppointment.id, secondAppointment.id);
  assert.equal(firstAppointment.services[0].name, `${fixturePrefix}-service`);
  assert.equal((await emptyAppointmentResponse.json()).data, null);

  const branch = await prisma.branch.findUniqueOrThrow({
    where: { id: fixtureBranchIds[0] },
    select: { latitude: true, longitude: true },
  });
  const homeResponse = await get(
    `/api/v1/home?latitude=${branch.latitude.toNumber()}&longitude=${branch.longitude.toNumber()}`,
    fixtureUsers.first,
  );
  assert.equal(homeResponse.status, 200);
  const { data: home } = await homeResponse.json();
  assert.equal(home.activeQueue.tokenDisplay, fixtureTokenDisplays.first);
  assert.equal(home.upcomingAppointment.bookingNumber, fixtureBookingNumbers.first);
  assert.equal(home.unreadNotificationCount, 1);
  assert.equal(
    home.nearbyBusinesses.items[0].business.id,
    fixtureBusinessIds[0],
  );
});

test("development test OTP bypasses SMS and remains backend-verified", async () => {
  process.env.NODE_ENV = "production";
  assert.equal(
    sendSignupOtpSchema.safeParse({
      fullName: "Local Test",
      phone: DEVELOPMENT_OTP_TEST_PHONE,
    }).success,
    false,
  );
  process.env.NODE_ENV = "development";

  const usageBefore = await prisma.smsTrialUsage.findUnique({
    where: { id: 1 },
    select: { reservedSends: true },
  });
  const existingTestUser = await prisma.user.findUnique({
    where: { phone: DEVELOPMENT_OTP_TEST_PHONE },
    select: { id: true },
  });
  const sendResponse = await fetch(
    `${baseUrl}/api/v1/auth/${existingTestUser ? "login" : "signup"
    }/otp/send`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        existingTestUser
          ? { phone: DEVELOPMENT_OTP_TEST_PHONE }
          : {
            fullName: "Local Test",
            phone: DEVELOPMENT_OTP_TEST_PHONE,
          },
      ),
    },
  );
  assert.equal(sendResponse.status, 201);

  const sendResult = await sendResponse.json();
  assert.equal("otp" in sendResult, false);
  fixtureOtpRequestIds.push(sendResult.requestId);
  const storedRequest = await prisma.otpRequest.findUniqueOrThrow({
    where: { id: sendResult.requestId },
    select: { otpHash: true, deliveryStatus: true },
  });
  assert.equal(storedRequest.deliveryStatus, "sent");
  assert.notEqual(storedRequest.otpHash, DEVELOPMENT_OTP_TEST_CODE);

  const usageAfter = await prisma.smsTrialUsage.findUnique({
    where: { id: 1 },
    select: { reservedSends: true },
  });
  assert.equal(
    usageAfter?.reservedSends ?? 0,
    usageBefore?.reservedSends ?? 0,
  );

  const verifyResponse = await fetch(`${baseUrl}/api/v1/auth/otp/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      phone: DEVELOPMENT_OTP_TEST_PHONE,
      otp: DEVELOPMENT_OTP_TEST_CODE,
    }),
  });
  assert.equal(verifyResponse.status, 200);
  const verification = await verifyResponse.json();
  if (!existingTestUser) {
    fixtureUserIds.push(verification.user.id);
  }

  const wrongCodeResponse = await fetch(
    `${baseUrl}/api/v1/auth/otp/verify`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phone: DEVELOPMENT_OTP_TEST_PHONE,
        otp: "654321",
      }),
    },
  );
  assert.equal(wrongCodeResponse.status, 409);
});
