import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  BusinessVerificationStatus,
  PlatformAdminAuditAction,
  QueueEntryStatus,
  QueueEntryType,
  QueueLaneKind,
  QueueOperatingModel,
  QueueSessionStatus,
  QueueStaffRole,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const resolveTestDatabaseUrl = (): string => {
  const explicit =
    process.env.ADMIN_VERIFICATION_TEST_DATABASE_URL ??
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
    "Admin verification tests must run against a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");
const { provisionSuperAdmin, revokeSuperAdmin } = await import(
  "../src/services/platform_admin_identity_service.js"
);

const prefix = `admin-verif-${randomUUID().slice(0, 8)}`;
const createdUserIds: string[] = [];
const createdBusinessIds: string[] = [];
const createdCategoryIds: string[] = [];
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const uniquePhone = (seedNum: number): string => {
  const num = String(710000000 + seedNum + Math.floor(Math.random() * 900000))
    .slice(0, 9)
    .padStart(9, "0");
  return `9${num}`;
};

const createUser = async (
  label: string,
): Promise<{ id: string; phone: string; token: string }> => {
  const phone = uniquePhone(createdUserIds.length * 23 + 3);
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
  extraHeaders?: Record<string, string>,
) => {
  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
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

let categoryMain: { id: string; name: string };
let categoryOther: { id: string; name: string };

before(async () => {
  server = app.listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;

  const [catA, catB] = await Promise.all([
    prisma.category.create({
      data: { name: `${prefix}-Dental`, icon: "medical" },
      select: { id: true, name: true },
    }),
    prisma.category.create({
      data: { name: `${prefix}-Wellness`, icon: "spa" },
      select: { id: true, name: true },
    }),
  ]);
  categoryMain = catA;
  categoryOther = catB;
  createdCategoryIds.push(catA.id, catB.id);
});

after(async () => {
  if (createdBusinessIds.length > 0) {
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
    await prisma.platformAdminAuditEvent.deleteMany({
      where: {
        OR: [
          { actorUserId: { in: createdUserIds } },
          { targetUserId: { in: createdUserIds } },
        ],
      },
    });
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

const createCompleteOnboardingBusiness = async (
  ownerToken: string,
  name: string,
  categoryId: string,
  options: { addInactiveSecondBranch?: boolean } = {},
) => {
  const reg = await api("POST", "/api/v1/business/businesses", ownerToken, {
    name,
    description: `${name} full medical services`,
    categoryIds: [categoryId],
  });
  assert.equal(reg.status, 201);
  const businessId = (reg.body.data as { id: string }).id;
  createdBusinessIds.push(businessId);

  const branchRes = await api(
    "POST",
    `/api/v1/business/businesses/${businessId}/branches`,
    ownerToken,
    {
      name: "Main Branch",
      address: "10 Wellness St",
      city: "Dehradun",
      latitude: 30.3165,
      longitude: 78.0322,
      phone: "+91 98111 44455",
    },
  );
  assert.equal(branchRes.status, 201);
  const branchId = (branchRes.body.data as { id: string }).id;

  let inactiveBranchId: string | null = null;
  if (options.addInactiveSecondBranch) {
    const br2 = await api(
      "POST",
      `/api/v1/business/businesses/${businessId}/branches`,
      ownerToken,
      {
        name: "Future Wing",
        address: "20 North Ave",
        latitude: 30.33,
        longitude: 78.05,
      },
    );
    inactiveBranchId = (br2.body.data as { id: string }).id;
    await api(
      "PATCH",
      `/api/v1/business/businesses/${businessId}/branches/${inactiveBranchId}/status`,
      ownerToken,
      { isActive: false },
    );
  }

  const svcRes = await api(
    "POST",
    `/api/v1/business/businesses/${businessId}/services`,
    ownerToken,
    { name: "Consultation", description: "Standard visit" },
  );
  assert.equal(svcRes.status, 201);
  const serviceId = (svcRes.body.data as { serviceId: string }).serviceId;

  const bsRes = await api(
    "POST",
    `/api/v1/business/businesses/${businessId}/branches/${branchId}/services`,
    ownerToken,
    {
      serviceId,
      price: 450,
      durationMinutes: 25,
      queueEnabled: true,
      appointmentEnabled: true,
    },
  );
  assert.equal(bsRes.status, 201);
  const branchServiceId = (bsRes.body.data as { branchServiceId: string })
    .branchServiceId;

  return { businessId, branchId, inactiveBranchId, serviceId, branchServiceId };
};

test("Super-admin DB-backed authorization: non-admins denied, controlled provision works, revocation is immediate", async () => {
  const customer = await createUser("auth-customer");
  const owner = await createUser("auth-owner");
  const manager = await createUser("auth-manager");
  const serviceStaff = await createUser("auth-staff");
  const adminCandidate = await createUser("auth-admin");

  const { businessId, branchId } = await createCompleteOnboardingBusiness(
    owner.token,
    `${prefix} AuthBiz`,
    categoryMain.id,
  );

  // Add branch manager & service staff
  await api(
    "POST",
    `/api/v1/business/businesses/${businessId}/branches/${branchId}/staff`,
    owner.token,
    { userId: manager.id, businessRole: "manager", roles: [QueueStaffRole.BRANCH_MANAGER] },
  );
  await api(
    "POST",
    `/api/v1/business/businesses/${businessId}/branches/${branchId}/staff`,
    owner.token,
    { userId: serviceStaff.id, roles: [QueueStaffRole.SERVICE_STAFF] },
  );

  // Unauthenticated -> 401
  const unauth = await api("GET", "/api/v1/admin/businesses/verifications");
  assert.equal(unauth.status, 401);

  // No public endpoint exists to promote self (middleware rejects non-admins with 403 before routing)
  const promoteAttempt = await api(
    "POST",
    "/api/v1/admin/admins",
    customer.token,
    { userId: customer.id },
  );
  assert.equal(promoteAttempt.status, 403);
  assert.equal(promoteAttempt.body.status, "SUPER_ADMIN_REQUIRED");

  // Customer, owner, branch manager, service staff (even with forged headers) -> 403
  for (const caller of [customer, owner, manager, serviceStaff]) {
    const res = await api(
      "GET",
      "/api/v1/admin/businesses/verifications",
      caller.token,
      undefined,
      { "x-role": "SUPER_ADMIN", "x-admin": "true" },
    );
    assert.equal(res.status, 403);
    assert.equal(res.body.status, "SUPER_ADMIN_REQUIRED");

    const auditDenied = await api(
      "GET",
      "/api/v1/admin/audit-events",
      caller.token,
    );
    assert.equal(auditDenied.status, 403);
  }

  // Provision super-admin via controlled backend provisioning service
  const prov = await provisionSuperAdmin({
    userId: adminCandidate.id,
    note: "Initial QA super admin",
    correlationId: "corr-prov-1",
  });
  assert.equal(prov.status, "OK");

  const adminOk = await api(
    "GET",
    "/api/v1/admin/businesses/verifications",
    adminCandidate.token,
  );
  assert.equal(adminOk.status, 200);

  // Even an active super-admin gets 404 on /api/v1/admin/admins (provisioning is CLI/service-only)
  const adminPromoteAttempt = await api(
    "POST",
    "/api/v1/admin/admins",
    adminCandidate.token,
    { userId: customer.id },
  );
  assert.equal(adminPromoteAttempt.status, 404);

  // Revoke super-admin -> same existing JWT must immediately receive 403
  const rev = await revokeSuperAdmin({
    userId: adminCandidate.id,
    reason: "Rotated off duty",
    correlationId: "corr-rev-1",
  });
  assert.equal(rev.status, "OK");

  const adminAfterRevoke = await api(
    "GET",
    "/api/v1/admin/businesses/verifications",
    adminCandidate.token,
  );
  assert.equal(adminAfterRevoke.status, 403);
  assert.equal(adminAfterRevoke.body.status, "SUPER_ADMIN_REQUIRED");

  // Re-provision check -> verify ADMIN_PROVISIONED and ADMIN_REVOKED audit events exist
  await provisionSuperAdmin({
    userId: adminCandidate.id,
    note: "Restored for audit verification",
  });
  const audits = await api(
    "GET",
    `/api/v1/admin/audit-events?action=${PlatformAdminAuditAction.ADMIN_REVOKED}`,
    adminCandidate.token,
  );
  assert.equal(audits.status, 200);
  const revEvents = (audits.body.data as { items: Array<{ targetUserId: string; correlationId: string }> }).items;
  assert.ok(
    revEvents.some(
      (e) => e.targetUserId === adminCandidate.id && e.correlationId === "corr-rev-1",
    ),
  );
});

test("Verification queue, details privacy, profile completion guard, concurrent approve/reject, & owner resubmission", async () => {
  const superAdmin = await createUser("verif-super-admin");
  await provisionSuperAdmin({ userId: superAdmin.id, note: "Verification QA" });

  const owner1 = await createUser("verif-owner-1");
  const owner2 = await createUser("verif-owner-2");

  // Business 1: incomplete (no branches/services yet) submitted to PENDING_REVIEW
  const incompReg = await api("POST", "/api/v1/business/businesses", owner1.token, {
    name: `${prefix} IncompleteBiz`,
    categoryIds: [categoryMain.id],
  });
  const incompleteBizId = (incompReg.body.data as { id: string }).id;
  createdBusinessIds.push(incompleteBizId);
  await api(
    "POST",
    `/api/v1/business/businesses/${incompleteBizId}/verification/submit`,
    owner1.token,
  );

  // Incomplete profile cannot be approved by admin
  const incompleteApprove = await api(
    "POST",
    `/api/v1/admin/businesses/${incompleteBizId}/verification/approve`,
    superAdmin.token,
    { note: "Checking completion" },
  );
  assert.equal(incompleteApprove.status, 409);
  assert.equal(incompleteApprove.body.status, "BUSINESS_PROFILE_INCOMPLETE");

  // Business 2: complete profile with one inactive secondary branch
  const b2 = await createCompleteOnboardingBusiness(
    owner2.token,
    `${prefix} CompleteClinic`,
    categoryOther.id,
    { addInactiveSecondBranch: true },
  );
  const sub2 = await api(
    "POST",
    `/api/v1/business/businesses/${b2.businessId}/verification/submit`,
    owner2.token,
  );
  assert.equal(sub2.status, 200);

  // Queue filters by status/category/date & omits PII/tokens
  const queueDefault = await api(
    "GET",
    `/api/v1/admin/businesses/verifications?categoryId=${categoryOther.id}&page=1&limit=10`,
    superAdmin.token,
  );
  assert.equal(queueDefault.status, 200);
  const queueItems = (
    queueDefault.body.data as {
      items: Array<Record<string, unknown>>;
    }
  ).items;
  assert.equal(queueItems.length, 1);
  assert.equal(queueItems[0].id, b2.businessId);
  const owners = queueItems[0].owners as Array<Record<string, unknown>>;
  assert.equal("phone" in owners[0], false);

  // Full verification detail
  const detailRes = await api(
    "GET",
    `/api/v1/admin/businesses/${b2.businessId}/verification`,
    superAdmin.token,
  );
  assert.equal(detailRes.status, 200);
  const detail = detailRes.body.data as {
    id: string;
    branches: unknown[];
    services: unknown[];
    profileCompletion: { isComplete: boolean };
  };
  assert.equal(detail.profileCompletion.isComplete, true);
  assert.equal(detail.branches.length, 2);
  assert.equal(detail.services.length, 1);

  // Reject validation requires meaningful reason
  const shortReject = await api(
    "POST",
    `/api/v1/admin/businesses/${b2.businessId}/verification/reject`,
    superAdmin.token,
    { reason: "no" },
  );
  assert.equal(shortReject.status, 400);

  // Admin rejects -> keeps inactive & non-public; owner updates & resubmits
  const rejectRes = await api(
    "POST",
    `/api/v1/admin/businesses/${b2.businessId}/verification/reject`,
    superAdmin.token,
    { reason: "Please add clinic hours to description" },
    { "x-correlation-id": "corr-reject-1" },
  );
  assert.equal(rejectRes.status, 200);
  const rejected = rejectRes.body.data as {
    verificationStatus: string;
    operationalStatus: string;
    isPubliclyDiscoverable: boolean;
  };
  assert.equal(rejected.verificationStatus, BusinessVerificationStatus.REJECTED);
  assert.equal(rejected.operationalStatus, "inactive");
  assert.equal(rejected.isPubliclyDiscoverable, false);

  await api(
    "PATCH",
    `/api/v1/business/businesses/${b2.businessId}`,
    owner2.token,
    { description: "Open Mon-Sat 9am-6pm" },
  );
  const resubmit = await api(
    "POST",
    `/api/v1/business/businesses/${b2.businessId}/verification/submit`,
    owner2.token,
  );
  assert.equal(resubmit.status, 200);

  // Concurrency check: simultaneous approve & reject -> exact 1 succeeds, 1 conflicts cleanly
  const [r1, r2] = await Promise.all([
    api(
      "POST",
      `/api/v1/admin/businesses/${b2.businessId}/verification/approve`,
      superAdmin.token,
      { note: "Verified docs" },
      { "x-correlation-id": "corr-concurrent-approve" },
    ),
    api(
      "POST",
      `/api/v1/admin/businesses/${b2.businessId}/verification/reject`,
      superAdmin.token,
      { reason: "Concurrent reject attempt" },
    ),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  // Verify approval did NOT auto-override inactive business status or inactive 2nd branch
  if (r1.status === 200) {
    assert.equal(
      (r1.body.data as { operationalStatus: string }).operationalStatus,
      "inactive",
    );
    const branch2Row = await prisma.branch.findUniqueOrThrow({
      where: { id: b2.inactiveBranchId! },
      select: { isActive: true },
    });
    assert.equal(branch2Row.isActive, false);
  }
});

test("Suspension, active-work conflicts, immediate visibility removal, preserved history, & reinstatement without auto-activation", async () => {
  const superAdmin = await createUser("susp-admin");
  await provisionSuperAdmin({ userId: superAdmin.id, note: "Suspension QA" });

  const owner = await createUser("susp-owner");
  const customer = await createUser("susp-customer");

  const { businessId, branchId, branchServiceId } =
    await createCompleteOnboardingBusiness(
      owner.token,
      `${prefix} LiveCenter`,
      categoryMain.id,
    );

  // Owner cannot activate BEFORE approval
  const preApproveActivate = await api(
    "PATCH",
    `/api/v1/business/businesses/${businessId}/status`,
    owner.token,
    { status: "active" },
  );
  assert.equal(preApproveActivate.status, 409);

  // Submit & approve (keeping inactive by default -> still hidden from discovery!)
  await api(
    "POST",
    `/api/v1/business/businesses/${businessId}/verification/submit`,
    owner.token,
  );
  const approveInactive = await api(
    "POST",
    `/api/v1/admin/businesses/${businessId}/verification/approve`,
    superAdmin.token,
    {},
  );
  assert.equal(approveInactive.status, 200);
  const hiddenWhileInactive = await api("GET", `/api/v1/businesses/${businessId}`);
  assert.equal(hiddenWhileInactive.status, 404);

  // Owner explicitly activates approved business -> now publicly visible & operational
  const ownerActivate = await api(
    "PATCH",
    `/api/v1/business/businesses/${businessId}/status`,
    owner.token,
    { status: "active" },
  );
  assert.equal(ownerActivate.status, 200);
  const visibleNow = await api("GET", `/api/v1/businesses/${businessId}`);
  assert.equal(visibleNow.status, 200);

  // Add completed queue history + active queue session/entry -> suspension must block
  await prisma.queueBranchConfiguration.create({
    data: {
      branchId,
      operatingModel: QueueOperatingModel.VISIT,
      timezone: "Asia/Kolkata",
      closingTime: new Date("1970-01-01T19:00:00.000Z"),
    },
  });
  const lane = await prisma.queueLane.create({
    data: {
      branchId,
      kind: QueueLaneKind.VISIT,
      name: "General",
      capacity: 10,
      tokenPrefix: "A",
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
        branchId,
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
        branchId,
        capacity: 10,
        tokenPrefix: "A",
      },
      select: { id: true },
    });
    return { queueSession: qs, sessionLane: sl };
  });

  const histEntry = await prisma.queueEntry.create({
    data: {
      branchId,
      queueLaneId: lane.id,
      sessionLaneId: sessionLane.id,
      customerId: customer.id,
      entryType: QueueEntryType.CUSTOMER_VISIT,
      status: QueueEntryStatus.COMPLETED,
      completedAt: now,
      services: {
        create: {
          branchServiceId,
          serviceNameSnapshot: "Consultation",
          servicePriceSnapshot: "450.00",
          durationMinutesSnapshot: 25,
          serviceOrder: 1,
        },
      },
    },
    select: { id: true },
  });

  // Active session blocks suspension
  const suspendWithSession = await api(
    "POST",
    `/api/v1/admin/businesses/${businessId}/suspend`,
    superAdmin.token,
    { reason: "Compliance audit" },
  );
  assert.equal(suspendWithSession.status, 409);
  assert.equal(suspendWithSession.body.status, "BUSINESS_HAS_ACTIVE_QUEUE_SESSION");

  // Close session, add future confirmed appointment -> active appointment blocks suspension
  await prisma.queueSession.update({
    where: { id: queueSession.id },
    data: { status: QueueSessionStatus.closed, closedAt: new Date() },
  });
  const futureAppt = await prisma.appointment.create({
    data: {
      userId: customer.id,
      branchId,
      bookingNumber: `${prefix}-APPT-FUT`,
      scheduledStart: new Date(now.getTime() + 7_200_000),
      scheduledEnd: new Date(now.getTime() + 9_000_000),
      totalPrice: "450.00",
      totalDurationMinutes: 25,
      status: "confirmed",
    },
    select: { id: true },
  });

  const suspendWithAppt = await api(
    "POST",
    `/api/v1/admin/businesses/${businessId}/suspend`,
    superAdmin.token,
    { reason: "Compliance audit" },
  );
  assert.equal(suspendWithAppt.status, 409);
  assert.equal(suspendWithAppt.body.status, "BUSINESS_HAS_FUTURE_APPOINTMENTS");

  // Complete/cancel future appointment -> now safe to suspend!
  await prisma.appointment.update({
    where: { id: futureAppt.id },
    data: { status: "completed" },
  });

  const suspendOk = await api(
    "POST",
    `/api/v1/admin/businesses/${businessId}/suspend`,
    superAdmin.token,
    { reason: "Safety policy review" },
    { "x-correlation-id": "corr-suspend-1" },
  );
  assert.equal(suspendOk.status, 200);
  const suspendedBiz = suspendOk.body.data as {
    verificationStatus: string;
    operationalStatus: string;
    isPubliclyDiscoverable: boolean;
  };
  assert.equal(suspendedBiz.verificationStatus, BusinessVerificationStatus.SUSPENDED);
  assert.equal(suspendedBiz.operationalStatus, "inactive");
  assert.equal(suspendedBiz.isPubliclyDiscoverable, false);

  // Immediately gone from discovery, queue info, & appointment slots
  assert.equal((await api("GET", `/api/v1/businesses/${businessId}`)).status, 404);
  assert.equal((await api("GET", `/api/v1/branches/${branchId}/queue`)).status, 404);

  // Double suspension rejected cleanly
  const doubleSuspend = await api(
    "POST",
    `/api/v1/admin/businesses/${businessId}/suspend`,
    superAdmin.token,
    { reason: "Duplicate attempt" },
  );
  assert.equal(doubleSuspend.status, 409);

  // Customer queue & appointment history REMAINS intact!
  const qHistory = await api("GET", "/api/v1/queues/me/history", customer.token);
  assert.equal(qHistory.status, 200);
  const histIds = (qHistory.body.data as { items: Array<{ id: string }> }).items.map(
    (i) => i.id,
  );
  assert.ok(histIds.includes(histEntry.id));

  const aHistory = await api(
    "GET",
    "/api/v1/appointments/me/history",
    customer.token,
  );
  assert.equal(aHistory.status, 200);
  assert.ok(
    (aHistory.body.data as { items: Array<{ id: string }> }).items.some(
      (i) => i.id === futureAppt.id,
    ),
  );

  // Reinstatement -> APPROVED, operationalStatus stays inactive (NOT auto-activated!)
  const reinstateOk = await api(
    "POST",
    `/api/v1/admin/businesses/${businessId}/reinstate`,
    superAdmin.token,
    { note: "Policy issue resolved" },
    { "x-correlation-id": "corr-reinstate-1" },
  );
  assert.equal(reinstateOk.status, 200);
  const reinstated = reinstateOk.body.data as {
    verificationStatus: string;
    operationalStatus: string;
    isPubliclyDiscoverable: boolean;
  };
  assert.equal(reinstated.verificationStatus, BusinessVerificationStatus.APPROVED);
  assert.equal(reinstated.operationalStatus, "inactive");
  assert.equal(reinstated.isPubliclyDiscoverable, false);

  // Discovery stays hidden until owner explicitly activates
  assert.equal((await api("GET", `/api/v1/businesses/${businessId}`)).status, 404);

  // Audit records cannot be mutated via API & contain full trail with correlationId
  const delAudit = await api(
    "DELETE",
    "/api/v1/admin/audit-events",
    superAdmin.token,
  );
  assert.equal(delAudit.status, 404);

  const auditRes = await api(
    "GET",
    `/api/v1/admin/audit-events?businessId=${businessId}`,
    superAdmin.token,
  );
  assert.equal(auditRes.status, 200);
  const events = (
    auditRes.body.data as {
      items: Array<{
        action: string;
        correlationId: string | null;
        previousVerificationStatus: string | null;
        newVerificationStatus: string | null;
      }>;
    }
  ).items;
  assert.ok(
    events.some(
      (e) =>
        e.action === PlatformAdminAuditAction.BUSINESS_SUSPENDED &&
        e.correlationId === "corr-suspend-1" &&
        e.previousVerificationStatus === BusinessVerificationStatus.APPROVED &&
        e.newVerificationStatus === BusinessVerificationStatus.SUSPENDED,
    ),
  );
  assert.ok(
    events.some(
      (e) =>
        e.action === PlatformAdminAuditAction.BUSINESS_REINSTATED &&
        e.correlationId === "corr-reinstate-1" &&
        e.previousVerificationStatus === BusinessVerificationStatus.SUSPENDED &&
        e.newVerificationStatus === BusinessVerificationStatus.APPROVED,
    ),
  );
});
