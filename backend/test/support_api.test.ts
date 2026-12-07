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
  SupportActorRole,
  SupportTicketStatus,
} from "../generated/prisma/enums.js";
import { prisma } from "../src/lib/prisma.js";
import { notifySupportTicketCreated } from "../src/services/notification_events.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.SUPPORT_TEST_DATABASE_URL ??
  process.env.REVIEWS_TEST_DATABASE_URL ??
  process.env.NOTIFICATIONS_TEST_DATABASE_URL ??
  process.env.ACTIVITY_TEST_DATABASE_URL ??
  process.env.APPOINTMENT_TEST_DATABASE_URL ??
  process.env.QUEUE_LIFECYCLE_TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error(
    "Set SUPPORT_TEST_DATABASE_URL, REVIEWS_TEST_DATABASE_URL, NOTIFICATIONS_TEST_DATABASE_URL, ACTIVITY_TEST_DATABASE_URL, APPOINTMENT_TEST_DATABASE_URL, or QUEUE_LIFECYCLE_TEST_DATABASE_URL to a dedicated test database",
  );
}
if (!testDatabaseUrl.includes("flowguard_test")) {
  throw new Error("Refusing to run support tests outside flowguard_test");
}

process.env.DATABASE_URL = testDatabaseUrl;
process.env.NODE_ENV = "test";

const { app } = await import("../src/app.js");

const prefix = `support-test-${randomUUID()}`;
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

const createUser = async (label: string) => {
  seq += 1;
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix} ${label}`,
      phone: `${prefix}-ph-${seq}-${randomUUID().slice(0, 6)}`,
      email: `${prefix}-${label}-${seq}@example.test`,
      status: "active",
    },
    select: { id: true },
  });
  userIds.push(user.id);
  return user.id;
};

const createInteractionFixture = async (customerId: string) => {
  const business = await prisma.business.create({
    data: { name: `${prefix} Biz ${seq}`, status: "active" },
    select: { id: true },
  });
  businessIds.push(business.id);

  const branch = await prisma.branch.create({
    data: {
      businessId: business.id,
      name: `${prefix} Branch ${seq}`,
      address: "100 Support Way",
      city: "Bengaluru",
      latitude: "12.9716000",
      longitude: "77.5946000",
      isActive: true,
    },
    select: { id: true },
  });
  branchIds.push(branch.id);

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: branch.id,
      operatingModel: "VISIT",
      timezone: "Asia/Kolkata",
      closingTime: new Date("1970-01-01T23:59:00.000Z"),
    },
  });

  const service = await prisma.service.create({
    data: { businessId: business.id, name: `${prefix} Service` },
    select: { id: true },
  });
  serviceIds.push(service.id);

  const branchService = await prisma.branchService.create({
    data: {
      branchId: branch.id,
      serviceId: service.id,
      price: "199.00",
      durationMinutes: 20,
      isActive: true,
      queueEnabled: true,
      appointmentEnabled: true,
    },
    select: { id: true },
  });

  const lane = await prisma.queueLane.create({
    data: {
      branchId: branch.id,
      kind: QueueLaneKind.VISIT,
      branchServiceId: null,
      name: "Visit Lane",
      capacity: 10,
      tokenPrefix: "S",
      isActive: true,
    },
    select: { id: true },
  });
  laneIds.push(lane.id);

  const session = await prisma.queueSession.create({
    data: {
      branchId: branch.id,
      sessionDate: new Date("2026-12-07T00:00:00.000Z"),
      startsAt: new Date("2026-12-07T03:00:00.000Z"),
      endsAt: new Date("2026-12-07T20:00:00.000Z"),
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
      capacity: 10,
      tokenPrefix: "S",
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
      branchId: branch.id,
      customerId,
      queueLaneId: lane.id,
      sessionLaneId: sessionLane.id,
      entryType: QueueEntryType.CUSTOMER_VISIT,
      status: QueueEntryStatus.PENDING_APPROVAL,
    },
    select: { id: true },
  });

  seq += 1;
  const start = new Date(Date.now() + 2 * 3_600_000);
  const end = new Date(start.getTime() + 20 * 60_000);
  const appointment = await prisma.appointment.create({
    data: {
      userId: customerId,
      branchId: branch.id,
      bookingNumber: `${prefix}-apt-${seq}`,
      scheduledStart: start,
      scheduledEnd: end,
      totalPrice: "199.00",
      totalDurationMinutes: 20,
      status: "confirmed",
    },
    select: { id: true },
  });
  appointmentIds.push(appointment.id);

  const review = await prisma.review.create({
    data: {
      userId: customerId,
      branchId: branch.id,
      serviceId: service.id,
      rating: 4,
      comment: "Initial review",
    },
    select: { id: true },
  });
  reviewIds.push(review.id);

  return {
    businessId: business.id,
    branchId: branch.id,
    queueEntryId: queueEntry.id,
    appointmentId: appointment.id,
    reviewId: review.id,
    branchServiceId: branchService.id,
  };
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

  await prisma.notificationOutbox.deleteMany({
    where: { notification: { userId: { in: userIds } } },
  });
  await prisma.notification.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.supportTicketEvent.deleteMany({
    where: { ticket: { userId: { in: userIds } } },
  });
  await prisma.supportMessage.deleteMany({
    where: { ticket: { userId: { in: userIds } } },
  });
  await prisma.supportTicket.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.review.deleteMany({
    where: { id: { in: reviewIds } },
  });
  await prisma.queueEntry.deleteMany({
    where: { branchId: { in: branchIds } },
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
  await prisma.branchService.deleteMany({
    where: { branchId: { in: branchIds } },
  });
  await prisma.service.deleteMany({
    where: { id: { in: serviceIds } },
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

test("ticket creation, related entity ownership, server-side priority, idempotency, pagination & privacy", async () => {
  const custA = await createUser("cust-a");
  const custB = await createUser("cust-b");
  const fixture = await createInteractionFixture(custA);

  // Unauthenticated rejected
  assert.equal((await apiRequest("/api/v1/support/tickets")).status, 401);

  // Client-supplied priority, status, attachmentUrl, userId, or multiple entities rejected 400
  for (const invalidBody of [
    {
      subject: "Bad payload",
      description: "Client trying to forge priority",
      category: "GENERAL_INQUIRY",
      priority: "URGENT",
    },
    {
      subject: "Bad payload",
      description: "Client trying to attach untrusted URL",
      category: "GENERAL_INQUIRY",
      attachmentUrl: "https://evil.example/a.png",
    },
    {
      subject: "Bad payload",
      description: "Multiple related entities",
      category: "QUEUE_ISSUE",
      queueEntryId: fixture.queueEntryId,
      appointmentId: fixture.appointmentId,
    },
  ]) {
    assert.equal(
      (
        await apiRequest("/api/v1/support/tickets", {
          method: "POST",
          userId: custA,
          body: invalidBody,
        })
      ).status,
      400,
    );
  }

  // Foreign entity ownership rejected (404) without creating ticket or notification
  for (const foreignBody of [
    {
      subject: "Foreign queue",
      description: "CustB claiming CustA queue entry",
      category: "QUEUE_ISSUE",
      queueEntryId: fixture.queueEntryId,
    },
    {
      subject: "Foreign appt",
      description: "CustB claiming CustA appointment",
      category: "APPOINTMENT_ISSUE",
      appointmentId: fixture.appointmentId,
    },
    {
      subject: "Foreign review",
      description: "CustB claiming CustA review",
      category: "REVIEW_DISPUTE",
      reviewId: fixture.reviewId,
    },
  ]) {
    const foreignRes = await apiRequest("/api/v1/support/tickets", {
      method: "POST",
      userId: custB,
      body: foreignBody,
    });
    assert.equal(foreignRes.status, 404);
  }
  assert.equal(
    await prisma.notification.count({ where: { userId: custB } }),
    0,
  );

  // Create ticket linked to active queue entry -> HIGH priority + derived business/branch + idempotent replay
  const idemKey = `${prefix}-t1-idem`;
  const t1Res = await apiRequest("/api/v1/support/tickets", {
    method: "POST",
    userId: custA,
    body: {
      subject: "Token stuck in waiting",
      description: "Waiting for queue token movement for 25 minutes.",
      category: "QUEUE_ISSUE",
      queueEntryId: fixture.queueEntryId,
      idempotencyKey: idemKey,
    },
  });
  assert.equal(t1Res.status, 201);
  assert.equal(t1Res.body.data.priority, "HIGH");
  assert.equal(t1Res.body.data.status, "OPEN");
  assert.equal(t1Res.body.data.business.id, fixture.businessId);
  assert.equal(t1Res.body.data.branch.id, fixture.branchId);
  assert.equal(t1Res.body.data.relatedEntity.type, "QUEUE_ENTRY");
  assert.equal(t1Res.body.data.messages.length, 1);

  const t1Replay = await apiRequest("/api/v1/support/tickets", {
    method: "POST",
    userId: custA,
    body: {
      subject: "Token stuck in waiting",
      description: "Waiting for queue token movement for 25 minutes.",
      category: "QUEUE_ISSUE",
      queueEntryId: fixture.queueEntryId,
      idempotencyKey: idemKey,
    },
  });
  assert.equal(t1Replay.status, 200);
  assert.equal(t1Replay.body.data.id, t1Res.body.data.id);

  // Reusing same idempotencyKey with different payload -> 409
  assert.equal(
    (
      await apiRequest("/api/v1/support/tickets", {
        method: "POST",
        userId: custA,
        body: {
          subject: "Different subject",
          description: "Waiting for queue token movement for 25 minutes.",
          category: "QUEUE_ISSUE",
          idempotencyKey: idemKey,
        },
      })
    ).status,
    409,
  );

  // Second ticket for appointment (HIGH) and third general inquiry (LOW)
  const t2Res = await apiRequest("/api/v1/support/tickets", {
    method: "POST",
    userId: custA,
    body: {
      subject: "Appointment timing question",
      description: "Need clarification on check-in window for my booking.",
      category: "APPOINTMENT_ISSUE",
      appointmentId: fixture.appointmentId,
    },
  });
  assert.equal(t2Res.status, 201);
  assert.equal(t2Res.body.data.priority, "HIGH");
  assert.equal(t2Res.body.data.relatedEntity.type, "APPOINTMENT");

  const t3Res = await apiRequest("/api/v1/support/tickets", {
    method: "POST",
    userId: custA,
    body: {
      subject: "General app feedback",
      description: "How do I filter branches by shortest queue wait time?",
      category: "GENERAL_INQUIRY",
      reviewId: fixture.reviewId,
    },
  });
  assert.equal(t3Res.status, 201);
  assert.equal(t3Res.body.data.priority, "LOW");
  assert.equal(t3Res.body.data.relatedEntity.type, "REVIEW");

  // List tickets with pagination, ordering (most recent lastMessageAt first), and filter
  const page1 = await apiRequest("/api/v1/support/tickets?page=1&limit=2", {
    userId: custA,
  });
  assert.equal(page1.status, 200);
  assert.equal(page1.body.data.items.length, 2);
  assert.equal(page1.body.data.items[0].id, t3Res.body.data.id);
  assert.equal(page1.body.data.items[1].id, t2Res.body.data.id);
  assert.equal(page1.body.data.pagination.total, 3);
  assert.equal(page1.body.data.pagination.hasNext, true);

  const queueFiltered = await apiRequest(
    "/api/v1/support/tickets?category=QUEUE_ISSUE",
    { userId: custA },
  );
  assert.equal(queueFiltered.body.data.items.length, 1);
  assert.equal(queueFiltered.body.data.items[0].id, t1Res.body.data.id);

  // CustB sees zero tickets
  const custBList = await apiRequest("/api/v1/support/tickets", {
    userId: custB,
  });
  assert.equal(custBList.body.data.items.length, 0);

  // Only 3 SUPPORT_TICKET_CREATED notifications (replay did not duplicate!)
  const notifs = await prisma.notification.findMany({
    where: { userId: custA, eventType: "SUPPORT_TICKET_CREATED" },
  });
  assert.equal(notifs.length, 3);
});

test("ticket lifecycle transitions, messages, internal note isolation, reopen window, concurrency & rollback", async () => {
  const custA = await createUser("life-a");
  const custB = await createUser("life-b");

  const created = await apiRequest("/api/v1/support/tickets", {
    method: "POST",
    userId: custA,
    body: {
      subject: "Billing receipt missing",
      description: "Did not receive invoice summary for yesterday visit.",
      category: "PAYMENT_OR_BILLING",
    },
  });
  assert.equal(created.status, 201);
  const ticketId = created.body.data.id;
  assert.equal(created.body.data.priority, "MEDIUM");

  // Cross-customer access blocked on detail, message, close, reopen
  assert.equal(
    (await apiRequest(`/api/v1/support/tickets/${ticketId}`, { userId: custB }))
      .status,
    404,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/support/tickets/${ticketId}/messages`, {
        method: "POST",
        userId: custB,
        body: { message: "Hijack message" },
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/support/tickets/${ticketId}/close`, {
        method: "POST",
        userId: custB,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await apiRequest(`/api/v1/support/tickets/${ticketId}/reopen`, {
        method: "POST",
        userId: custB,
      })
    ).status,
    404,
  );

  // Add an internal staff note & transition ticket to WAITING_FOR_CUSTOMER in DB
  await prisma.supportMessage.create({
    data: {
      ticketId,
      senderRole: SupportActorRole.SUPPORT_STAFF,
      isInternalNote: true,
      message: "INTERNAL_ESCALATION_NOTE_SECRET",
    },
  });
  await prisma.supportMessage.create({
    data: {
      ticketId,
      senderRole: SupportActorRole.SUPPORT_STAFF,
      isInternalNote: false,
      message: "Could you share your receipt timestamp?",
    },
  });
  await prisma.supportTicket.update({
    where: { id: ticketId },
    data: { status: SupportTicketStatus.WAITING_FOR_CUSTOMER },
  });

  // Verify internal note is hidden from customer detail!
  const detailWaiting = await apiRequest(`/api/v1/support/tickets/${ticketId}`, {
    userId: custA,
  });
  assert.equal(detailWaiting.status, 200);
  assert.equal(detailWaiting.body.data.messages.length, 2);
  assert.ok(!JSON.stringify(detailWaiting.body).includes("INTERNAL_ESCALATION_NOTE_SECRET"));

  // Customer reply transitions WAITING_FOR_CUSTOMER -> IN_PROGRESS, emits status notification, respects idempotencyKey
  const msgKey = `${prefix}-msg-1`;
  const reply1 = await apiRequest(`/api/v1/support/tickets/${ticketId}/messages`, {
    method: "POST",
    userId: custA,
    body: { message: "Visit was at 14:30 IST.", idempotencyKey: msgKey },
  });
  assert.equal(reply1.status, 201);
  assert.equal(reply1.body.data.ticketStatus, "IN_PROGRESS");

  const replyReplay = await apiRequest(
    `/api/v1/support/tickets/${ticketId}/messages`,
    {
      method: "POST",
      userId: custA,
      body: { message: "Visit was at 14:30 IST.", idempotencyKey: msgKey },
    },
  );
  assert.equal(replyReplay.status, 200);
  assert.equal(replyReplay.body.data.message.id, reply1.body.data.message.id);

  // Cannot reopen while IN_PROGRESS
  const badReopen = await apiRequest(`/api/v1/support/tickets/${ticketId}/reopen`, {
    method: "POST",
    userId: custA,
  });
  assert.equal(badReopen.status, 409);
  assert.equal(badReopen.body.status, "INVALID_TICKET_STATUS_TRANSITION");

  // Concurrent close requests: exactly 1 succeeds (200), concurrent other fails (409), only 1 CLOSED notification
  const [c1, c2] = await Promise.all([
    apiRequest(`/api/v1/support/tickets/${ticketId}/close`, {
      method: "POST",
      userId: custA,
      body: { reason: "Issue resolved" },
    }),
    apiRequest(`/api/v1/support/tickets/${ticketId}/close`, {
      method: "POST",
      userId: custA,
      body: { reason: "Issue resolved duplicate" },
    }),
  ]);
  const closeOk = [c1, c2].filter((r) => r.status === 200);
  const closeConflict = [c1, c2].filter((r) => r.status === 409);
  assert.equal(closeOk.length, 1);
  assert.equal(closeConflict.length, 1);

  // Message rejected while CLOSED
  const msgClosed = await apiRequest(
    `/api/v1/support/tickets/${ticketId}/messages`,
    {
      method: "POST",
      userId: custA,
      body: { message: "Trying to message closed ticket" },
    },
  );
  assert.equal(msgClosed.status, 409);
  assert.equal(msgClosed.body.status, "TICKET_NOT_OPEN_FOR_MESSAGES");

  // Reopen within configured 7-day window succeeds -> OPEN
  const reopenOk = await apiRequest(`/api/v1/support/tickets/${ticketId}/reopen`, {
    method: "POST",
    userId: custA,
    body: { reason: "Need follow up" },
  });
  assert.equal(reopenOk.status, 200);
  assert.equal(reopenOk.body.data.status, "OPEN");

  // Close and backdate closedAt past 7-day window -> REOPEN_WINDOW_EXPIRED (409)
  const closeAgain = await apiRequest(`/api/v1/support/tickets/${ticketId}/close`, {
    method: "POST",
    userId: custA,
  });
  assert.equal(closeAgain.status, 200);
  await prisma.supportTicket.update({
    where: { id: ticketId },
    data: { closedAt: new Date(Date.now() - 8 * 86_400_000) },
  });
  const expiredReopen = await apiRequest(
    `/api/v1/support/tickets/${ticketId}/reopen`,
    { method: "POST", userId: custA },
  );
  assert.equal(expiredReopen.status, 409);
  assert.equal(expiredReopen.body.status, "REOPEN_WINDOW_EXPIRED");

  // Verify audit trail and notification generation (no duplicates on failed close/reopen)
  const finalDetail = await apiRequest(`/api/v1/support/tickets/${ticketId}`, {
    userId: custA,
  });
  assert.deepEqual(
    finalDetail.body.data.events.map((e: any) => e.action),
    ["CREATED", "MESSAGE_ADDED", "STATUS_CHANGED", "CLOSED", "REOPENED", "CLOSED"],
  );
  const custNotifs = await prisma.notification.findMany({
    where: { userId: custA },
    orderBy: [{ createdAt: "asc" }],
  });
  assert.deepEqual(
    custNotifs.map((n) => n.eventType),
    [
      "SUPPORT_TICKET_CREATED",
      "SUPPORT_TICKET_UPDATED",
      "SUPPORT_TICKET_CLOSED",
      "SUPPORT_TICKET_REOPENED",
      "SUPPORT_TICKET_CLOSED",
    ],
  );

  // Verify rollback atomicity drops ticket, events, and notification together
  const rolledTicketId = randomUUID();
  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await tx.supportTicket.create({
        data: {
          id: rolledTicketId,
          userId: custA,
          ticketNumber: `${prefix}-ROLLED`,
          subject: "Rolled back ticket",
          description: "Should never persist",
          category: "GENERAL_INQUIRY",
        },
      });
      await notifySupportTicketCreated(tx, {
        userId: custA,
        ticketId: rolledTicketId,
        ticketNumber: `${prefix}-ROLLED`,
        subject: "Rolled back ticket",
      });
      throw new Error("Force rollback");
    }),
  );
  assert.equal(
    await prisma.supportTicket.count({ where: { id: rolledTicketId } }),
    0,
  );
  assert.equal(
    await prisma.notification.count({ where: { referenceId: rolledTicketId } }),
    0,
  );
});
