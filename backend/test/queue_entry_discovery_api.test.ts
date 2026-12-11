import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  QueueEntryStatus,
  QueueEntryType,
  QueuePermission,
  QueueStaffRole,
} from "../generated/prisma/enums.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

const testDatabaseUrl =
  process.env.QUEUE_DISCOVERY_TEST_DATABASE_URL ??
  process.env.QUEUE_STAFF_TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error(
    "Set QUEUE_DISCOVERY_TEST_DATABASE_URL or QUEUE_STAFF_TEST_DATABASE_URL to a dedicated test database",
  );
}

const testDatabaseName = decodeURIComponent(
  new URL(testDatabaseUrl).pathname.slice(1),
);
if (!/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "The queue discovery test database URL must point to a dedicated test database",
  );
}
process.env.DATABASE_URL = testDatabaseUrl;

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

type VisitFixture = {
  businessId: string;
  branchId: string;
  branchServiceId: string;
  laneId: string;
  sessionId: string;
  sessionLaneId: string;
};

type TaskFixture = {
  businessId: string;
  branchId: string;
  sessionId: string;
  laneA: {
    branchServiceId: string;
    laneId: string;
    sessionLaneId: string;
  };
  laneB: {
    branchServiceId: string;
    laneId: string;
    sessionLaneId: string;
  };
};

type StaffFixture = {
  userId: string;
  branchStaffId: string;
};

const prefix = `queue-discovery-${randomUUID()}`;
const branchIds: string[] = [];
const businessIds: string[] = [];
const serviceIds: string[] = [];
const sessionIds: string[] = [];
const appointmentIds: string[] = [];
const userIds: string[] = [];
const tokenMap = new Map<string, string>();
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

let visitBranchA: VisitFixture;
let visitBranchEmpty: VisitFixture;
let taskBranchB: TaskFixture;
let otherBizBranch: VisitFixture;

let ownerUserId: string;
let branchManagerA: StaffFixture;
let queueOperatorA: StaffFixture;
let serviceStaffA1: StaffFixture;
let serviceStaffA2: StaffFixture;
let reviewOnlyStaffA: StaffFixture;
let inactiveOperatorA: StaffFixture;
let businessMemberNoBranchStaffUserId: string;
let queueOperatorB: StaffFixture;
let outsiderUserId: string;
let crossBusinessOwnerUserId: string;

const createUser = async (label: string, fullName?: string) => {
  const user = await prisma.user.create({
    data: {
      fullName: fullName ?? `${prefix}-${label}`,
      phone: `${prefix}-${label}-${randomUUID().slice(0, 8)}`,
      status: "active",
    },
    select: { id: true, phone: true, fullName: true },
  });
  userIds.push(user.id);
  return user;
};

const createVisitFixture = async (
  label: string,
  options: { businessId?: string; ownerUserId?: string } = {},
): Promise<VisitFixture> => {
  const businessId = options.businessId ?? randomUUID();
  const branchId = randomUUID();
  const serviceId = randomUUID();
  const branchServiceId = randomUUID();
  const laneId = randomUUID();
  const sessionId = randomUUID();
  const sessionLaneId = randomUUID();
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  await prisma.$transaction(async (transaction) => {
    if (!options.businessId) {
      await transaction.business.create({
        data: {
          id: businessId,
          name: `${prefix}-${label}-biz`,
          status: "active",
          verificationStatus: "APPROVED",
          ownerships: options.ownerUserId
            ? { create: { userId: options.ownerUserId } }
            : undefined,
        },
      });
    }
    await transaction.branch.create({
      data: {
        id: branchId,
        businessId,
        name: `${prefix}-${label}-branch`,
        address: "100 Test Way",
        latitude: 12.9716,
        longitude: 77.5946,
        isActive: true,
      },
    });
    await transaction.service.create({
      data: { id: serviceId, businessId, name: `${prefix}-${label}-service` },
    });
    await transaction.branchService.create({
      data: {
        id: branchServiceId,
        branchId,
        serviceId,
        price: 300,
        durationMinutes: 20,
        isActive: true,
        queueEnabled: true,
        appointmentEnabled: true,
      },
    });
    await transaction.queueBranchConfiguration.create({
      data: {
        id: randomUUID(),
        branchId,
        operatingModel: "VISIT",
        timezone: "UTC",
        closingTime: new Date("1970-01-01T22:00:00.000Z"),
      },
    });
    await transaction.queueLane.create({
      data: {
        id: laneId,
        branchId,
        kind: "VISIT",
        name: `${prefix}-${label}-lane`,
        capacity: 15,
        tokenPrefix: "V",
      },
    });
    await transaction.queueSession.create({
      data: {
        id: sessionId,
        branchId,
        sessionDate,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 60 * 60_000),
        openedAt: now,
        status: "open",
      },
    });
    await transaction.queueSessionLane.create({
      data: {
        id: sessionLaneId,
        sessionId,
        laneId,
        branchId,
        capacity: 15,
        tokenPrefix: "V",
      },
    });
  });

  if (!options.businessId) businessIds.push(businessId);
  branchIds.push(branchId);
  serviceIds.push(serviceId);
  sessionIds.push(sessionId);

  return {
    businessId,
    branchId,
    branchServiceId,
    laneId,
    sessionId,
    sessionLaneId,
  };
};

const createTaskFixture = async (
  businessId: string,
  label: string,
): Promise<TaskFixture> => {
  const branchId = randomUUID();
  const serviceAId = randomUUID();
  const serviceBId = randomUUID();
  const bsA = randomUUID();
  const bsB = randomUUID();
  const laneAId = randomUUID();
  const laneBId = randomUUID();
  const sessionId = randomUUID();
  const slAId = randomUUID();
  const slBId = randomUUID();
  const now = new Date();
  const sessionDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  await prisma.$transaction(async (transaction) => {
    await transaction.branch.create({
      data: {
        id: branchId,
        businessId,
        name: `${prefix}-${label}-task-branch`,
        address: "200 Task Ave",
        latitude: 12.9716,
        longitude: 77.5946,
        isActive: true,
      },
    });
    await transaction.service.createMany({
      data: [
        { id: serviceAId, businessId, name: `${prefix}-svc-A` },
        { id: serviceBId, businessId, name: `${prefix}-svc-B` },
      ],
    });
    await transaction.branchService.createMany({
      data: [
        {
          id: bsA,
          branchId,
          serviceId: serviceAId,
          price: 200,
          durationMinutes: 15,
          isActive: true,
          queueEnabled: true,
        },
        {
          id: bsB,
          branchId,
          serviceId: serviceBId,
          price: 400,
          durationMinutes: 30,
          isActive: true,
          queueEnabled: true,
        },
      ],
    });
    await transaction.queueBranchConfiguration.create({
      data: {
        id: randomUUID(),
        branchId,
        operatingModel: "TASK",
        timezone: "UTC",
        closingTime: new Date("1970-01-01T22:00:00.000Z"),
      },
    });
    await transaction.queueLane.createMany({
      data: [
        {
          id: laneAId,
          branchId,
          kind: "TASK",
          branchServiceId: bsA,
          name: `${prefix}-task-lane-A`,
          capacity: 10,
          tokenPrefix: "A",
        },
        {
          id: laneBId,
          branchId,
          kind: "TASK",
          branchServiceId: bsB,
          name: `${prefix}-task-lane-B`,
          capacity: 10,
          tokenPrefix: "B",
        },
      ],
    });
    await transaction.queueSession.create({
      data: {
        id: sessionId,
        branchId,
        sessionDate,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 60 * 60_000),
        openedAt: now,
        status: "open",
      },
    });
    await transaction.queueSessionLane.createMany({
      data: [
        {
          id: slAId,
          sessionId,
          laneId: laneAId,
          branchId,
          capacity: 10,
          tokenPrefix: "A",
        },
        {
          id: slBId,
          sessionId,
          laneId: laneBId,
          branchId,
          capacity: 10,
          tokenPrefix: "B",
        },
      ],
    });
  });

  branchIds.push(branchId);
  serviceIds.push(serviceAId, serviceBId);
  sessionIds.push(sessionId);

  return {
    businessId,
    branchId,
    sessionId,
    laneA: { branchServiceId: bsA, laneId: laneAId, sessionLaneId: slAId },
    laneB: { branchServiceId: bsB, laneId: laneBId, sessionLaneId: slBId },
  };
};

const createStaff = async (
  businessId: string,
  branchId: string,
  label: string,
  options: {
    status?: string;
    roles?: Array<(typeof QueueStaffRole)[keyof typeof QueueStaffRole]>;
    overrides?: Array<{
      permission: (typeof QueuePermission)[keyof typeof QueuePermission];
      granted: boolean;
      revokedAt?: Date;
    }>;
  } = {},
): Promise<StaffFixture> => {
  const user = await createUser(label);
  const member = await prisma.businessMember.create({
    data: {
      businessId,
      userId: user.id,
      role: "staff",
    },
    select: { id: true },
  });
  const branchStaff = await prisma.branchStaff.create({
    data: {
      branchId,
      memberId: member.id,
      status: options.status ?? "active",
      queueRoles: options.roles
        ? { create: options.roles.map((role) => ({ role })) }
        : undefined,
      permissionOverrides: options.overrides
        ? {
            create: options.overrides.map((item) => ({
              permission: item.permission,
              granted: item.granted,
              revokedAt: item.revokedAt ?? null,
            })),
          }
        : undefined,
    },
    select: { id: true },
  });
  return { userId: user.id, branchStaffId: branchStaff.id };
};

let seqCounter = 1;

const seedEntry = async (input: {
  id?: string;
  branchId: string;
  laneId: string;
  sessionLaneId: string;
  sessionId: string;
  branchServiceId: string;
  customerLabel: string;
  entryType?: (typeof QueueEntryType)[keyof typeof QueueEntryType];
  status: (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus];
  createdAt: Date;
  approvedAt?: Date | null;
  waitingSequence?: number | null;
  queuePositionSequence?: number | null;
  skipCount?: number;
  calledAt?: Date | null;
  presenceConfirmationDeadlineAt?: Date | null;
  presenceConfirmedAt?: Date | null;
  assignedStaffId?: string | null;
  assignedAt?: Date | null;
  serviceStartedAt?: Date | null;
  completedAt?: Date | null;
  cancelledAt?: Date | null;
  cancellationReason?: string | null;
  declinedAt?: Date | null;
  declineReason?: string | null;
  declineNote?: string | null;
  noShowAt?: Date | null;
  appointmentServiceId?: string | null;
  withToken?: boolean;
  tokenDisplay?: string;
}) => {
  const customer = await createUser(
    `cust-${input.customerLabel}`,
    `Customer ${input.customerLabel}`,
  );
  const entryId = input.id ?? randomUUID();
  const n = seqCounter++;
  await prisma.queueEntry.create({
    data: {
      id: entryId,
      branchId: input.branchId,
      queueLaneId: input.laneId,
      sessionLaneId: input.sessionLaneId,
      customerId: customer.id,
      entryType: input.entryType ?? QueueEntryType.CUSTOMER_VISIT,
      status: input.status,
      capacityReserved:
        input.status === "WAITING" ||
        input.status === "CALLED" ||
        input.status === "READY_FOR_SERVICE" ||
        input.status === "IN_SERVICE",
      createdAt: input.createdAt,
      approvedAt: input.approvedAt ?? null,
      waitingSequence: input.waitingSequence ?? null,
      queuePositionSequence: input.queuePositionSequence ?? null,
      skipCount: input.skipCount ?? 0,
      calledAt: input.calledAt ?? null,
      presenceConfirmationDeadlineAt:
        input.presenceConfirmationDeadlineAt ?? null,
      presenceConfirmedAt: input.presenceConfirmedAt ?? null,
      assignedStaffId: input.assignedStaffId ?? null,
      assignedAt: input.assignedAt ?? null,
      serviceStartedAt: input.serviceStartedAt ?? null,
      completedAt: input.completedAt ?? null,
      cancelledAt: input.cancelledAt ?? null,
      cancellationReason: input.cancellationReason ?? null,
      declinedAt: input.declinedAt ?? null,
      declineReason: input.declineReason ?? null,
      declineNote: input.declineNote ?? "INTERNAL_SECRET_NOTE",
      noShowAt: input.noShowAt ?? null,
      appointmentServiceId: input.appointmentServiceId ?? null,
      idempotencyKey: `SECRET_IDEM_KEY_${n}`,
      requestFingerprint: `SECRET_HASH_${n}`,
      services: {
        create: {
          branchService: {
            connect: {
              branchId_id: {
                branchId: input.branchId,
                id: input.branchServiceId,
              },
            },
          },
          serviceNameSnapshot: `${prefix}-svc-${input.customerLabel}`,
          servicePriceSnapshot: 250,
          durationMinutesSnapshot: 20,
          serviceOrder: 1,
        },
      },
    },
  });
  if (input.withToken) {
    await prisma.queueToken.create({
      data: {
        queueSessionId: input.sessionId,
        userId: customer.id,
        assignedStaffId: input.assignedStaffId ?? null,
        tokenNumber: n,
        tokenLetter: "V",
        tokenDisplay:
          input.tokenDisplay ?? `V-${String(n).padStart(3, "0")}`,
        status: "waiting",
        queueEntryId: entryId,
        sessionLaneId: input.sessionLaneId,
      },
    });
  }
  return { entryId, customer };
};

const tokenFor = async (userId: string): Promise<string> => {
  const existing = tokenMap.get(userId);
  if (existing) return existing;
  const created = await generateAccessToken(userId);
  tokenMap.set(userId, created);
  return created;
};

const request = async (branchId: string, query = "", userId?: string) =>
  fetch(
    `${baseUrl}/api/v1/staff/branches/${branchId}/queue/operational-entries${query}`,
    {
      method: "GET",
      headers: userId
        ? { authorization: `Bearer ${await tokenFor(userId)}` }
        : {},
    },
  );

before(async () => {
  const owner = await createUser("owner");
  ownerUserId = owner.id;
  const outsider = await createUser("outsider");
  outsiderUserId = outsider.id;
  const crossOwner = await createUser("cross-owner");
  crossBusinessOwnerUserId = crossOwner.id;

  visitBranchA = await createVisitFixture("alpha", { ownerUserId });
  visitBranchEmpty = await createVisitFixture("empty", {
    businessId: visitBranchA.businessId,
  });
  taskBranchB = await createTaskFixture(visitBranchA.businessId, "beta");
  otherBizBranch = await createVisitFixture("other-biz", {
    ownerUserId: crossBusinessOwnerUserId,
  });

  // Member belonging to business without branch staff membership
  const memberOnlyUser = await createUser("biz-member-no-branch-staff");
  businessMemberNoBranchStaffUserId = memberOnlyUser.id;
  await prisma.businessMember.create({
    data: {
      businessId: visitBranchA.businessId,
      userId: memberOnlyUser.id,
      role: "staff",
    },
  });

  branchManagerA = await createStaff(
    visitBranchA.businessId,
    visitBranchA.branchId,
    "bm-a",
    { roles: [QueueStaffRole.BRANCH_MANAGER] },
  );
  queueOperatorA = await createStaff(
    visitBranchA.businessId,
    visitBranchA.branchId,
    "op-a",
    { roles: [QueueStaffRole.QUEUE_OPERATOR] },
  );
  serviceStaffA1 = await createStaff(
    visitBranchA.businessId,
    visitBranchA.branchId,
    "ss-a1",
    { roles: [QueueStaffRole.SERVICE_STAFF] },
  );
  serviceStaffA2 = await createStaff(
    visitBranchA.businessId,
    visitBranchA.branchId,
    "ss-a2",
    { roles: [QueueStaffRole.SERVICE_STAFF] },
  );
  reviewOnlyStaffA = await createStaff(
    visitBranchA.businessId,
    visitBranchA.branchId,
    "rev-only",
    {
      roles: [QueueStaffRole.SERVICE_STAFF],
      overrides: [
        { permission: QueuePermission.EXECUTE_SERVICE, granted: false },
        { permission: QueuePermission.MANAGE_REVIEWS, granted: true },
      ],
    },
  );
  inactiveOperatorA = await createStaff(
    visitBranchA.businessId,
    visitBranchA.branchId,
    "inactive-a",
    {
      status: "inactive",
      roles: [QueueStaffRole.QUEUE_OPERATOR],
    },
  );
  queueOperatorB = await createStaff(
    taskBranchB.businessId,
    taskBranchB.branchId,
    "op-b",
    { roles: [QueueStaffRole.QUEUE_OPERATOR] },
  );

  const t1 = new Date("2026-06-01T09:00:00.000Z");
  const t2 = new Date("2026-06-01T09:05:00.000Z");

  // Pending entries (identical timestamps for tie-break test)
  await seedEntry({
    id: "00000000-0000-4000-8000-000000000102",
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "pending-second",
    status: QueueEntryStatus.PENDING_APPROVAL,
    createdAt: t1,
  });
  await seedEntry({
    id: "00000000-0000-4000-8000-000000000101",
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "pending-first",
    status: QueueEntryStatus.PENDING_APPROVAL,
    createdAt: t1,
  });

  // Waiting entries (unskipped pos 2, skipped pos 3)
  await seedEntry({
    id: "00000000-0000-4000-8000-000000000202",
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "waiting-skipped",
    status: QueueEntryStatus.WAITING,
    createdAt: t1,
    approvedAt: t1,
    waitingSequence: 1,
    queuePositionSequence: 3,
    skipCount: 1,
    withToken: true,
    tokenDisplay: "V-001",
  });
  await seedEntry({
    id: "00000000-0000-4000-8000-000000000201",
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "waiting-next",
    status: QueueEntryStatus.WAITING,
    createdAt: t2,
    approvedAt: t2,
    waitingSequence: 2,
    queuePositionSequence: 2,
    withToken: true,
    tokenDisplay: "V-002",
  });

  // APPOINTMENT_SERVICE entry in WAITING state linked to an AppointmentService
  const aptCustomer = await createUser("apt-cust", "Appointment Customer");
  const aptId = randomUUID();
  const aptSvcId = randomUUID();
  appointmentIds.push(aptId);
  await prisma.appointment.create({
    data: {
      id: aptId,
      branchId: visitBranchA.branchId,
      userId: aptCustomer.id,
      bookingNumber: "APT-DISC-101",
      status: "confirmed",
      scheduledStart: t2,
      scheduledEnd: new Date(t2.getTime() + 1_200_000),
      totalPrice: 300,
      totalDurationMinutes: 20,
      appointmentServices: {
        create: {
          id: aptSvcId,
          branchService: {
            connect: {
              branchId_id: {
                branchId: visitBranchA.branchId,
                id: visitBranchA.branchServiceId,
              },
            },
          },
          serviceNameSnapshot: `${prefix}-apt-svc`,
          price: 300,
          durationMinutes: 20,
          serviceOrder: 1,
          scheduledStart: t2,
          scheduledEnd: new Date(t2.getTime() + 1_200_000),
        },
      },
    },
  });
  await seedEntry({
    id: "00000000-0000-4000-8000-000000000203",
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "apt-waiting",
    entryType: QueueEntryType.APPOINTMENT_SERVICE,
    status: QueueEntryStatus.WAITING,
    createdAt: t2,
    approvedAt: t2,
    waitingSequence: 3,
    queuePositionSequence: 4,
    appointmentServiceId: aptSvcId,
    withToken: true,
    tokenDisplay: "V-009",
  });

  // CALLED, READY_FOR_SERVICE (staff1 and staff2), IN_SERVICE (staff1)
  await seedEntry({
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "called-1",
    status: QueueEntryStatus.CALLED,
    createdAt: t1,
    calledAt: t2,
    presenceConfirmationDeadlineAt: new Date(t2.getTime() + 300_000),
    withToken: true,
    tokenDisplay: "V-003",
  });
  await seedEntry({
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "ready-staff1",
    status: QueueEntryStatus.READY_FOR_SERVICE,
    createdAt: t1,
    presenceConfirmedAt: t2,
    assignedStaffId: serviceStaffA1.branchStaffId,
    assignedAt: t2,
    withToken: true,
    tokenDisplay: "V-004",
  });
  await seedEntry({
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "ready-staff2",
    status: QueueEntryStatus.READY_FOR_SERVICE,
    createdAt: t1,
    presenceConfirmedAt: t2,
    assignedStaffId: serviceStaffA2.branchStaffId,
    assignedAt: t2,
    withToken: true,
    tokenDisplay: "V-005",
  });
  await seedEntry({
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "in-service-staff1",
    status: QueueEntryStatus.IN_SERVICE,
    createdAt: t1,
    serviceStartedAt: t2,
    assignedStaffId: serviceStaffA1.branchStaffId,
    assignedAt: t2,
    withToken: true,
    tokenDisplay: "V-006",
  });

  // Terminal entries on branch A
  await seedEntry({
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "completed-staff1",
    status: QueueEntryStatus.COMPLETED,
    createdAt: t1,
    assignedStaffId: serviceStaffA1.branchStaffId,
    completedAt: new Date("2026-06-01T10:00:00.000Z"),
    withToken: true,
    tokenDisplay: "V-007",
  });
  await seedEntry({
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "cancelled-1",
    status: QueueEntryStatus.CANCELLED,
    createdAt: t1,
    cancelledAt: new Date("2026-06-01T10:01:00.000Z"),
    cancellationReason: "Left early",
  });
  await seedEntry({
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "declined-1",
    status: QueueEntryStatus.DECLINED,
    createdAt: t1,
    declinedAt: new Date("2026-06-01T10:02:00.000Z"),
    declineReason: "Over capacity",
    declineNote: "PRIVATE_NOTE_MUST_NOT_LEAK",
  });
  await seedEntry({
    branchId: visitBranchA.branchId,
    laneId: visitBranchA.laneId,
    sessionLaneId: visitBranchA.sessionLaneId,
    sessionId: visitBranchA.sessionId,
    branchServiceId: visitBranchA.branchServiceId,
    customerLabel: "noshow-1",
    status: QueueEntryStatus.NO_SHOW,
    createdAt: t1,
    noShowAt: new Date("2026-06-01T10:03:00.000Z"),
    withToken: true,
    tokenDisplay: "V-008",
  });

  // TASK entries across two lanes on branch B
  await seedEntry({
    branchId: taskBranchB.branchId,
    laneId: taskBranchB.laneA.laneId,
    sessionLaneId: taskBranchB.laneA.sessionLaneId,
    sessionId: taskBranchB.sessionId,
    branchServiceId: taskBranchB.laneA.branchServiceId,
    customerLabel: "task-laneA",
    entryType: QueueEntryType.CUSTOMER_TASK,
    status: QueueEntryStatus.WAITING,
    createdAt: t1,
    withToken: true,
    tokenDisplay: "A-001",
  });
  await seedEntry({
    branchId: taskBranchB.branchId,
    laneId: taskBranchB.laneB.laneId,
    sessionLaneId: taskBranchB.laneB.sessionLaneId,
    sessionId: taskBranchB.sessionId,
    branchServiceId: taskBranchB.laneB.branchServiceId,
    customerLabel: "task-laneB",
    entryType: QueueEntryType.CUSTOMER_TASK,
    status: QueueEntryStatus.CALLED,
    createdAt: t1,
    calledAt: t2,
    withToken: true,
    tokenDisplay: "B-001",
  });

  // Cross-business entry that must never leak into branch A or B
  await seedEntry({
    branchId: otherBizBranch.branchId,
    laneId: otherBizBranch.laneId,
    sessionLaneId: otherBizBranch.sessionLaneId,
    sessionId: otherBizBranch.sessionId,
    branchServiceId: otherBizBranch.branchServiceId,
    customerLabel: "other-biz-secret",
    status: QueueEntryStatus.WAITING,
    createdAt: t1,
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
  if (branchIds.length > 0) {
    if (sessionIds.length > 0) {
      await prisma.queueToken.deleteMany({
        where: { queueSessionId: { in: sessionIds } },
      });
    }
    await prisma.queueEntry.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    if (appointmentIds.length > 0) {
      await prisma.appointment.deleteMany({
        where: { id: { in: appointmentIds } },
      });
    }
    await prisma.queueSession.updateMany({
      where: { id: { in: sessionIds }, status: { not: "closed" } },
      data: { status: "closed", closedAt: new Date() },
    });
    await prisma.queueSession.deleteMany({
      where: { id: { in: sessionIds } },
    });
    await prisma.queueLane.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.queueBranchConfiguration.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branchService.deleteMany({
      where: { branchId: { in: branchIds } },
    });
    await prisma.branch.deleteMany({ where: { id: { in: branchIds } } });
  }
  if (serviceIds.length > 0) {
    await prisma.service.deleteMany({ where: { id: { in: serviceIds } } });
  }
  if (businessIds.length > 0) {
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
  }
  if (userIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }
  await prisma.$disconnect();
});

test("rejects unauthenticated, unauthorized, business-member-only, inactive, and cross-branch/cross-business access", async () => {
  assert.equal((await request(visitBranchA.branchId)).status, 401);
  assert.equal(
    (await request(visitBranchA.branchId, "", outsiderUserId)).status,
    403,
  );
  assert.equal(
    (
      await request(
        visitBranchA.branchId,
        "",
        businessMemberNoBranchStaffUserId,
      )
    ).status,
    403,
  );
  assert.equal(
    (await request(visitBranchA.branchId, "", inactiveOperatorA.userId)).status,
    403,
  );
  assert.equal(
    (await request(visitBranchA.branchId, "", reviewOnlyStaffA.userId)).status,
    403,
  );
  assert.equal(
    (await request(visitBranchA.branchId, "", queueOperatorB.userId)).status,
    403,
  );
  assert.equal(
    (await request(visitBranchA.branchId, "", crossBusinessOwnerUserId)).status,
    403,
  );
  assert.equal(
    (await request(randomUUID(), "", ownerUserId)).status,
    404,
  );
});

test("allows owner, branch manager, and queue operator with default operational statuses, APPOINTMENT_SERVICE metadata, and zero PII/secret leaks", async () => {
  for (const actorUserId of [
    ownerUserId,
    branchManagerA.userId,
    queueOperatorA.userId,
  ]) {
    const res = await request(visitBranchA.branchId, "?limit=50", actorUserId);
    assert.equal(res.status, 200);
    const { data } = await res.json();
    // Default statuses: IN_SERVICE(1) + READY_FOR_SERVICE(2) + CALLED(1) + WAITING(3) = 7
    assert.equal(data.items.length, 7);
    assert.equal(data.pagination.total, 7);
    assert.deepEqual(
      data.items.map((item: { status: string }) => item.status),
      [
        "IN_SERVICE",
        "READY_FOR_SERVICE",
        "READY_FOR_SERVICE",
        "CALLED",
        "WAITING",
        "WAITING",
        "WAITING",
      ],
    );

    const serialized = JSON.stringify(data);
    assert.equal(serialized.includes("other-biz-secret"), false);
    assert.equal(serialized.includes("PRIVATE_NOTE_MUST_NOT_LEAK"), false);
    assert.equal(serialized.includes("SECRET_IDEM_KEY"), false);
    assert.equal(serialized.includes("SECRET_HASH"), false);
    assert.equal("phone" in data.items[0].customer, false);
    assert.ok(data.items[0].customer.fullName);

    const aptEntry = data.items.find(
      (i: { entryType: string }) => i.entryType === "APPOINTMENT_SERVICE",
    );
    assert.ok(aptEntry);
    assert.equal(aptEntry.appointment.bookingNumber, "APT-DISC-101");
  }
});

test("restricts SERVICE_STAFF to assigned operational entries only", async () => {
  const defaultRes = await request(
    visitBranchA.branchId,
    "?limit=50",
    serviceStaffA1.userId,
  );
  assert.equal(defaultRes.status, 200);
  const { data: defaultData } = await defaultRes.json();
  // Default operational entries + safe lane filter options (without config secrets)
  assert.equal(defaultData.items.length, 2);
  for (const item of defaultData.items) {
    assert.equal(item.assignedStaff?.id, serviceStaffA1.branchStaffId);
  }
  assert.deepEqual(defaultData.lanes, [
    {
      id: visitBranchA.laneId,
      name: `${prefix}-alpha-lane`,
      kind: "VISIT",
    },
  ]);
  const staffPayloadJson = JSON.stringify(defaultData);
  assert.equal(staffPayloadJson.includes("closingTime"), false);
  assert.equal("capacity" in defaultData.lanes[0], false);
  assert.equal("tokenPrefix" in defaultData.lanes[0], false);

  // SERVICE_STAFF filtering by branch laneId keeps assigned-only restriction intact
  const staffLaneFiltered = await request(
    visitBranchA.branchId,
    `?laneId=${visitBranchA.laneId}`,
    serviceStaffA1.userId,
  );
  assert.equal(staffLaneFiltered.status, 200);
  const staffLaneData = (await staffLaneFiltered.json()).data;
  assert.equal(staffLaneData.items.length, 2);
  for (const item of staffLaneData.items) {
    assert.equal(item.assignedStaff?.id, serviceStaffA1.branchStaffId);
  }

  // SERVICE_STAFF cannot filter using another branch's laneId
  const staffCrossBranchLane = await request(
    visitBranchA.branchId,
    `?laneId=${taskBranchB.laneA.laneId}`,
    serviceStaffA1.userId,
  );
  assert.equal(staffCrossBranchLane.status, 404);

  // Requesting PENDING_APPROVAL yields empty for pure SERVICE_STAFF
  const pendingAttempt = await request(
    visitBranchA.branchId,
    "?status=PENDING_APPROVAL",
    serviceStaffA1.userId,
  );
  assert.equal(pendingAttempt.status, 200);
  assert.equal((await pendingAttempt.json()).data.items.length, 0);

  // Staff1 can see their own COMPLETED entry when terminal filter supplied
  const terminalRes = await request(
    visitBranchA.branchId,
    "?status=COMPLETED",
    serviceStaffA1.userId,
  );
  assert.equal(terminalRes.status, 200);
  const { data: terminalData } = await terminalRes.json();
  assert.equal(terminalData.items.length, 1);
  assert.equal(terminalData.items[0].assignedStaff?.id, serviceStaffA1.branchStaffId);
});

test("supports status filtering, FIFO WAITING ordering, deterministic tie-breakers, terminal statuses, pagination, and validation", async () => {
  // Invalid queries
  assert.equal(
    (await request(visitBranchA.branchId, "?limit=51", ownerUserId)).status,
    400,
  );
  assert.equal(
    (await request(visitBranchA.branchId, "?page=0", ownerUserId)).status,
    400,
  );
  assert.equal(
    (await request(visitBranchA.branchId, "?status=INVALID", ownerUserId))
      .status,
    400,
  );
  assert.equal(
    (await request(visitBranchA.branchId, "?laneId=not-a-uuid", ownerUserId))
      .status,
    400,
  );
  assert.equal(
    (await request(visitBranchA.branchId, "?unknown=1", ownerUserId)).status,
    400,
  );

  // Pending entries stable ID tie-breaker on identical createdAt
  const pendingRes = await request(
    visitBranchA.branchId,
    "?status=PENDING_APPROVAL",
    queueOperatorA.userId,
  );
  assert.equal(pendingRes.status, 200);
  const { data: pendingData } = await pendingRes.json();
  assert.deepEqual(
    pendingData.items.map((item: { id: string }) => item.id),
    [
      "00000000-0000-4000-8000-000000000101",
      "00000000-0000-4000-8000-000000000102",
    ],
  );

  // WAITING FIFO ordering: pos 2, pos 3 (skipped), pos 4 (appointment)
  const waitingRes = await request(
    visitBranchA.branchId,
    "?status=WAITING",
    queueOperatorA.userId,
  );
  const { data: waitingData } = await waitingRes.json();
  assert.deepEqual(
    waitingData.items.map((item: { id: string }) => item.id),
    [
      "00000000-0000-4000-8000-000000000201",
      "00000000-0000-4000-8000-000000000202",
      "00000000-0000-4000-8000-000000000203",
    ],
  );
  assert.equal(waitingData.items[1].skipCount, 1);

  // Terminal multi-status filter (reverse chronological completion)
  const terminalRes = await request(
    visitBranchA.branchId,
    "?status=COMPLETED,CANCELLED,DECLINED,NO_SHOW",
    ownerUserId,
  );
  const { data: terminalData } = await terminalRes.json();
  assert.deepEqual(
    terminalData.items.map((item: { status: string }) => item.status),
    ["NO_SHOW", "DECLINED", "CANCELLED", "COMPLETED"],
  );
  assert.equal(terminalData.items[1].reasons.declineReason, "Over capacity");
  assert.equal(terminalData.items[2].reasons.cancellationReason, "Left early");

  // Pagination across default active entries (total 7)
  const page1 = await request(
    visitBranchA.branchId,
    "?page=1&limit=2",
    ownerUserId,
  );
  const { data: p1 } = await page1.json();
  assert.equal(p1.items.length, 2);
  assert.equal(p1.pagination.total, 7);
  assert.equal(p1.pagination.totalPages, 4);
  assert.equal(p1.pagination.hasNext, true);

  const page4 = await request(
    visitBranchA.branchId,
    "?page=4&limit=2",
    ownerUserId,
  );
  const { data: p4 } = await page4.json();
  assert.equal(p4.items.length, 1);
  assert.equal(p4.pagination.hasNext, false);
});

test("supports TASK lane filtering, rejects cross-branch laneId, and handles empty queue branch", async () => {
  const allTask = await request(taskBranchB.branchId, "", queueOperatorB.userId);
  assert.equal(allTask.status, 200);
  const { data: allTaskData } = await allTask.json();
  assert.equal(allTaskData.items.length, 2);

  const laneARes = await request(
    taskBranchB.branchId,
    `?laneId=${taskBranchB.laneA.laneId}`,
    queueOperatorB.userId,
  );
  assert.equal(laneARes.status, 200);
  const { data: laneAData } = await laneARes.json();
  assert.equal(laneAData.items.length, 1);
  assert.equal(laneAData.items[0].lane.id, taskBranchB.laneA.laneId);
  assert.equal(laneAData.items[0].lane.kind, "TASK");
  assert.equal(laneAData.items[0].entryType, "CUSTOMER_TASK");
  assert.equal(laneAData.items[0].token.display, "A-001");

  // Cross-branch lane filter rejected cleanly
  const wrongLane = await request(
    taskBranchB.branchId,
    `?laneId=${visitBranchA.laneId}`,
    queueOperatorB.userId,
  );
  assert.equal(wrongLane.status, 404);

  // Empty branch
  const emptyRes = await request(visitBranchEmpty.branchId, "", ownerUserId);
  assert.equal(emptyRes.status, 200);
  assert.deepEqual((await emptyRes.json()).data, {
    items: [],
    lanes: [
      {
        id: visitBranchEmpty.laneId,
        name: `${prefix}-empty-lane`,
        kind: "VISIT",
      },
    ],
    pagination: {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
      hasNext: false,
    },
  });
});
