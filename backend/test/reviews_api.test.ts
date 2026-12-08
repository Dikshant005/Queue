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
  ReviewModerationStatus,
} from "../generated/prisma/enums.js";
import { prisma } from "../src/lib/prisma.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.REVIEWS_TEST_DATABASE_URL ??
  process.env.NOTIFICATIONS_TEST_DATABASE_URL ??
  process.env.ACTIVITY_TEST_DATABASE_URL ??
  process.env.APPOINTMENT_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error(
    "Set REVIEWS_TEST_DATABASE_URL, NOTIFICATIONS_TEST_DATABASE_URL, ACTIVITY_TEST_DATABASE_URL, APPOINTMENT_TEST_DATABASE_URL, or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}
if (!testDatabaseUrl.includes("flowguard_test")) {
  throw new Error("Refusing to run reviews tests outside flowguard_test");
}

process.env.DATABASE_URL = testDatabaseUrl;
process.env.NODE_ENV = "test";

const { app } = await import("../src/app.js");

const prefix = `reviews-test-${randomUUID()}`;
let server: ReturnType<typeof app.listen> | undefined;
let baseUrl = "";
let seq = 0;

const userIds: string[] = [];
const businessIds: string[] = [];
const branchIds: string[] = [];
const serviceIds: string[] = [];
const laneIds: string[] = [];
const sessionIds: string[] = [];
const appointmentIds: string[] = [];
const reviewIds: string[] = [];

const nextPhone = () => {
  seq += 1;
  return `${prefix}-ph-${seq}-${randomUUID().slice(0, 6)}`;
};

const createUser = async (label: string, fullName?: string) => {
  const user = await prisma.user.create({
    data: {
      fullName: fullName ?? `${prefix} ${label}`,
      phone: nextPhone(),
      email: `${prefix}-${label}-${seq}@example.test`,
      status: "active",
    },
    select: { id: true },
  });
  userIds.push(user.id);
  return user.id;
};

const createBusinessWithBranches = async (label: string) => {
  const ownerId = await createUser(`${label}-owner`);
  const business = await prisma.business.create({
    data: {
      name: `${prefix} Biz ${label}`,
      status: "active",
      verificationStatus: "APPROVED",
    },
    select: { id: true },
  });
  businessIds.push(business.id);

  await prisma.businessOwnership.create({
    data: { businessId: business.id, userId: ownerId },
  });

  const makeBranch = async (suffix: string, lat = "28.6139000", lng = "77.2090000") => {
    const branch = await prisma.branch.create({
      data: {
        businessId: business.id,
        name: `${prefix} Branch ${label}-${suffix}`,
        address: "100 Review Plaza",
        city: "New Delhi",
        latitude: lat,
        longitude: lng,
        phone: nextPhone(),
        isActive: true,
      },
      select: { id: true },
    });
    branchIds.push(branch.id);
    return branch.id;
  };

  const branchA = await makeBranch("A");
  const branchB = await makeBranch("B", "28.6140000", "77.2091000");

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: branchA,
      operatingModel: "VISIT",
      timezone: "Asia/Kolkata",
      closingTime: new Date("1970-01-01T23:59:00.000Z"),
    },
  });

  const svcPrimary = await prisma.service.create({
    data: { businessId: business.id, name: `${prefix} Primary Service` },
    select: { id: true },
  });
  const svcSecondary = await prisma.service.create({
    data: { businessId: business.id, name: `${prefix} Other Service` },
    select: { id: true },
  });
  serviceIds.push(svcPrimary.id, svcSecondary.id);

  const bsPrimaryA = await prisma.branchService.create({
    data: {
      branchId: branchA,
      serviceId: svcPrimary.id,
      price: "250.00",
      durationMinutes: 30,
      isActive: true,
      appointmentEnabled: true,
      queueEnabled: true,
    },
    select: { id: true },
  });
  const bsSecondaryB = await prisma.branchService.create({
    data: {
      branchId: branchB,
      serviceId: svcSecondary.id,
      price: "300.00",
      durationMinutes: 30,
      isActive: true,
      appointmentEnabled: true,
      queueEnabled: true,
    },
    select: { id: true },
  });

  const laneA = await prisma.queueLane.create({
    data: {
      branchId: branchA,
      kind: QueueLaneKind.VISIT,
      branchServiceId: null,
      name: "Visit Lane",
      capacity: 10,
      tokenPrefix: "V",
      isActive: true,
    },
    select: { id: true },
  });
  laneIds.push(laneA.id);

  const sessionA = await prisma.queueSession.create({
    data: {
      branchId: branchA,
      sessionDate: new Date("2026-12-07T00:00:00.000Z"),
      startsAt: new Date("2026-12-07T03:00:00.000Z"),
      endsAt: new Date("2026-12-07T20:00:00.000Z"),
      status: "closed",
    },
    select: { id: true },
  });
  sessionIds.push(sessionA.id);

  const sessionLaneA = await prisma.queueSessionLane.create({
    data: {
      sessionId: sessionA.id,
      laneId: laneA.id,
      branchId: branchA,
      capacity: 10,
      tokenPrefix: "V",
      isPaused: false,
    },
    select: { id: true },
  });

  await prisma.queueSession.update({
    where: { id: sessionA.id },
    data: { status: "open", openedAt: new Date() },
  });

  const createStaffMember = async (
    staffLabel: string,
    targetBranchId: string,
    role: QueueStaffRole,
    overrides: Array<{ permission: QueuePermission; granted: boolean }> = [],
  ) => {
    const userId = await createUser(`${label}-${staffLabel}`);
    const member = await prisma.businessMember.create({
      data: { businessId: business.id, userId, role: "staff" },
      select: { id: true },
    });
    const branchStaff = await prisma.branchStaff.create({
      data: { branchId: targetBranchId, memberId: member.id, status: "active" },
      select: { id: true },
    });
    await prisma.branchStaffRole.create({
      data: { branchStaffId: branchStaff.id, role },
    });
    for (const override of overrides) {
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

  const managerA = await createStaffMember("mgr-a", branchA, QueueStaffRole.BRANCH_MANAGER);
  const operatorA = await createStaffMember("op-a", branchA, QueueStaffRole.QUEUE_OPERATOR);
  const serviceStaffA = await createStaffMember("svc-a", branchA, QueueStaffRole.SERVICE_STAFF);
  const overriddenStaffA = await createStaffMember(
    "ovr-a",
    branchA,
    QueueStaffRole.QUEUE_OPERATOR,
    [{ permission: QueuePermission.MANAGE_REVIEWS, granted: true }],
  );
  const managerB = await createStaffMember("mgr-b", branchB, QueueStaffRole.BRANCH_MANAGER);

  return {
    ownerId,
    businessId: business.id,
    branchA,
    branchB,
    svcPrimaryId: svcPrimary.id,
    svcSecondaryId: svcSecondary.id,
    bsPrimaryAId: bsPrimaryA.id,
    bsSecondaryBId: bsSecondaryB.id,
    laneAId: laneA.id,
    sessionLaneAId: sessionLaneA.id,
    managerA,
    operatorA,
    serviceStaffA,
    overriddenStaffA,
    managerB,
  };
};

const seedQueueEntry = async (
  customerId: string,
  branchId: string,
  laneId: string,
  sessionLaneId: string,
  branchServiceId: string,
  status: QueueEntryStatus,
) => {
  const entry = await prisma.queueEntry.create({
    data: {
      branchId,
      customerId,
      queueLaneId: laneId,
      sessionLaneId,
      entryType: QueueEntryType.CUSTOMER_VISIT,
      status,
      completedAt: status === QueueEntryStatus.COMPLETED ? new Date() : null,
      services: {
        create: {
          branchService: {
            connect: {
              branchId_id: { branchId, id: branchServiceId },
            },
          },
          serviceNameSnapshot: "Primary Service",
          servicePriceSnapshot: "250.00",
          durationMinutesSnapshot: 30,
          serviceOrder: 0,
        },
      },
    },
    select: { id: true },
  });
  return entry.id;
};

const seedAppointment = async (
  userId: string,
  branchId: string,
  branchServiceId: string,
  status: "confirmed" | "completed" | "cancelled" | "no_show",
) => {
  seq += 1;
  const start = new Date("2026-12-08T09:00:00.000Z");
  const end = new Date("2026-12-08T09:30:00.000Z");
  const appt = await prisma.appointment.create({
    data: {
      userId,
      branchId,
      bookingNumber: `${prefix}-appt-${seq}`,
      scheduledStart: start,
      scheduledEnd: end,
      totalPrice: "250.00",
      totalDurationMinutes: 30,
      status,
      appointmentServices: {
        create: {
          branchServiceId,
          serviceNameSnapshot: "Primary Service",
          price: "250.00",
          durationMinutes: 30,
          serviceOrder: 0,
          scheduledStart: start,
          scheduledEnd: end,
        },
      },
    },
    select: { id: true },
  });
  appointmentIds.push(appt.id);
  return appt.id;
};

const apiRequest = async <T = any>(
  path: string,
  options: { method?: string; userId?: string; body?: unknown } = {},
): Promise<{ status: number; body: T }> => {
  const headers: Record<string, string> = {};
  if (options.userId) {
    headers.authorization = `Bearer ${await generateAccessToken(options.userId)}`;
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: (text ? JSON.parse(text) : null) as T,
  };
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
      server!.close((error) => (error ? reject(error) : resolve()));
    });
  }

  await prisma.reviewReport.deleteMany({
    where: {
      OR: [
        { reviewId: { in: reviewIds } },
        { review: { branchId: { in: branchIds } } },
      ],
    },
  });
  await prisma.reviewEvent.deleteMany({
    where: {
      OR: [
        { reviewId: { in: reviewIds } },
        { review: { branchId: { in: branchIds } } },
      ],
    },
  });
  await prisma.review.deleteMany({
    where: {
      OR: [{ id: { in: reviewIds } }, { branchId: { in: branchIds } }],
    },
  });
  await prisma.queueEntryService.deleteMany({
    where: { queueEntry: { branchId: { in: branchIds } } },
  });
  await prisma.queueEntry.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.appointmentService.deleteMany({
    where: { appointmentId: { in: appointmentIds } },
  });
  await prisma.appointment.deleteMany({
    where: { id: { in: appointmentIds } },
  });
  await prisma.queueSession.updateMany({
    where: { id: { in: sessionIds }, status: { not: "closed" } },
    data: { status: "closed", closedAt: new Date() },
  });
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
  await prisma.branchPermissionOverride.deleteMany({
    where: { branchStaff: { branchId: { in: branchIds } } },
  });
  await prisma.branchStaffRole.deleteMany({
    where: { branchStaff: { branchId: { in: branchIds } } },
  });
  await prisma.branchStaff.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.businessMember.deleteMany({
    where: { businessId: { in: businessIds } },
  });
  await prisma.branchService.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.service.deleteMany({
    where: { id: { in: serviceIds } },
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
});

test("eligible queue & appointment reviews, eligibility enforcement, duplicate & concurrent duplicate prevention", async () => {
  const biz = await createBusinessWithBranches("elig");
  const custA = await createUser("cust-a", "Customer Alpha");
  const custB = await createUser("cust-b", "Customer Beta");

  // 1. Ineligible source statuses and malformed requests
  const pendingEntry = await seedQueueEntry(
    custA,
    biz.branchA,
    biz.laneAId,
    biz.sessionLaneAId,
    biz.bsPrimaryAId,
    QueueEntryStatus.PENDING_APPROVAL,
  );
  const cancelledEntry = await seedQueueEntry(
    custA,
    biz.branchA,
    biz.laneAId,
    biz.sessionLaneAId,
    biz.bsPrimaryAId,
    QueueEntryStatus.CANCELLED,
  );
  const declinedEntry = await seedQueueEntry(
    custA,
    biz.branchA,
    biz.laneAId,
    biz.sessionLaneAId,
    biz.bsPrimaryAId,
    QueueEntryStatus.DECLINED,
  );
  const noShowEntry = await seedQueueEntry(
    custA,
    biz.branchA,
    biz.laneAId,
    biz.sessionLaneAId,
    biz.bsPrimaryAId,
    QueueEntryStatus.NO_SHOW,
  );
  const completedEntry = await seedQueueEntry(
    custA,
    biz.branchA,
    biz.laneAId,
    biz.sessionLaneAId,
    biz.bsPrimaryAId,
    QueueEntryStatus.COMPLETED,
  );

  for (const ineligibleEntry of [
    pendingEntry,
    cancelledEntry,
    declinedEntry,
    noShowEntry,
  ]) {
    const res = await apiRequest("/api/v1/reviews", {
      method: "POST",
      userId: custA,
      body: { queueEntryId: ineligibleEntry, rating: 5, comment: "Nice" },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.status, "INTERACTION_NOT_COMPLETED");
  }

  const confirmedAppt = await seedAppointment(
    custA,
    biz.branchA,
    biz.bsPrimaryAId,
    "confirmed",
  );
  const cancelledAppt = await seedAppointment(
    custA,
    biz.branchA,
    biz.bsPrimaryAId,
    "cancelled",
  );
  const noShowAppt = await seedAppointment(
    custA,
    biz.branchA,
    biz.bsPrimaryAId,
    "no_show",
  );
  const completedAppt = await seedAppointment(
    custA,
    biz.branchA,
    biz.bsPrimaryAId,
    "completed",
  );

  for (const ineligibleAppt of [confirmedAppt, cancelledAppt, noShowAppt]) {
    const res = await apiRequest("/api/v1/reviews", {
      method: "POST",
      userId: custA,
      body: { appointmentId: ineligibleAppt, rating: 4 },
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.status, "INTERACTION_NOT_COMPLETED");
  }

  // Foreign user cannot review custA's completed visit
  const foreignAttempt = await apiRequest("/api/v1/reviews", {
    method: "POST",
    userId: custB,
    body: { queueEntryId: completedEntry, rating: 5 },
  });
  assert.equal(foreignAttempt.status, 404);

  // Validation: boundary ratings, missing source, both sources, mismatched serviceId, strict extra fields
  assert.equal(
    (
      await apiRequest("/api/v1/reviews", {
        method: "POST",
        userId: custA,
        body: { queueEntryId: completedEntry, rating: 6 },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await apiRequest("/api/v1/reviews", {
        method: "POST",
        userId: custA,
        body: {
          queueEntryId: completedEntry,
          appointmentId: completedAppt,
          rating: 5,
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await apiRequest("/api/v1/reviews", {
        method: "POST",
        userId: custA,
        body: {
          queueEntryId: completedEntry,
          rating: 5,
          branchId: biz.branchB,
        },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await apiRequest("/api/v1/reviews", {
        method: "POST",
        userId: custA,
        body: {
          queueEntryId: completedEntry,
          serviceId: biz.svcSecondaryId,
          rating: 5,
        },
      })
    ).status,
    400,
  );

  // 2. Concurrent duplicate submissions for completedEntry: exactly 1 succeeds (201), others 409
  const concurrentResults = await Promise.all([
    apiRequest("/api/v1/reviews", {
      method: "POST",
      userId: custA,
      body: {
        queueEntryId: completedEntry,
        rating: 5,
        comment: "Fast queue experience",
        tags: ["Fast", "Clean"],
      },
    }),
    apiRequest("/api/v1/reviews", {
      method: "POST",
      userId: custA,
      body: {
        queueEntryId: completedEntry,
        rating: 5,
        comment: "Duplicate concurrent",
      },
    }),
    apiRequest("/api/v1/reviews", {
      method: "POST",
      userId: custA,
      body: {
        queueEntryId: completedEntry,
        rating: 4,
      },
    }),
  ]);
  const createdOnes = concurrentResults.filter((r) => r.status === 201);
  const conflictOnes = concurrentResults.filter((r) => r.status === 409);
  assert.equal(createdOnes.length, 1);
  assert.equal(conflictOnes.length, 2);
  const queueReviewId = createdOnes[0].body.data.id;
  reviewIds.push(queueReviewId);
  assert.equal(createdOnes[0].body.data.branch.id, biz.branchA);
  assert.equal(createdOnes[0].body.data.service.id, biz.svcPrimaryId);
  assert.equal(createdOnes[0].body.data.sourceType, "QUEUE_ENTRY");

  // 3. Eligible completed appointment review + sequential duplicate rejection
  const apptReviewRes = await apiRequest("/api/v1/reviews", {
    method: "POST",
    userId: custA,
    body: {
      appointmentId: completedAppt,
      rating: 3,
      comment: "Right on schedule",
    },
  });
  assert.equal(apptReviewRes.status, 201);
  const apptReviewId = apptReviewRes.body.data.id;
  reviewIds.push(apptReviewId);
  assert.equal(apptReviewRes.body.data.sourceType, "APPOINTMENT");
  assert.equal(apptReviewRes.body.data.branch.id, biz.branchA);

  const dupApptRes = await apiRequest("/api/v1/reviews", {
    method: "POST",
    userId: custA,
    body: { appointmentId: completedAppt, rating: 5 },
  });
  assert.equal(dupApptRes.status, 409);
  assert.equal(dupApptRes.body.status, "REVIEW_ALREADY_EXISTS");

  const auditEvents = await prisma.reviewEvent.findMany({
    where: { reviewId: { in: [queueReviewId, apptReviewId] } },
  });
  assert.equal(auditEvents.length, 2);
});

test("customer review ownership, update, delete, moderation reporting, and Home/Discovery aggregates", async () => {
  const biz = await createBusinessWithBranches("agg");
  const custA = await createUser("agg-cust-a");
  const custB = await createUser("agg-cust-b");

  const q1 = await seedQueueEntry(
    custA,
    biz.branchA,
    biz.laneAId,
    biz.sessionLaneAId,
    biz.bsPrimaryAId,
    QueueEntryStatus.COMPLETED,
  );
  const a1 = await seedAppointment(
    custB,
    biz.branchA,
    biz.bsPrimaryAId,
    "completed",
  );

  const r1 = await apiRequest("/api/v1/reviews", {
    method: "POST",
    userId: custA,
    body: { queueEntryId: q1, rating: 5, comment: "Excellent!" },
  });
  assert.equal(r1.status, 201);
  reviewIds.push(r1.body.data.id);

  const r2 = await apiRequest("/api/v1/reviews", {
    method: "POST",
    userId: custB,
    body: { appointmentId: a1, rating: 3, comment: "Okayish" },
  });
  assert.equal(r2.status, 201);
  reviewIds.push(r2.body.data.id);

  // Ownership checks
  assert.equal(
    (await apiRequest(`/api/v1/reviews/${r1.body.data.id}`, { userId: custB }))
      .status,
    404,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/reviews/${r1.body.data.id}`, {
        method: "PATCH",
        userId: custB,
        body: { rating: 1 },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/reviews/${r1.body.data.id}`, {
        method: "DELETE",
        userId: custB,
      })
    ).status,
    404,
  );

  const meRes = await apiRequest<{ data: { items: Array<{ id: string }> } }>(
    "/api/v1/reviews/me",
    { userId: custA },
  );
  assert.equal(meRes.status, 200);
  assert.deepEqual(
    meRes.body.data.items.map((i) => i.id),
    [r1.body.data.id],
  );

  // Verify initial Discovery + Home aggregates: (5 + 3) / 2 = 4.0
  const pubBefore = await apiRequest(
    `/api/v1/businesses/${biz.businessId}/reviews`,
  );
  assert.equal(pubBefore.status, 200);
  assert.equal(pubBefore.body.data.summary.average, 4);
  assert.equal(pubBefore.body.data.summary.reviewCount, 2);
  assert.deepEqual(pubBefore.body.data.summary.distribution, {
    1: 0,
    2: 0,
    3: 1,
    4: 0,
    5: 1,
  });

  const bizDetailBefore = await apiRequest(
    `/api/v1/businesses/${biz.businessId}`,
  );
  assert.equal(bizDetailBefore.body.data.rating.average, 4);
  assert.equal(bizDetailBefore.body.data.rating.reviewCount, 2);

  const nearbyBefore = await apiRequest(
    `/api/v1/businesses/nearby?latitude=28.6139&longitude=77.2090&radiusKm=2&limit=20`,
    { userId: custA },
  );
  const nearbyItemBefore = nearbyBefore.body.data.items.find(
    (item: any) => item.branch.id === biz.branchA,
  );
  assert.equal(nearbyItemBefore.rating.average, 4);
  assert.equal(nearbyItemBefore.rating.reviewCount, 2);

  // Update r2 from 3 -> 1 => (5 + 1) / 2 = 3.0
  const patchRes = await apiRequest(`/api/v1/reviews/${r2.body.data.id}`, {
    method: "PATCH",
    userId: custB,
    body: { rating: 1, comment: "Updated lower score" },
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.body.data.rating, 1);

  const pubAfterPatch = await apiRequest(
    `/api/v1/businesses/${biz.businessId}/reviews`,
  );
  assert.equal(pubAfterPatch.body.data.summary.average, 3);
  assert.deepEqual(pubAfterPatch.body.data.summary.distribution, {
    1: 1,
    2: 0,
    3: 0,
    4: 0,
    5: 1,
  });

  // Moderation reporting: self-report rejected, customer report flags without hiding, duplicate report rejected
  assert.equal(
    (
      await apiRequest(`/api/v1/reviews/${r2.body.data.id}/report`, {
        method: "POST",
        userId: custB,
        body: { reason: "Self report" },
      })
    ).status,
    409,
  );
  const reportRes = await apiRequest(`/api/v1/reviews/${r2.body.data.id}/report`, {
    method: "POST",
    userId: custA,
    body: { reason: "Inappropriate wording" },
  });
  assert.equal(reportRes.status, 201);
  assert.equal(reportRes.body.data.moderationStatus, "FLAGGED");
  assert.equal(
    (
      await apiRequest(`/api/v1/reviews/${r2.body.data.id}/report`, {
        method: "POST",
        userId: custA,
        body: { reason: "Duplicate report" },
      })
    ).status,
    409,
  );

  // Flagged review still visible publicly until HIDDEN
  const pubWhileFlagged = await apiRequest(
    `/api/v1/businesses/${biz.businessId}/reviews`,
  );
  assert.equal(pubWhileFlagged.body.data.summary.reviewCount, 2);

  // HIDDEN review excluded from public listing & aggregates
  await prisma.review.update({
    where: { id: r2.body.data.id },
    data: { moderationStatus: ReviewModerationStatus.HIDDEN },
  });
  const pubWhileHidden = await apiRequest(
    `/api/v1/businesses/${biz.businessId}/reviews`,
  );
  assert.equal(pubWhileHidden.body.data.summary.average, 5);
  assert.equal(pubWhileHidden.body.data.summary.reviewCount, 1);

  // Restore PUBLISHED then soft-delete r2 -> excluded from public aggregates, Discovery & Home
  await prisma.review.update({
    where: { id: r2.body.data.id },
    data: { moderationStatus: ReviewModerationStatus.PUBLISHED },
  });
  const delRes = await apiRequest(`/api/v1/reviews/${r2.body.data.id}`, {
    method: "DELETE",
    userId: custB,
  });
  assert.equal(delRes.status, 200);
  assert.equal(
    (await apiRequest(`/api/v1/reviews/${r2.body.data.id}`, { userId: custB }))
      .status,
    404,
  );

  const pubAfterDelete = await apiRequest(
    `/api/v1/businesses/${biz.businessId}/reviews`,
  );
  assert.equal(pubAfterDelete.body.data.summary.average, 5);
  assert.equal(pubAfterDelete.body.data.summary.reviewCount, 1);

  const nearbyAfterDelete = await apiRequest(
    `/api/v1/businesses/nearby?latitude=28.6139&longitude=77.2090&radiusKm=2&limit=20`,
    { userId: custA },
  );
  const nearbyItemAfter = nearbyAfterDelete.body.data.items.find(
    (item: any) => item.branch.id === biz.branchA,
  );
  assert.equal(nearbyItemAfter.rating.average, 5);
  assert.equal(nearbyItemAfter.rating.reviewCount, 1);
});

test("business & branch review responses, strict permissions, and cross-tenant isolation", async () => {
  const biz1 = await createBusinessWithBranches("resp-1");
  const biz2 = await createBusinessWithBranches("resp-2");
  const cust = await createUser("resp-cust", "Responder Customer");

  const entryA = await seedQueueEntry(
    cust,
    biz1.branchA,
    biz1.laneAId,
    biz1.sessionLaneAId,
    biz1.bsPrimaryAId,
    QueueEntryStatus.COMPLETED,
  );
  const apptB = await seedAppointment(
    cust,
    biz1.branchB,
    biz1.bsSecondaryBId,
    "completed",
  );

  const revA = await apiRequest("/api/v1/reviews", {
    method: "POST",
    userId: cust,
    body: { queueEntryId: entryA, rating: 4, comment: "Branch A customer review" },
  });
  assert.equal(revA.status, 201);
  reviewIds.push(revA.body.data.id);

  const revB = await apiRequest("/api/v1/reviews", {
    method: "POST",
    userId: cust,
    body: { appointmentId: apptB, rating: 2, comment: "Branch B customer review" },
  });
  assert.equal(revB.status, 201);
  reviewIds.push(revB.body.data.id);

  // Queue operators & service staff WITHOUT explicit MANAGE_REVIEWS override are denied
  for (const deniedUser of [
    biz1.operatorA.userId,
    biz1.serviceStaffA.userId,
    biz2.ownerId,
    cust,
  ]) {
    assert.equal(
      (
        await apiRequest(`/api/v1/staff/branches/${biz1.branchA}/reviews`, {
          userId: deniedUser,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await apiRequest(
          `/api/v1/staff/branches/${biz1.branchA}/reviews/${revA.body.data.id}/response`,
          { method: "POST", userId: deniedUser, body: { text: "Forbidden" } },
        )
      ).status,
      403,
    );
  }

  // Manager of Branch B CANNOT view or respond to Branch A review directly, NOR cross-branch under business endpoint
  assert.equal(
    (
      await apiRequest(`/api/v1/staff/branches/${biz1.branchA}/reviews`, {
        userId: biz1.managerB.userId,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${biz1.branchB}/reviews/${revA.body.data.id}`,
        { userId: biz1.managerB.userId },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/businesses/${biz1.businessId}/reviews/${revA.body.data.id}`,
        { userId: biz1.managerB.userId },
      )
    ).status,
    403,
  );
  const bizListAsMgrB = await apiRequest(
    `/api/v1/staff/businesses/${biz1.businessId}/reviews`,
    { userId: biz1.managerB.userId },
  );
  assert.equal(bizListAsMgrB.status, 200);
  assert.deepEqual(
    bizListAsMgrB.body.data.items.map((i: any) => i.id),
    [revB.body.data.id],
  );

  // Overridden staff with explicit MANAGE_REVIEWS CAN list & add response on Branch A
  const addByOverride = await apiRequest(
    `/api/v1/staff/branches/${biz1.branchA}/reviews/${revA.body.data.id}/response`,
    {
      method: "POST",
      userId: biz1.overriddenStaffA.userId,
      body: { text: "Thank you for visiting Branch A!" },
    },
  );
  assert.equal(addByOverride.status, 201);
  assert.equal(
    addByOverride.body.data.businessResponse.text,
    "Thank you for visiting Branch A!",
  );
  assert.equal(addByOverride.body.data.comment, "Branch A customer review");
  assert.ok(!("phone" in addByOverride.body.data.customer));

  // Duplicate POST fails cleanly (409)
  assert.equal(
    (
      await apiRequest(
        `/api/v1/staff/branches/${biz1.branchA}/reviews/${revA.body.data.id}/response`,
        {
          method: "POST",
          userId: biz1.managerA.userId,
          body: { text: "Second response attempt" },
        },
      )
    ).status,
    409,
  );

  // Business owner can list all business reviews, update response, and see it in public discovery
  const ownerBizList = await apiRequest(
    `/api/v1/staff/businesses/${biz1.businessId}/reviews`,
    { userId: biz1.ownerId },
  );
  assert.equal(ownerBizList.status, 200);
  assert.equal(ownerBizList.body.data.summary.reviewCount, 2);
  assert.equal(ownerBizList.body.data.items.length, 2);

  const patchByOwner = await apiRequest(
    `/api/v1/staff/businesses/${biz1.businessId}/reviews/${revA.body.data.id}/response`,
    {
      method: "PATCH",
      userId: biz1.ownerId,
      body: { text: "Updated reply from business owner." },
    },
  );
  assert.equal(patchByOwner.status, 200);
  assert.equal(
    patchByOwner.body.data.businessResponse.text,
    "Updated reply from business owner.",
  );

  const pubWithResponse = await apiRequest(
    `/api/v1/businesses/${biz1.businessId}/reviews`,
  );
  assert.equal(pubWithResponse.status, 200);
  const pubRevA = pubWithResponse.body.data.items.find(
    (i: any) => i.id === revA.body.data.id,
  );
  assert.equal(pubRevA.businessResponse.text, "Updated reply from business owner.");
  assert.ok(!("respondedByUserId" in pubRevA.businessResponse));

  // Remove response & verify detail audit trail preserves history
  const deleteResp = await apiRequest(
    `/api/v1/staff/branches/${biz1.branchA}/reviews/${revA.body.data.id}/response`,
    { method: "DELETE", userId: biz1.managerA.userId },
  );
  assert.equal(deleteResp.status, 200);
  assert.equal(deleteResp.body.data.businessResponse, null);

  const detailAfterDelete = await apiRequest(
    `/api/v1/staff/branches/${biz1.branchA}/reviews/${revA.body.data.id}`,
    { userId: biz1.managerA.userId },
  );
  assert.equal(detailAfterDelete.status, 200);
  assert.deepEqual(
    detailAfterDelete.body.data.events.map((e: any) => e.action),
    ["CREATED", "RESPONSE_ADDED", "RESPONSE_UPDATED", "RESPONSE_REMOVED"],
  );
});
