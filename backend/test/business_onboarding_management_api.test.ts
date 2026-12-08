import "dotenv/config";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  BusinessVerificationStatus,
  QueueEntryAction,
  QueueEntryStatus,
  QueueEntryType,
  QueueAuditActorType,
  QueueLaneKind,
  QueueOperatingModel,
  QueuePermission,
  QueueSessionStatus,
  QueueStaffRole,
  StaffInvitationStatus,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const resolveTestDatabaseUrl = (): string => {
  const explicit =
    process.env.BUSINESS_MANAGEMENT_TEST_DATABASE_URL ??
    process.env.QUEUE_STAFF_TEST_DATABASE_URL;
  if (explicit) return explicit;
  const fallback = new URL(process.env.DATABASE_URL ?? "");
  fallback.pathname = "/flowguard_test";
  return fallback.toString();
};

const testDatabaseUrl = resolveTestDatabaseUrl();
const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "Business management tests must run against a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

const prefix = `biz-mgmt-${randomUUID().slice(0, 8)}`;
const createdUserIds: string[] = [];
const createdBusinessIds: string[] = [];
const createdCategoryIds: string[] = [];
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const uniquePhone = (seedNum: number): string => {
  const num = String(810000000 + seedNum + Math.floor(Math.random() * 900000))
    .slice(0, 9)
    .padStart(9, "0");
  return `9${num}`;
};

const createUser = async (
  label: string,
  phoneOverride?: string,
): Promise<{ id: string; phone: string; token: string }> => {
  const phone = phoneOverride ?? uniquePhone(createdUserIds.length * 17 + 1);
  const user = await prisma.user.create({
    data: {
      fullName: `${prefix}-${label}`,
      phone,
      status: "active",
    },
    select: { id: true, phone: true },
  });
  createdUserIds.push(user.id);
  const token = await generateAccessToken(user.id);
  return { id: user.id, phone: user.phone, token };
};

const api = async (
  method: string,
  path: string,
  token?: string,
  body?: unknown,
) => {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return { status: response.status, body: json };
};

let categoryA: { id: string; name: string };
let categoryB: { id: string; name: string };

before(async () => {
  server = app.listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  const [catA, catB] = await Promise.all([
    prisma.category.create({
      data: { name: `${prefix}-Clinics`, icon: "local_hospital" },
      select: { id: true, name: true },
    }),
    prisma.category.create({
      data: { name: `${prefix}-Salons`, icon: "content_cut" },
      select: { id: true, name: true },
    }),
  ]);
  categoryA = catA;
  categoryB = catB;
  createdCategoryIds.push(catA.id, catB.id);
});

after(async () => {
  if (createdBusinessIds.length > 0) {
    // Remove restrictive queue_entry_events first if any test created staff audit rows.
    await prisma.queueEntryEvent.deleteMany({
      where: {
        queueEntry: { branch: { businessId: { in: createdBusinessIds } } },
      },
    });
    await prisma.queueEntry.deleteMany({
      where: { branch: { businessId: { in: createdBusinessIds } } },
    });
    await prisma.appointment.deleteMany({
      where: { branch: { businessId: { in: createdBusinessIds } } },
    });
    await prisma.business.deleteMany({
      where: { id: { in: createdBusinessIds } },
    });
  }
  if (createdUserIds.length > 0) {
    await prisma.user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
  }
  if (createdCategoryIds.length > 0) {
    await prisma.category.deleteMany({
      where: { id: { in: createdCategoryIds } },
    });
  }
  if (server) {
    await new Promise<void>((resolve, reject) =>
      server!.close((err) => (err ? reject(err) : resolve())),
    );
  }
  await prisma.$disconnect();
});

test("Business ownership: registration, idempotency, duplicate guard, IDOR & protected fields", async () => {
  const owner = await createUser("owner-1");
  const outsider = await createUser("outsider-1");

  // 1. Unauthenticated access rejected
  const unauth = await api("GET", "/api/v1/business/businesses");
  assert.equal(unauth.status, 401);

  // 2. Reject protected fields on registration (.strict())
  const protectedReg = await api(
    "POST",
    "/api/v1/business/businesses",
    owner.token,
    {
      name: `${prefix} ProtectedBiz`,
      verificationStatus: "APPROVED",
    },
  );
  assert.equal(protectedReg.status, 400);
  assert.equal(protectedReg.body.status, "VALIDATION_ERROR");

  // 3. Valid registration -> 201, DRAFT & inactive
  const idemKey = `reg-${randomUUID()}`;
  const created = await api("POST", "/api/v1/business/businesses", owner.token, {
    name: `${prefix} Primary Clinic`,
    description: "Trusted local healthcare",
    categoryIds: [categoryA.id],
    idempotencyKey: idemKey,
  });
  assert.equal(created.status, 201);
  const biz = created.body.data as Record<string, unknown>;
  const bizId = biz.id as string;
  createdBusinessIds.push(bizId);

  assert.equal(biz.verificationStatus, BusinessVerificationStatus.DRAFT);
  assert.equal(biz.operationalStatus, "inactive");
  assert.equal(biz.isVerified, false);
  assert.equal(biz.isPubliclyDiscoverable, false);

  // 4. Idempotent replay -> 200 same ID
  const replay = await api("POST", "/api/v1/business/businesses", owner.token, {
    name: `${prefix} Primary Clinic`,
    description: "Trusted local healthcare",
    categoryIds: [categoryA.id],
    idempotencyKey: idemKey,
  });
  assert.equal(replay.status, 200);
  assert.equal((replay.body.data as Record<string, unknown>).id, bizId);

  // 5. Idempotency key conflict with different payload -> 409
  const conflict = await api(
    "POST",
    "/api/v1/business/businesses",
    owner.token,
    {
      name: `${prefix} Different Clinic`,
      idempotencyKey: idemKey,
    },
  );
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.status, "IDEMPOTENCY_KEY_CONFLICT");

  // 6. Duplicate normalized name without key -> 409 DUPLICATE_BUSINESS_NAME
  const dupName = await api("POST", "/api/v1/business/businesses", owner.token, {
    name: `  ${prefix.toUpperCase()}   primary clinic  `,
  });
  assert.equal(dupName.status, 409);
  assert.equal(dupName.body.status, "DUPLICATE_BUSINESS_NAME");

  // 7. Owner can register multiple distinct businesses
  const secondBiz = await api(
    "POST",
    "/api/v1/business/businesses",
    owner.token,
    {
      name: `${prefix} Second Salon`,
      categoryIds: [categoryB.id],
    },
  );
  assert.equal(secondBiz.status, 201);
  createdBusinessIds.push((secondBiz.body.data as Record<string, unknown>).id as string);

  const listRes = await api("GET", "/api/v1/business/businesses", owner.token);
  assert.equal(listRes.status, 200);
  assert.equal(
    ((listRes.body.data as { items: unknown[] }).items).length,
    2,
  );

  // 8. Outsider cannot view, update profile, or update categories
  const outsiderGet = await api(
    "GET",
    `/api/v1/business/businesses/${bizId}`,
    outsider.token,
  );
  assert.equal(outsiderGet.status, 403);
  assert.equal(outsiderGet.body.status, "BUSINESS_OWNERSHIP_REQUIRED");

  const outsiderList = await api(
    "GET",
    "/api/v1/business/businesses",
    outsider.token,
  );
  assert.equal(outsiderList.status, 200);
  assert.equal(
    ((outsiderList.body.data as { items: unknown[] }).items).length,
    0,
  );

  // 9. Owner cannot mutate protected ownership/status fields via PATCH
  const badPatch = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizId}`,
    owner.token,
    { name: `${prefix} Updated`, status: "active" },
  );
  assert.equal(badPatch.status, 400);

  // 10. Valid profile + category update preserves DRAFT verification
  const patchRes = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizId}`,
    owner.token,
    { description: "Updated care clinic" },
  );
  assert.equal(patchRes.status, 200);
  assert.equal(
    (patchRes.body.data as Record<string, unknown>).verificationStatus,
    BusinessVerificationStatus.DRAFT,
  );

  const catRes = await api(
    "PUT",
    `/api/v1/business/businesses/${bizId}/categories`,
    owner.token,
    { categoryIds: [categoryA.id, categoryB.id] },
  );
  assert.equal(catRes.status, 200);
  assert.equal(
    ((catRes.body.data as { categories: unknown[] }).categories).length,
    2,
  );
});

test("Branches: creation, config preservation on edit, cross-business IDOR, and active-work deactivation guard", async () => {
  const owner = await createUser("branch-owner");
  const otherOwner = await createUser("branch-other-owner");
  const manager = await createUser("branch-manager");

  const regA = await api("POST", "/api/v1/business/businesses", owner.token, {
    name: `${prefix} BranchBiz A`,
  });
  const bizAId = (regA.body.data as { id: string }).id;
  createdBusinessIds.push(bizAId);

  const regB = await api(
    "POST",
    "/api/v1/business/businesses",
    otherOwner.token,
    { name: `${prefix} BranchBiz B` },
  );
  const bizBId = (regB.body.data as { id: string }).id;
  createdBusinessIds.push(bizBId);

  // Create Branch 1 & Branch 2 under A, Branch B under B
  const brA1Res = await api(
    "POST",
    `/api/v1/business/businesses/${bizAId}/branches`,
    owner.token,
    {
      name: "Main Clinic",
      address: "100 MG Road",
      city: "Dehradun",
      latitude: 30.3165,
      longitude: 78.0322,
      phone: "+91 98111 22233",
    },
  );
  assert.equal(brA1Res.status, 201);
  const brA1Id = (brA1Res.body.data as { id: string }).id;

  const brA2Res = await api(
    "POST",
    `/api/v1/business/businesses/${bizAId}/branches`,
    owner.token,
    {
      name: "South Wing",
      address: "200 Rajpur Road",
      latitude: 30.35,
      longitude: 78.08,
    },
  );
  assert.equal(brA2Res.status, 201);
  const brA2Id = (brA2Res.body.data as { id: string }).id;

  const brBRes = await api(
    "POST",
    `/api/v1/business/businesses/${bizBId}/branches`,
    otherOwner.token,
    {
      name: "Other Branch",
      address: "50 Mall Rd",
      latitude: 28.61,
      longitude: 77.2,
    },
  );
  const brBId = (brBRes.body.data as { id: string }).id;

  // Seed queue & appointment configs on Branch A1 to ensure branch PATCH never overwrites them
  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: brA1Id,
      operatingModel: QueueOperatingModel.VISIT,
      timezone: "America/New_York",
      closingTime: new Date("1970-01-01T19:30:00.000Z"),
      appointmentEarlyCheckInMinutes: 15,
      appointmentLateGraceMinutes: 10,
    },
  });
  await prisma.branchAppointmentConfiguration.create({
    data: {
      branchId: brA1Id,
      acceptsAppointments: true,
      slotIntervalMinutes: 20,
      timezone: "America/New_York",
    },
  });

  const patchBranch = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizAId}/branches/${brA1Id}`,
    owner.token,
    { name: "Main Clinic Updated", city: "Mussoorie Road" },
  );
  assert.equal(patchBranch.status, 200);
  const updatedBranch = patchBranch.body.data as {
    name: string;
    queueConfiguration: { timezone: string; operatingModel: string };
    appointmentConfiguration: { timezone: string; acceptsAppointments: boolean };
  };
  assert.equal(updatedBranch.name, "Main Clinic Updated");
  assert.equal(updatedBranch.queueConfiguration.timezone, "America/New_York");
  assert.equal(
    updatedBranch.appointmentConfiguration.acceptsAppointments,
    true,
  );
  assert.equal(
    updatedBranch.appointmentConfiguration.timezone,
    "America/New_York",
  );

  // Cross-business branch ID guess rejected
  const crossGet = await api(
    "GET",
    `/api/v1/business/businesses/${bizAId}/branches/${brBId}`,
    owner.token,
  );
  assert.equal(crossGet.status, 404);

  const otherBizGet = await api(
    "GET",
    `/api/v1/business/businesses/${bizBId}/branches/${brBId}`,
    owner.token,
  );
  assert.equal(otherBizGet.status, 403);

  // Add BRANCH_MANAGER on brA1 only -> can view brA1, blocked from brA2 & creating branches
  const addMgr = await api(
    "POST",
    `/api/v1/business/businesses/${bizAId}/branches/${brA1Id}/staff`,
    owner.token,
    {
      userId: manager.id,
      businessRole: "manager",
      roles: [QueueStaffRole.BRANCH_MANAGER],
    },
  );
  assert.equal(addMgr.status, 201);

  const mgrList = await api(
    "GET",
    `/api/v1/business/businesses/${bizAId}/branches`,
    manager.token,
  );
  assert.equal(mgrList.status, 200);
  const mgrBranches = (mgrList.body.data as { items: Array<{ id: string }> })
    .items;
  assert.equal(mgrBranches.length, 1);
  assert.equal(mgrBranches[0].id, brA1Id);

  const mgrOnA2 = await api(
    "GET",
    `/api/v1/business/businesses/${bizAId}/branches/${brA2Id}`,
    manager.token,
  );
  assert.equal(mgrOnA2.status, 403);

  const mgrCreate = await api(
    "POST",
    `/api/v1/business/businesses/${bizAId}/branches`,
    manager.token,
    {
      name: "Unauthorized Branch",
      address: "1 Road",
      latitude: 30,
      longitude: 78,
    },
  );
  assert.equal(mgrCreate.status, 403);

  // Deactivate branch blocked if future confirmed appointment exists
  const customer = await createUser("branch-cust");
  await prisma.appointment.create({
    data: {
      userId: customer.id,
      branchId: brA1Id,
      bookingNumber: `${prefix}-APT-1`,
      scheduledStart: new Date(Date.now() + 3_600_000),
      scheduledEnd: new Date(Date.now() + 5_400_000),
      status: "confirmed",
    },
  });

  const blockDeactivate = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizAId}/branches/${brA1Id}/status`,
    owner.token,
    { isActive: false, reason: "Holiday" },
  );
  assert.equal(blockDeactivate.status, 409);
  assert.equal(blockDeactivate.body.status, "BRANCH_HAS_ACTIVE_APPOINTMENTS");

  // Deactivate/reactivate brA2 with zero active work succeeds
  const deactivateA2 = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizAId}/branches/${brA2Id}/status`,
    owner.token,
    { isActive: false },
  );
  assert.equal(deactivateA2.status, 200);
  assert.equal((deactivateA2.body.data as { isActive: boolean }).isActive, false);

  const reactivateA2 = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizAId}/branches/${brA2Id}/status`,
    owner.token,
    { isActive: true },
  );
  assert.equal(reactivateA2.status, 200);
  assert.equal((reactivateA2.body.data as { isActive: boolean }).isActive, true);
});

test("Services: canonical vs branchService IDs, cross-business guard, snapshot immutability, & active-work restrictions", async () => {
  const owner = await createUser("svc-owner");
  const otherOwner = await createUser("svc-other-owner");
  const customer = await createUser("svc-cust");

  const bizA = await api("POST", "/api/v1/business/businesses", owner.token, {
    name: `${prefix} SvcBiz A`,
  });
  const bizAId = (bizA.body.data as { id: string }).id;
  createdBusinessIds.push(bizAId);

  const bizB = await api(
    "POST",
    "/api/v1/business/businesses",
    otherOwner.token,
    { name: `${prefix} SvcBiz B` },
  );
  const bizBId = (bizB.body.data as { id: string }).id;
  createdBusinessIds.push(bizBId);

  const brARes = await api(
    "POST",
    `/api/v1/business/businesses/${bizAId}/branches`,
    owner.token,
    {
      name: "Service Branch A",
      address: "10 Road",
      latitude: 29.9,
      longitude: 77.5,
    },
  );
  const brAId = (brARes.body.data as { id: string }).id;

  const svcARes = await api(
    "POST",
    `/api/v1/business/businesses/${bizAId}/services`,
    owner.token,
    { name: "Dental Scaling", description: "Deep cleaning" },
  );
  assert.equal(svcARes.status, 201);
  const svcAId = (svcARes.body.data as { serviceId: string }).serviceId;

  const svcBRes = await api(
    "POST",
    `/api/v1/business/businesses/${bizBId}/services`,
    otherOwner.token,
    { name: "Other Biz Service" },
  );
  const svcBId = (svcBRes.body.data as { serviceId: string }).serviceId;

  // Cross-business assignment rejected
  const crossAssign = await api(
    "POST",
    `/api/v1/business/businesses/${bizAId}/branches/${brAId}/services`,
    owner.token,
    { serviceId: svcBId, price: 250, durationMinutes: 20 },
  );
  assert.equal(crossAssign.status, 404);
  assert.equal(crossAssign.body.status, "SERVICE_NOT_FOUND");

  // Assign svcA to brA
  const assignRes = await api(
    "POST",
    `/api/v1/business/businesses/${bizAId}/branches/${brAId}/services`,
    owner.token,
    {
      serviceId: svcAId,
      price: 500,
      durationMinutes: 30,
      queueEnabled: true,
      appointmentEnabled: true,
    },
  );
  assert.equal(assignRes.status, 201);
  const bsData = assignRes.body.data as {
    branchServiceId: string;
    serviceId: string;
  };
  const bsId = bsData.branchServiceId;
  assert.notEqual(bsId, svcAId);
  assert.equal(bsData.serviceId, svcAId);

  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: brAId,
      operatingModel: QueueOperatingModel.TASK,
      timezone: "Asia/Kolkata",
      closingTime: new Date("1970-01-01T18:00:00.000Z"),
    },
  });
  // Create historical/completed queue entry & future confirmed appointment snapshots
  const lane = await prisma.queueLane.create({
    data: {
      branchId: brAId,
      kind: QueueLaneKind.TASK,
      branchServiceId: bsId,
      name: "Dental Lane",
      capacity: 10,
      tokenPrefix: "D",
      isActive: true,
    },
    select: { id: true },
  });
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const { queueSession, sessionLane } = await prisma.$transaction(async (tx) => {
    const qs = await tx.queueSession.create({
      data: {
        branchId: brAId,
        branchServiceId: bsId,
        sessionDate,
        startsAt: new Date(now.getTime() - 3_600_000),
        endsAt: new Date(now.getTime() + 3_600_000),
        status: QueueSessionStatus.open,
        openedAt: now,
      },
      select: { id: true },
    });
    const sl = await tx.queueSessionLane.create({
      data: {
        sessionId: qs.id,
        laneId: lane.id,
        branchId: brAId,
        capacity: 10,
        tokenPrefix: "D",
      },
      select: { id: true },
    });
    return { queueSession: qs, sessionLane: sl };
  });

  const histEntry = await prisma.queueEntry.create({
    data: {
      branchId: brAId,
      queueLaneId: lane.id,
      sessionLaneId: sessionLane.id,
      customerId: customer.id,
      entryType: QueueEntryType.CUSTOMER_TASK,
      status: QueueEntryStatus.COMPLETED,
      completedAt: now,
      services: {
        create: {
          branchServiceId: bsId,
          serviceNameSnapshot: "Dental Scaling",
          servicePriceSnapshot: "500.00",
          durationMinutesSnapshot: 30,
          serviceOrder: 1,
        },
      },
    },
    select: { id: true },
  });

  const futureAppt = await prisma.appointment.create({
    data: {
      userId: customer.id,
      branchId: brAId,
      bookingNumber: `${prefix}-SVC-APT`,
      scheduledStart: new Date(now.getTime() + 7_200_000),
      scheduledEnd: new Date(now.getTime() + 9_000_000),
      totalPrice: "500.00",
      totalDurationMinutes: 30,
      status: "confirmed",
      appointmentServices: {
        create: {
          branchServiceId: bsId,
          serviceNameSnapshot: "Dental Scaling",
          price: "500.00",
          durationMinutes: 30,
          serviceOrder: 1,
          scheduledStart: new Date(now.getTime() + 7_200_000),
          scheduledEnd: new Date(now.getTime() + 9_000_000),
        },
      },
    },
    select: { id: true },
  });

  // Update canonical service name & branch-service price/duration -> snapshots must stay untouched
  const renameSvc = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizAId}/services/${svcAId}`,
    owner.token,
    { name: "Advanced Dental Scaling" },
  );
  assert.equal(renameSvc.status, 200);

  const repriceBs = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizAId}/branches/${brAId}/services/${bsId}`,
    owner.token,
    { price: 850, durationMinutes: 45 },
  );
  assert.equal(repriceBs.status, 200);

  const queueSnapshot = await prisma.queueEntryService.findFirstOrThrow({
    where: { queueEntryId: histEntry.id },
  });
  assert.equal(queueSnapshot.serviceNameSnapshot, "Dental Scaling");
  assert.equal(queueSnapshot.servicePriceSnapshot.toNumber(), 500);
  assert.equal(queueSnapshot.durationMinutesSnapshot, 30);

  const apptSnapshot = await prisma.appointmentService.findFirstOrThrow({
    where: { appointmentId: futureAppt.id },
  });
  assert.equal(apptSnapshot.serviceNameSnapshot, "Dental Scaling");
  assert.equal(apptSnapshot.price.toNumber(), 500);
  assert.equal(apptSnapshot.durationMinutes, 30);

  // Disabling queue while TASK session open -> blocked; disabling appointment while future confirmed appt -> blocked
  const disableQueue = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizAId}/branches/${brAId}/services/${bsId}`,
    owner.token,
    { queueEnabled: false },
  );
  assert.equal(disableQueue.status, 409);
  assert.equal(disableQueue.body.status, "SERVICE_HAS_ACTIVE_QUEUE_SESSION");

  const disableAppt = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizAId}/branches/${brAId}/services/${bsId}`,
    owner.token,
    { appointmentEnabled: false },
  );
  assert.equal(disableAppt.status, 409);
  assert.equal(disableAppt.body.status, "SERVICE_HAS_FUTURE_APPOINTMENTS");
});

test("Staff memberships & invitations: RBAC guards, MANAGE_CAPACITY block, audit history removal, single-use expiry", async () => {
  const owner = await createUser("staff-owner");
  const manager = await createUser("staff-mgr");
  const opUser = await createUser("staff-op");
  const invitee = await createUser("staff-invitee");
  const wrongUser = await createUser("staff-wrong-user");

  const reg = await api("POST", "/api/v1/business/businesses", owner.token, {
    name: `${prefix} StaffBiz`,
  });
  const bizId = (reg.body.data as { id: string }).id;
  createdBusinessIds.push(bizId);

  const brRes = await api(
    "POST",
    `/api/v1/business/businesses/${bizId}/branches`,
    owner.token,
    {
      name: "Staff Branch",
      address: "10 Staff Ave",
      latitude: 30,
      longitude: 78,
    },
  );
  const brId = (brRes.body.data as { id: string }).id;

  // Reject MANAGE_CAPACITY permission override
  const badOverride = await api(
    "POST",
    `/api/v1/business/businesses/${bizId}/branches/${brId}/staff`,
    owner.token,
    {
      userId: opUser.id,
      roles: [QueueStaffRole.QUEUE_OPERATOR],
      permissionOverrides: [
        { permission: QueuePermission.MANAGE_CAPACITY, granted: true },
      ],
    },
  );
  assert.equal(badOverride.status, 400);

  // Add manager (by owner) & operator
  const addMgr = await api(
    "POST",
    `/api/v1/business/businesses/${bizId}/branches/${brId}/staff`,
    owner.token,
    {
      userId: manager.id,
      businessRole: "manager",
      roles: [QueueStaffRole.BRANCH_MANAGER],
    },
  );
  assert.equal(addMgr.status, 201);
  const mgrStaffId = (addMgr.body.data as { id: string }).id;

  // Non-owner manager CANNOT add another BRANCH_MANAGER or modify self
  const mgrEscalate = await api(
    "POST",
    `/api/v1/business/businesses/${bizId}/branches/${brId}/staff`,
    manager.token,
    {
      userId: opUser.id,
      roles: [QueueStaffRole.BRANCH_MANAGER],
    },
  );
  assert.equal(mgrEscalate.status, 403);
  assert.equal(mgrEscalate.body.status, "OWNER_REQUIRED_FOR_BRANCH_MANAGER");

  const selfMod = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizId}/branches/${brId}/staff/${mgrStaffId}`,
    manager.token,
    { status: "inactive" },
  );
  assert.equal(selfMod.status, 403);
  assert.equal(selfMod.body.status, "CANNOT_MODIFY_SELF_MEMBERSHIP");

  // Manager CAN add QUEUE_OPERATOR with permitted override & remove operator cleanly
  const addOp = await api(
    "POST",
    `/api/v1/business/businesses/${bizId}/branches/${brId}/staff`,
    manager.token,
    {
      phone: opUser.phone,
      roles: [QueueStaffRole.QUEUE_OPERATOR],
      permissionOverrides: [
        { permission: QueuePermission.ASSIGN_STAFF, granted: true },
      ],
    },
  );
  assert.equal(addOp.status, 201);
  const opStaffId = (addOp.body.data as { id: string }).id;

  // Give opStaffId an audit event in queue_entry_events -> removal must revoke cleanly instead of crashing on FK
  const svc = await prisma.service.create({
    data: { businessId: bizId, name: `${prefix} Svc` },
    select: { id: true },
  });
  const bs = await prisma.branchService.create({
    data: { branchId: brId, serviceId: svc.id, price: "100.00", durationMinutes: 15 },
    select: { id: true },
  });
  await prisma.queueBranchConfiguration.create({
    data: {
      branchId: brId,
      operatingModel: QueueOperatingModel.VISIT,
      timezone: "Asia/Kolkata",
      closingTime: new Date("1970-01-01T18:00:00.000Z"),
    },
  });
  const lane = await prisma.queueLane.create({
    data: { branchId: brId, kind: QueueLaneKind.VISIT, name: "V", capacity: 5, tokenPrefix: "V" },
    select: { id: true },
  });
  const qs = await prisma.queueSession.create({
    data: {
      branchId: brId,
      sessionDate: new Date("2026-12-08T00:00:00.000Z"),
      startsAt: new Date("2026-12-08T08:00:00.000Z"),
      endsAt: new Date("2026-12-08T18:00:00.000Z"),
      status: QueueSessionStatus.closed,
    },
    select: { id: true },
  });
  const qsl = await prisma.queueSessionLane.create({
    data: { sessionId: qs.id, laneId: lane.id, branchId: brId, capacity: 5, tokenPrefix: "V" },
    select: { id: true },
  });
  const cust = await createUser("hist-cust");
  const entry = await prisma.queueEntry.create({
    data: {
      branchId: brId,
      queueLaneId: lane.id,
      sessionLaneId: qsl.id,
      customerId: cust.id,
      entryType: QueueEntryType.CUSTOMER_VISIT,
      status: QueueEntryStatus.COMPLETED,
      services: {
        create: {
          branchServiceId: bs.id,
          serviceNameSnapshot: "Svc",
          servicePriceSnapshot: "100.00",
          durationMinutesSnapshot: 15,
          serviceOrder: 1,
        },
      },
    },
    select: { id: true },
  });
  await prisma.queueEntryEvent.create({
    data: {
      queueEntryId: entry.id,
      action: QueueEntryAction.APPROVED,
      actorType: QueueAuditActorType.BRANCH_STAFF,
      actorStaffId: opStaffId,
    },
  });

  const removeOp = await api(
    "DELETE",
    `/api/v1/business/businesses/${bizId}/branches/${brId}/staff/${opStaffId}`,
    owner.token,
    { reason: "Left company" },
  );
  assert.equal(removeOp.status, 200);
  assert.equal(
    (removeOp.body.data as { removalMode: string }).removalMode,
    "REVOKED",
  );

  // Create invitation bound to invitee phone -> raw token not exposed in list, wrong user rejected, valid accept is single-use
  const invRes = await api(
    "POST",
    `/api/v1/business/businesses/${bizId}/branches/${brId}/invitations`,
    manager.token,
    {
      invitedPhone: invitee.phone,
      roles: [QueueStaffRole.SERVICE_STAFF],
      expiresInHours: 24,
    },
  );
  assert.equal(invRes.status, 201);
  const invPayload = invRes.body.data as {
    invitation: { id: string; status: string };
    invitationToken: string;
    deliveryStatus: string;
  };
  assert.equal(invPayload.deliveryStatus, "NOT_SENT");
  assert.ok(invPayload.invitationToken.length >= 20);

  const listInv = await api(
    "GET",
    `/api/v1/business/businesses/${bizId}/branches/${brId}/invitations`,
    manager.token,
  );
  assert.equal(listInv.status, 200);
  const listedInv = (listInv.body.data as { items: Array<Record<string, unknown>> })
    .items[0];
  assert.equal("tokenHash" in listedInv, false);
  assert.equal("invitationToken" in listedInv, false);

  const wrongAccept = await api(
    "POST",
    "/api/v1/business/staff-invitations/accept",
    wrongUser.token,
    { token: invPayload.invitationToken },
  );
  assert.equal(wrongAccept.status, 403);
  assert.equal(wrongAccept.body.status, "INVITATION_IDENTITY_MISMATCH");

  const validAccept = await api(
    "POST",
    "/api/v1/business/staff-invitations/accept",
    invitee.token,
    { token: invPayload.invitationToken },
  );
  assert.equal(validAccept.status, 200);
  const acceptedStaff = (validAccept.body.data as { staff: { user: { id: string } } })
    .staff;
  assert.equal(acceptedStaff.user.id, invitee.id);

  // Single-use: second accept fails
  const secondAccept = await api(
    "POST",
    "/api/v1/business/staff-invitations/accept",
    invitee.token,
    { token: invPayload.invitationToken },
  );
  assert.equal(secondAccept.status, 409);
  assert.equal(secondAccept.body.status, "INVITATION_ALREADY_USED");

  // Expired invitation test
  const expiredToken = `expired-${randomUUID()}-token-payload`;
  await prisma.branchStaffInvitation.create({
    data: {
      businessId: bizId,
      branchId: brId,
      invitedPhone: wrongUser.phone,
      invitedUserId: wrongUser.id,
      roles: [QueueStaffRole.SERVICE_STAFF],
      tokenHash: createHash("sha256").update(expiredToken).digest("hex"),
      status: StaffInvitationStatus.PENDING,
      expiresAt: new Date(Date.now() - 60_000),
      createdByUserId: owner.id,
    },
  });
  const expiredAccept = await api(
    "POST",
    "/api/v1/business/staff-invitations/accept",
    wrongUser.token,
    { token: expiredToken },
  );
  assert.equal(expiredAccept.status, 410);
  assert.equal(expiredAccept.body.status, "INVITATION_EXPIRED");

  // Verify audit trail captured sensitive actions
  const auditCount = await prisma.businessManagementEvent.count({
    where: { businessId: bizId },
  });
  assert.ok(auditCount >= 4);
});

test("Verification workflow & customer discovery visibility rules", async () => {
  const owner = await createUser("verif-owner");
  const customer = await createUser("verif-customer");

  const reg = await api("POST", "/api/v1/business/businesses", owner.token, {
    name: `${prefix} VerifClinic`,
    categoryIds: [categoryA.id],
  });
  const bizId = (reg.body.data as { id: string }).id;
  createdBusinessIds.push(bizId);

  await api("POST", `/api/v1/business/businesses/${bizId}/branches`, owner.token, {
    name: "Verif Main",
    address: "1 Main St",
    latitude: 30.31,
    longitude: 78.03,
  });

  // Unapproved DRAFT business MUST NOT appear in discovery even if status were forced active
  await prisma.business.update({
    where: { id: bizId },
    data: { status: "active" },
  });
  const searchDraft = await api(
    "GET",
    `/api/v1/search?q=${encodeURIComponent(`${prefix} VerifClinic`)}`,
  );
  assert.equal(
    ((searchDraft.body.data as { businesses: { items: unknown[] } }).businesses
      .items).length,
    0,
  );
  const detailDraft = await api("GET", `/api/v1/businesses/${bizId}`);
  assert.equal(detailDraft.status, 404);

  // Restore status=inactive before submitting
  await prisma.business.update({
    where: { id: bizId },
    data: { status: "inactive" },
  });

  // Submit DRAFT -> PENDING_REVIEW
  const submit1 = await api(
    "POST",
    `/api/v1/business/businesses/${bizId}/verification/submit`,
    owner.token,
  );
  assert.equal(submit1.status, 200);
  assert.equal(
    (submit1.body.data as { verificationStatus: string }).verificationStatus,
    BusinessVerificationStatus.PENDING_REVIEW,
  );
  assert.equal(
    (submit1.body.data as { isPubliclyDiscoverable: boolean })
      .isPubliclyDiscoverable,
    false,
  );

  // Second submit while PENDING_REVIEW fails cleanly
  const submit2 = await api(
    "POST",
    `/api/v1/business/businesses/${bizId}/verification/submit`,
    owner.token,
  );
  assert.equal(submit2.status, 409);
  assert.equal(submit2.body.status, "INVALID_VERIFICATION_TRANSITION");

  // Non-owner cannot view verification status
  const custVerif = await api(
    "GET",
    `/api/v1/business/businesses/${bizId}/verification`,
    customer.token,
  );
  assert.equal(custVerif.status, 403);

  // Once approved & active (simulating deferred admin approval), discovery returns it cleanly
  await prisma.business.update({
    where: { id: bizId },
    data: {
      verificationStatus: BusinessVerificationStatus.APPROVED,
      status: "active",
      reviewedAt: new Date(),
    },
  });
  const detailApproved = await api("GET", `/api/v1/businesses/${bizId}`);
  assert.equal(detailApproved.status, 200);
  const searchApproved = await api(
    "GET",
    `/api/v1/search?q=${encodeURIComponent(`${prefix} VerifClinic`)}`,
  );
  assert.equal(
    ((searchApproved.body.data as { businesses: { items: unknown[] } })
      .businesses.items).length,
    1,
  );

  // If later suspended, discovery immediately hides it & owner edits/verification resubmission are blocked
  await prisma.business.update({
    where: { id: bizId },
    data: {
      verificationStatus: BusinessVerificationStatus.SUSPENDED,
      suspensionReason: "Policy violation",
    },
  });
  const detailSuspended = await api("GET", `/api/v1/businesses/${bizId}`);
  assert.equal(detailSuspended.status, 404);

  const editSuspended = await api(
    "PATCH",
    `/api/v1/business/businesses/${bizId}`,
    owner.token,
    { description: "Try editing" },
  );
  assert.equal(editSuspended.status, 403);
  assert.equal(editSuspended.body.status, "BUSINESS_SUSPENDED");
});
