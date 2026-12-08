import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { BusinessVerificationStatus } from "../generated/prisma/enums.js";

const testDatabaseUrl =
  process.env.VISIBILITY_HARDENING_TEST_DATABASE_URL ??
  process.env.ADMIN_VERIFICATION_TEST_DATABASE_URL ??
  process.env.BUSINESS_MANAGEMENT_TEST_DATABASE_URL ??
  process.env.QUEUE_INFO_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set VISIBILITY_HARDENING_TEST_DATABASE_URL or another dedicated test database URL",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error("The test database URL must point to a dedicated test database");
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { generateAccessToken } = await import("../src/utils/jwt_utils.js");
const { app } = await import("../src/app.js");

type VisibilityFixture = {
  label: string;
  businessId: string;
  branchId: string;
  serviceId: string;
  branchServiceId: string;
  laneId: string;
  sessionId: string;
  sessionLaneId: string;
};

const prefix = `vis-harden-${randomUUID().slice(0, 8)}`;
const businessIds: string[] = [];
const branchIds: string[] = [];
const userIds: string[] = [];
const serviceIds: string[] = [];
let categoryId: string;
let emptyCategoryId: string;
let customerId: string;
let customerToken: string;
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const api = async (
  method: string,
  path: string,
  token?: string,
  body?: unknown,
) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
};

const createFullFixture = async (
  label: string,
  options: {
    status: "active" | "inactive";
    verificationStatus: BusinessVerificationStatus | null;
    category: string;
  },
): Promise<VisibilityFixture> => {
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  const fixture = await prisma.$transaction(async (tx) => {
    const business = await tx.business.create({
      data: {
        name: `${prefix}-${label}`,
        description: `${prefix} description ${label}`,
        status: options.status,
        verificationStatus: options.verificationStatus,
      },
      select: { id: true },
    });

    await tx.businessCategory.create({
      data: { businessId: business.id, categoryId: options.category },
    });

    const branch = await tx.branch.create({
      data: {
        businessId: business.id,
        name: `${prefix}-branch-${label}`,
        address: `${label} Street 1`,
        city: "Testville",
        latitude: "28.6139000",
        longitude: "77.2090000",
        phone: "+919800000001",
        isActive: true,
      },
      select: { id: true },
    });

    const service = await tx.service.create({
      data: {
        businessId: business.id,
        name: `${prefix}-svc-${label}`,
        description: `${label} service`,
      },
      select: { id: true },
    });

    const branchService = await tx.branchService.create({
      data: {
        branchId: branch.id,
        serviceId: service.id,
        price: "200.00",
        durationMinutes: 30,
        isActive: true,
        queueEnabled: true,
        appointmentEnabled: true,
      },
      select: { id: true },
    });

    await tx.queueBranchConfiguration.create({
      data: {
        branchId: branch.id,
        operatingModel: "VISIT",
        timezone: "UTC",
        closingTime: new Date("1970-01-01T22:00:00.000Z"),
      },
    });

    const lane = await tx.queueLane.create({
      data: {
        branchId: branch.id,
        kind: "VISIT",
        branchServiceId: null,
        name: `${prefix}-lane-${label}`,
        capacity: 10,
        tokenPrefix: "VH",
        isActive: true,
      },
      select: { id: true },
    });

    const session = await tx.queueSession.create({
      data: {
        branchId: branch.id,
        sessionDate,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 60 * 60_000),
        openedAt: now,
        status: "open",
      },
      select: { id: true },
    });

    const sessionLane = await tx.queueSessionLane.create({
      data: {
        sessionId: session.id,
        laneId: lane.id,
        branchId: branch.id,
        capacity: 10,
        tokenPrefix: "VH",
      },
      select: { id: true },
    });

    await tx.branchAppointmentConfiguration.create({
      data: {
        branchId: branch.id,
        acceptsAppointments: true,
        timezone: "UTC",
        slotIntervalMinutes: 30,
        bufferMinutes: 0,
        bookingCutoffMinutes: 15,
        cancellationCutoffMinutes: 60,
        reschedulingCutoffMinutes: 60,
        maxAdvanceBookingDays: 14,
      },
    });

    for (let day = 0; day < 7; day += 1) {
      await tx.branchOperatingHours.create({
        data: {
          branchId: branch.id,
          dayOfWeek: day,
          startTime: new Date("1970-01-01T08:00:00.000Z"),
          endTime: new Date("1970-01-01T20:00:00.000Z"),
          isClosed: false,
        },
      });
    }

    const staffUser = await tx.user.create({
      data: {
        fullName: `${prefix}-staff-${label}`,
        phone: `${prefix}-st-${label}`,
        status: "active",
      },
      select: { id: true },
    });

    const member = await tx.businessMember.create({
      data: {
        userId: staffUser.id,
        businessId: business.id,
        role: "STAFF",
      },
      select: { id: true },
    });

    const staff = await tx.branchStaff.create({
      data: {
        memberId: member.id,
        branchId: branch.id,
        status: "active",
      },
      select: { id: true },
    });

    await tx.staffService.create({
      data: { branchStaffId: staff.id, branchServiceId: branchService.id },
    });

    for (let day = 0; day < 7; day += 1) {
      await tx.staffSchedule.create({
        data: {
          branchStaffId: staff.id,
          dayOfWeek: day,
          startTime: new Date("1970-01-01T08:00:00.000Z"),
          endTime: new Date("1970-01-01T20:00:00.000Z"),
          isAvailable: true,
        },
      });
    }

    return {
      staffUserId: staffUser.id,
      fixture: {
        label,
        businessId: business.id,
        branchId: branch.id,
        serviceId: service.id,
        branchServiceId: branchService.id,
        laneId: lane.id,
        sessionId: session.id,
        sessionLaneId: sessionLane.id,
      },
    };
  });

  businessIds.push(fixture.fixture.businessId);
  branchIds.push(fixture.fixture.branchId);
  serviceIds.push(fixture.fixture.serviceId);
  userIds.push(fixture.staffUserId);

  return fixture.fixture;
};

before(async () => {
  const cat = await prisma.category.create({
    data: { name: `${prefix}-cat`, icon: "store" },
    select: { id: true },
  });
  categoryId = cat.id;

  const hiddenOnlyCat = await prisma.category.create({
    data: { name: `${prefix}-hidden-cat`, icon: "visibility_off" },
    select: { id: true },
  });
  emptyCategoryId = hiddenOnlyCat.id;

  const customer = await prisma.user.create({
    data: {
      fullName: `${prefix}-customer`,
      phone: `${prefix}-cust`,
      status: "active",
    },
    select: { id: true },
  });
  userIds.push(customer.id);
  customerId = customer.id;
  customerToken = await generateAccessToken(customer.id);

  server = app.listen(0);
  await once(server, "listening");
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server!.close((err) => (err ? reject(err) : resolve()));
    });
  }
  await prisma.favorite.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.appointmentService.deleteMany({
    where: { appointment: { branchId: { in: branchIds } } },
  });
  await prisma.appointment.deleteMany({ where: { branchId: { in: branchIds } } });
  await prisma.queueEntryService.deleteMany({
    where: { queueEntry: { branchId: { in: branchIds } } },
  });
  await prisma.queueEntry.deleteMany({ where: { branchId: { in: branchIds } } });
  await prisma.queueSession.updateMany({
    where: { branchId: { in: branchIds }, status: { not: "closed" } },
    data: { status: "closed", closedAt: new Date() },
  });
  await prisma.queueSessionLane.deleteMany({ where: { branchId: { in: branchIds } } });
  await prisma.queueSession.deleteMany({ where: { branchId: { in: branchIds } } });
  await prisma.queueLane.deleteMany({ where: { branchId: { in: branchIds } } });
  await prisma.queueBranchConfiguration.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
  await prisma.category.deleteMany({
    where: { id: { in: [categoryId, emptyCategoryId] } },
  });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

test("Legacy NULL, DRAFT, PENDING_REVIEW, REJECTED, SUSPENDED, and APPROVED+inactive are hidden everywhere; only APPROVED+active is public", async () => {
  const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);

  const hiddenFixtures = [
    await createFullFixture("null-legacy", {
      status: "active",
      verificationStatus: null,
      category: emptyCategoryId,
    }),
    await createFullFixture("draft", {
      status: "active",
      verificationStatus: BusinessVerificationStatus.DRAFT,
      category: categoryId,
    }),
    await createFullFixture("pending", {
      status: "active",
      verificationStatus: BusinessVerificationStatus.PENDING_REVIEW,
      category: categoryId,
    }),
    await createFullFixture("rejected", {
      status: "active",
      verificationStatus: BusinessVerificationStatus.REJECTED,
      category: categoryId,
    }),
    await createFullFixture("suspended", {
      status: "active",
      verificationStatus: BusinessVerificationStatus.SUSPENDED,
      category: categoryId,
    }),
    await createFullFixture("approved-inactive", {
      status: "inactive",
      verificationStatus: BusinessVerificationStatus.APPROVED,
      category: categoryId,
    }),
  ];

  const approvedActive = await createFullFixture("approved-active", {
    status: "active",
    verificationStatus: BusinessVerificationStatus.APPROVED,
    category: categoryId,
  });

  // Search returns ONLY approvedActive business and service
  const searchRes = await api(
    "GET",
    `/api/v1/search?q=${encodeURIComponent(prefix)}&page=1&limit=20`,
  );
  assert.equal(searchRes.status, 200);
  const searchData = searchRes.body.data as {
    businesses: { items: Array<{ id: string }> };
    services: { items: Array<{ service: { id: string }; business: { id: string } }> };
  };
  assert.deepEqual(
    searchData.businesses.items.map((b) => b.id),
    [approvedActive.businessId],
  );
  assert.deepEqual(
    searchData.services.items.map((s) => s.service.id),
    [approvedActive.serviceId],
  );

  // Categories endpoint omits emptyCategory (only null-legacy belongs to it) & includes categoryId
  const catsRes = await api("GET", "/api/v1/categories", customerToken);
  assert.equal(catsRes.status, 200);
  const catIds = (catsRes.body.data as Array<{ id: string }>).map((c) => c.id);
  assert.ok(!catIds.includes(emptyCategoryId));
  assert.ok(catIds.includes(categoryId));

  // Category business listing includes ONLY approvedActive
  const catBizRes = await api(
    "GET",
    `/api/v1/categories/${categoryId}/businesses?page=1&limit=20`,
  );
  assert.equal(catBizRes.status, 200);
  const catBizIds = (catBizRes.body.data as { items: Array<{ id: string }> }).items.map(
    (b) => b.id,
  );
  assert.deepEqual(catBizIds, [approvedActive.businessId]);

  // Home nearby & /businesses/nearby return ONLY approvedActive within prefixed subset
  const nearbyRes = await api(
    "GET",
    `/api/v1/businesses/nearby?latitude=28.6139&longitude=77.2090&radiusKm=5&page=1&limit=50`,
    customerToken,
  );
  assert.equal(nearbyRes.status, 200);
  const nearbyIds = (
    nearbyRes.body.data as { items: Array<{ business: { id: string } }> }
  ).items.map((item) => item.business.id);
  assert.ok(nearbyIds.includes(approvedActive.businessId));
  for (const hidden of hiddenFixtures) {
    assert.ok(
      !nearbyIds.includes(hidden.businessId),
      `Expected ${hidden.label} to be excluded from nearby`,
    );
  }

  const homeRes = await api(
    "GET",
    `/api/v1/home?latitude=28.6139&longitude=77.2090&radiusKm=5&limit=50`,
    customerToken,
  );
  assert.equal(homeRes.status, 200);
  const homeData = homeRes.body.data as {
    categories: Array<{ id: string }>;
    nearbyBusinesses: { items: Array<{ business: { id: string } }> };
  };
  assert.ok(!homeData.categories.some((c) => c.id === emptyCategoryId));
  assert.ok(
    homeData.nearbyBusinesses.items.some(
      (i) => i.business.id === approvedActive.businessId,
    ),
  );
  for (const hidden of hiddenFixtures) {
    assert.ok(
      !homeData.nearbyBusinesses.items.some(
        (i) => i.business.id === hidden.businessId,
      ),
      `Expected ${hidden.label} to be excluded from home nearby`,
    );
  }

  // Every hidden state fails public details, branches, services, reviews, favorites, queue info, queue submission, and appointment slots/booking
  for (const hidden of hiddenFixtures) {
    assert.equal(
      (await api("GET", `/api/v1/businesses/${hidden.businessId}`)).status,
      404,
    );
    assert.equal(
      (await api("GET", `/api/v1/businesses/${hidden.businessId}/branches`)).status,
      404,
    );
    assert.equal(
      (await api("GET", `/api/v1/branches/${hidden.branchId}`)).status,
      404,
    );
    assert.equal(
      (await api("GET", `/api/v1/branches/${hidden.branchId}/services`)).status,
      404,
    );
    assert.equal(
      (await api("GET", `/api/v1/businesses/${hidden.businessId}/reviews`)).status,
      404,
    );
    assert.equal(
      (
        await api("POST", "/api/v1/favorites", customerToken, {
          type: "business",
          targetId: hidden.businessId,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await api("POST", "/api/v1/favorites", customerToken, {
          type: "service",
          targetId: hidden.serviceId,
        })
      ).status,
      404,
    );
    assert.equal(
      (await api("GET", `/api/v1/branches/${hidden.branchId}/queue`)).status,
      404,
    );
    assert.equal(
      (
        await api(
          "POST",
          `/api/v1/branches/${hidden.branchId}/queue/entries`,
          customerToken,
          {
            branchServiceIds: [hidden.branchServiceId],
            idempotencyKey: `${prefix}-q-${hidden.label}`,
          },
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await api(
          "GET",
          `/api/v1/branches/${hidden.branchId}/appointment-slots?date=${tomorrow}&branchServiceIds=${hidden.branchServiceId}`,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await api(
          "POST",
          `/api/v1/branches/${hidden.branchId}/appointments`,
          customerToken,
          {
            branchServiceIds: [hidden.branchServiceId],
            scheduledStart: `${tomorrow}T09:00:00.000Z`,
          },
        )
      ).status,
      404,
    );
  }

  // APPROVED + active business succeeds across all customer endpoints
  assert.equal(
    (await api("GET", `/api/v1/businesses/${approvedActive.businessId}`)).status,
    200,
  );
  assert.equal(
    (await api("GET", `/api/v1/branches/${approvedActive.branchId}`)).status,
    200,
  );
  assert.equal(
    (await api("GET", `/api/v1/branches/${approvedActive.branchId}/services`)).status,
    200,
  );
  assert.equal(
    (await api("GET", `/api/v1/businesses/${approvedActive.businessId}/reviews`))
      .status,
    200,
  );
  assert.equal(
    (
      await api("POST", "/api/v1/favorites", customerToken, {
        type: "business",
        targetId: approvedActive.businessId,
      })
    ).status,
    201,
  );
  assert.equal(
    (await api("GET", `/api/v1/branches/${approvedActive.branchId}/queue`)).status,
    200,
  );
  assert.equal(
    (
      await api(
        "POST",
        `/api/v1/branches/${approvedActive.branchId}/queue/entries`,
        customerToken,
        {
          branchServiceIds: [approvedActive.branchServiceId],
          idempotencyKey: `${prefix}-q-${approvedActive.label}`,
        },
      )
    ).status,
    201,
  );

  const slotsRes = await api(
    "GET",
    `/api/v1/branches/${approvedActive.branchId}/appointment-slots?date=${tomorrow}&branchServiceIds=${approvedActive.branchServiceId}`,
  );
  assert.equal(slotsRes.status, 200);
  const slotList = (
    slotsRes.body.data as { slots: Array<{ scheduledStart: string }> }
  ).slots;
  assert.ok(slotList.length > 0);

  const bookRes = await api(
    "POST",
    `/api/v1/branches/${approvedActive.branchId}/appointments`,
    customerToken,
    {
      branchServiceIds: [approvedActive.branchServiceId],
      scheduledStart: slotList[0].scheduledStart,
      idempotencyKey: `${prefix}-appt-${approvedActive.label}`,
    },
  );
  assert.equal(bookRes.status, 201);
});

test("Existing customer queue & appointment history remains accessible when business has NULL or non-approved status", async () => {
  const cat = categoryId;
  const legacyBiz = await createFullFixture("legacy-history", {
    status: "active",
    verificationStatus: null,
    category: cat,
  });
  const suspendedBiz = await createFullFixture("suspended-history", {
    status: "inactive",
    verificationStatus: BusinessVerificationStatus.SUSPENDED,
    category: cat,
  });

  const legacyQueueEntry = await prisma.queueEntry.create({
    data: {
      customerId,
      branchId: legacyBiz.branchId,
      queueLaneId: legacyBiz.laneId,
      sessionLaneId: legacyBiz.sessionLaneId,
      entryType: "CUSTOMER_VISIT",
      status: "COMPLETED",
      completedAt: new Date(),
    },
    select: { id: true },
  });

  const suspendedQueueEntry = await prisma.queueEntry.create({
    data: {
      customerId,
      branchId: suspendedBiz.branchId,
      queueLaneId: suspendedBiz.laneId,
      sessionLaneId: suspendedBiz.sessionLaneId,
      entryType: "CUSTOMER_VISIT",
      status: "CANCELLED",
      cancelledAt: new Date(),
    },
    select: { id: true },
  });

  const pastStart = new Date(Date.now() - 86_400_000);
  const pastEnd = new Date(pastStart.getTime() + 1_800_000);

  const legacyAppt = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: legacyBiz.branchId,
      bookingNumber: `${prefix}-LEG-1`,
      scheduledStart: pastStart,
      scheduledEnd: pastEnd,
      totalPrice: "200.00",
      totalDurationMinutes: 30,
      status: "completed",
    },
    select: { id: true },
  });

  const suspendedAppt = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: suspendedBiz.branchId,
      bookingNumber: `${prefix}-SUSP-1`,
      scheduledStart: pastStart,
      scheduledEnd: pastEnd,
      totalPrice: "200.00",
      totalDurationMinutes: 30,
      status: "cancelled",
      cancelledAt: new Date(),
    },
    select: { id: true },
  });

  // Still hidden from public discovery
  assert.equal(
    (await api("GET", `/api/v1/businesses/${legacyBiz.businessId}`)).status,
    404,
  );
  assert.equal(
    (await api("GET", `/api/v1/businesses/${suspendedBiz.businessId}`)).status,
    404,
  );

  // Customer queue history & single entry details remain accessible (200)
  const queueHistRes = await api(
    "GET",
    "/api/v1/queues/me/history",
    customerToken,
  );
  assert.equal(queueHistRes.status, 200);
  const queueHistIds = (
    queueHistRes.body.data as { items: Array<{ id: string }> }
  ).items.map((item) => item.id);
  assert.ok(queueHistIds.includes(legacyQueueEntry.id));
  assert.ok(queueHistIds.includes(suspendedQueueEntry.id));

  assert.equal(
    (
      await api(
        "GET",
        `/api/v1/queue/entries/${legacyQueueEntry.id}`,
        customerToken,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await api(
        "GET",
        `/api/v1/queue/entries/${suspendedQueueEntry.id}`,
        customerToken,
      )
    ).status,
    200,
  );

  // Customer appointment history & single appointment details remain accessible (200)
  const apptHistRes = await api(
    "GET",
    "/api/v1/appointments/me/history",
    customerToken,
  );
  assert.equal(apptHistRes.status, 200);
  const apptHistIds = (
    apptHistRes.body.data as { items: Array<{ id: string }> }
  ).items.map((item) => item.id);
  assert.ok(apptHistIds.includes(legacyAppt.id));
  assert.ok(apptHistIds.includes(suspendedAppt.id));

  assert.equal(
    (
      await api(
        "GET",
        `/api/v1/appointments/${legacyAppt.id}`,
        customerToken,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await api(
        "GET",
        `/api/v1/appointments/${suspendedAppt.id}`,
        customerToken,
      )
    ).status,
    200,
  );
});
