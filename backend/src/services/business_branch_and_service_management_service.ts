import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import {
  BusinessVerificationStatus,
  QueueEntryStatus,
  QueueStaffRole,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { acquireBranchAppointmentLock } from "./appointment_scheduling_service.js";
import {
  acquireBusinessLock,
  recordBusinessManagementEvent,
  type BusinessAuditActor,
} from "./business_authorization_service.js";
import { acquireBranchQueueLock, activeSessionStatuses } from "./queue_lifecycle_helpers.js";
import type { PaginationQuery } from "../validators/discovery_validator.js";
import type {
  AssignBranchServiceBody,
  CreateBranchBody,
  CreateServiceBody,
  UpdateBranchBody,
  UpdateBranchServiceBody,
  UpdateServiceBody,
} from "../validators/business_management_validator.js";

const ACTIVE_QUEUE_ENTRY_STATUSES: QueueEntryStatus[] = [
  QueueEntryStatus.PENDING_APPROVAL,
  QueueEntryStatus.WAITING,
  QueueEntryStatus.CALLED,
  QueueEntryStatus.READY_FOR_SERVICE,
  QueueEntryStatus.IN_SERVICE,
];

const normalizeName = (value: string): string =>
  value.trim().replace(/\s+/g, " ").toLowerCase();

const branchDetailSelect = {
  id: true,
  businessId: true,
  name: true,
  address: true,
  city: true,
  latitude: true,
  longitude: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  queueConfiguration: {
    select: { operatingModel: true, timezone: true },
  },
  appointmentConfiguration: {
    select: { acceptsAppointments: true, timezone: true },
  },
} satisfies Prisma.BranchSelect;

type BranchDetailRecord = Prisma.BranchGetPayload<{
  select: typeof branchDetailSelect;
}>;

const serializeManagedBranch = (branch: BranchDetailRecord) => ({
  id: branch.id,
  businessId: branch.businessId,
  name: branch.name,
  address: branch.address,
  city: branch.city,
  latitude: branch.latitude.toNumber(),
  longitude: branch.longitude.toNumber(),
  phone: branch.phone,
  isActive: branch.isActive,
  queueConfiguration: branch.queueConfiguration,
  appointmentConfiguration: branch.appointmentConfiguration,
  createdAt: branch.createdAt,
  updatedAt: branch.updatedAt,
});

const serializeBranchService = (row: {
  id: string;
  branchId: string;
  serviceId: string;
  price: { toNumber(): number };
  durationMinutes: number;
  queueEnabled: boolean;
  appointmentEnabled: boolean;
  isActive: boolean;
  service: {
    id: string;
    name: string;
    description: string | null;
  };
}) => ({
  id: row.id,
  branchServiceId: row.id,
  serviceId: row.serviceId,
  branchId: row.branchId,
  name: row.service.name,
  description: row.service.description,
  price: row.price.toNumber(),
  durationMinutes: row.durationMinutes,
  queueEnabled: row.queueEnabled,
  appointmentEnabled: row.appointmentEnabled,
  isActive: row.isActive,
});

export const createBranch = async (
  userId: string,
  businessId: string,
  input: CreateBranchBody,
): Promise<
  | { status: "OK"; branch: ReturnType<typeof serializeManagedBranch> }
  | {
      status:
        | "BUSINESS_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "DUPLICATE_BRANCH_NAME";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const business = await transaction.business.findUnique({
      where: { id: businessId },
      select: { id: true, verificationStatus: true },
    });
    if (!business) return { status: "BUSINESS_NOT_FOUND" };
    if (business.verificationStatus === BusinessVerificationStatus.SUSPENDED) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    const existingBranches = await transaction.branch.findMany({
      where: { businessId },
      select: { name: true },
    });
    const normalizedBranchName = normalizeName(input.name);
    if (
      existingBranches.some((b) => normalizeName(b.name) === normalizedBranchName)
    ) {
      return { status: "DUPLICATE_BRANCH_NAME" };
    }

    const created = await transaction.branch.create({
      data: {
        id: randomUUID(),
        businessId,
        name: input.name.trim(),
        address: input.address.trim(),
        city: input.city ?? null,
        latitude: input.latitude,
        longitude: input.longitude,
        phone: input.phone ?? null,
        isActive: true,
      },
      select: branchDetailSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId: created.id,
      entityType: "BRANCH",
      entityId: created.id,
      action: "BRANCH_CREATED",
      actor: { userId, branchStaffId: null, isOwner: true },
      newState: {
        name: created.name,
        address: created.address,
        city: created.city,
        latitude: created.latitude.toNumber(),
        longitude: created.longitude.toNumber(),
        isActive: created.isActive,
      },
    });

    return {
      status: "OK",
      branch: serializeManagedBranch(created),
    };
  });

export const listManagedBusinessBranches = async (
  userId: string,
  businessId: string,
  pagination: PaginationQuery,
): Promise<
  | {
      status: "OK";
      data: {
        items: Array<ReturnType<typeof serializeManagedBranch>>;
        pagination: {
          page: number;
          limit: number;
          total: number;
          totalPages: number;
          hasNext: boolean;
        };
      };
    }
  | { status: "BUSINESS_NOT_FOUND" | "INSUFFICIENT_PERMISSION" }
> => {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { id: true },
  });
  if (!business) return { status: "BUSINESS_NOT_FOUND" };

  const ownership = await prisma.businessOwnership.findUnique({
    where: { businessId_userId: { businessId, userId } },
    select: { businessId: true },
  });

  let where: Prisma.BranchWhereInput;
  if (ownership) {
    where = { businessId };
  } else {
    const managedStaff = await prisma.branchStaff.findMany({
      where: {
        status: "active",
        branch: { businessId },
        member: { is: { userId, businessId } },
        queueRoles: {
          some: { role: QueueStaffRole.BRANCH_MANAGER, revokedAt: null },
        },
      },
      select: { branchId: true },
    });
    if (managedStaff.length === 0) {
      return { status: "INSUFFICIENT_PERMISSION" };
    }
    where = {
      businessId,
      id: { in: managedStaff.map((s) => s.branchId) },
    };
  }

  const [total, branches] = await Promise.all([
    prisma.branch.count({ where }),
    prisma.branch.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: [{ createdAt: "asc" }, { name: "asc" }],
      select: branchDetailSelect,
    }),
  ]);

  const totalPages = Math.ceil(total / pagination.limit);
  return {
    status: "OK",
    data: {
      items: branches.map(serializeManagedBranch),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages,
        hasNext: pagination.page < totalPages,
      },
    },
  };
};

export const getManagedBranchDetails = async (
  businessId: string,
  branchId: string,
) => {
  const branch = await prisma.branch.findFirst({
    where: { id: branchId, businessId },
    select: branchDetailSelect,
  });
  return branch ? serializeManagedBranch(branch) : null;
};

export const updateManagedBranch = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  input: UpdateBranchBody,
): Promise<
  | { status: "OK"; branch: ReturnType<typeof serializeManagedBranch> }
  | {
      status:
        | "BRANCH_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "DUPLICATE_BRANCH_NAME";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const existing = await transaction.branch.findFirst({
      where: { id: branchId, businessId },
      select: {
        ...branchDetailSelect,
        business: { select: { verificationStatus: true } },
      },
    });
    if (!existing) return { status: "BRANCH_NOT_FOUND" };
    if (
      existing.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    if (input.name !== undefined) {
      const normalized = normalizeName(input.name);
      const siblings = await transaction.branch.findMany({
        where: { businessId, id: { not: branchId } },
        select: { name: true },
      });
      if (siblings.some((s) => normalizeName(s.name) === normalized)) {
        return { status: "DUPLICATE_BRANCH_NAME" };
      }
    }

    // Strictly updates Branch columns only; queue/appointment configs, hours, and closures stay intact.
    const updated = await transaction.branch.update({
      where: { id: branchId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.address !== undefined
          ? { address: input.address.trim() }
          : {}),
        ...(input.city !== undefined ? { city: input.city } : {}),
        ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
        ...(input.longitude !== undefined
          ? { longitude: input.longitude }
          : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
      },
      select: branchDetailSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "BRANCH",
      entityId: branchId,
      action: "BRANCH_UPDATED",
      actor,
      previousState: {
        name: existing.name,
        address: existing.address,
        city: existing.city,
        latitude: existing.latitude.toNumber(),
        longitude: existing.longitude.toNumber(),
        phone: existing.phone,
      },
      newState: {
        name: updated.name,
        address: updated.address,
        city: updated.city,
        latitude: updated.latitude.toNumber(),
        longitude: updated.longitude.toNumber(),
        phone: updated.phone,
      },
    });

    return { status: "OK", branch: serializeManagedBranch(updated) };
  });

export const updateManagedBranchStatus = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  input: { isActive: boolean; reason?: string | null },
): Promise<
  | { status: "OK"; branch: ReturnType<typeof serializeManagedBranch> }
  | {
      status:
        | "BRANCH_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "BRANCH_HAS_ACTIVE_QUEUE_SESSION"
        | "BRANCH_HAS_ACTIVE_QUEUE_ENTRIES"
        | "BRANCH_HAS_ACTIVE_APPOINTMENTS";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);
    await acquireBranchAppointmentLock(transaction, branchId);

    const existing = await transaction.branch.findFirst({
      where: { id: branchId, businessId },
      select: {
        ...branchDetailSelect,
        business: { select: { verificationStatus: true } },
      },
    });
    if (!existing) return { status: "BRANCH_NOT_FOUND" };
    if (
      existing.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    if (!input.isActive && existing.isActive) {
      const [activeSession, activeQueueEntry, futureAppointment] =
        await Promise.all([
          transaction.queueSession.findFirst({
            where: { branchId, status: { in: [...activeSessionStatuses] } },
            select: { id: true },
          }),
          transaction.queueEntry.findFirst({
            where: { branchId, status: { in: ACTIVE_QUEUE_ENTRY_STATUSES } },
            select: { id: true },
          }),
          transaction.appointment.findFirst({
            where: {
              branchId,
              status: "confirmed",
              scheduledEnd: { gt: new Date() },
            },
            select: { id: true },
          }),
        ]);

      if (activeSession) return { status: "BRANCH_HAS_ACTIVE_QUEUE_SESSION" };
      if (activeQueueEntry) return { status: "BRANCH_HAS_ACTIVE_QUEUE_ENTRIES" };
      if (futureAppointment) return { status: "BRANCH_HAS_ACTIVE_APPOINTMENTS" };
    }

    const updated = await transaction.branch.update({
      where: { id: branchId },
      data: { isActive: input.isActive },
      select: branchDetailSelect,
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "BRANCH",
      entityId: branchId,
      action: input.isActive ? "BRANCH_ACTIVATED" : "BRANCH_DEACTIVATED",
      actor,
      reason: input.reason ?? null,
      previousState: { isActive: existing.isActive },
      newState: { isActive: updated.isActive },
    });

    return { status: "OK", branch: serializeManagedBranch(updated) };
  });

export const listBusinessCatalogServices = async (
  businessId: string,
  pagination: PaginationQuery,
) => {
  const where = { businessId };
  const [total, rows] = await Promise.all([
    prisma.service.count({ where }),
    prisma.service.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        businessId: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { branchServices: true } },
      },
    }),
  ]);

  const totalPages = Math.ceil(total / pagination.limit);
  return {
    items: rows.map((row) => ({
      id: row.id,
      serviceId: row.id,
      businessId: row.businessId,
      name: row.name,
      description: row.description,
      assignedBranchCount: row._count.branchServices,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages,
      hasNext: pagination.page < totalPages,
    },
  };
};

export const createBusinessCatalogService = async (
  userId: string,
  businessId: string,
  input: CreateServiceBody,
): Promise<
  | {
      status: "OK";
      service: {
        id: string;
        serviceId: string;
        businessId: string;
        name: string;
        description: string | null;
        createdAt: Date;
        updatedAt: Date;
      };
    }
  | {
      status:
        | "BUSINESS_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "DUPLICATE_SERVICE_NAME";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const business = await transaction.business.findUnique({
      where: { id: businessId },
      select: { id: true, verificationStatus: true },
    });
    if (!business) return { status: "BUSINESS_NOT_FOUND" };
    if (business.verificationStatus === BusinessVerificationStatus.SUSPENDED) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    const existingServices = await transaction.service.findMany({
      where: { businessId },
      select: { name: true },
    });
    const normalized = normalizeName(input.name);
    if (existingServices.some((s) => normalizeName(s.name) === normalized)) {
      return { status: "DUPLICATE_SERVICE_NAME" };
    }

    const created = await transaction.service.create({
      data: {
        id: randomUUID(),
        businessId,
        name: input.name.trim(),
        description: input.description ?? null,
      },
      select: {
        id: true,
        businessId: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      entityType: "SERVICE",
      entityId: created.id,
      action: "SERVICE_CREATED",
      actor: { userId, branchStaffId: null, isOwner: true },
      newState: {
        serviceId: created.id,
        name: created.name,
        description: created.description,
      },
    });

    return {
      status: "OK",
      service: {
        ...created,
        serviceId: created.id,
      },
    };
  });

export const updateBusinessCatalogService = async (
  userId: string,
  businessId: string,
  serviceId: string,
  input: UpdateServiceBody,
): Promise<
  | {
      status: "OK";
      service: {
        id: string;
        serviceId: string;
        businessId: string;
        name: string;
        description: string | null;
        createdAt: Date;
        updatedAt: Date;
      };
    }
  | {
      status:
        | "SERVICE_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "DUPLICATE_SERVICE_NAME";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBusinessLock(transaction, businessId);

    const existing = await transaction.service.findFirst({
      where: { id: serviceId, businessId },
      select: {
        id: true,
        businessId: true,
        name: true,
        description: true,
        business: { select: { verificationStatus: true } },
      },
    });
    if (!existing) return { status: "SERVICE_NOT_FOUND" };
    if (
      existing.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    if (input.name !== undefined) {
      const normalized = normalizeName(input.name);
      const siblings = await transaction.service.findMany({
        where: { businessId, id: { not: serviceId } },
        select: { name: true },
      });
      if (siblings.some((s) => normalizeName(s.name) === normalized)) {
        return { status: "DUPLICATE_SERVICE_NAME" };
      }
    }

    // Updating catalog Service never alters historical queue_entry_services or appointment_services snapshots.
    const updated = await transaction.service.update({
      where: { id: serviceId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
      },
      select: {
        id: true,
        businessId: true,
        name: true,
        description: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      entityType: "SERVICE",
      entityId: serviceId,
      action: "SERVICE_UPDATED",
      actor: { userId, branchStaffId: null, isOwner: true },
      previousState: { name: existing.name, description: existing.description },
      newState: { name: updated.name, description: updated.description },
    });

    return {
      status: "OK",
      service: { ...updated, serviceId: updated.id },
    };
  });

export const listManagedBranchServices = async (
  businessId: string,
  branchId: string,
  pagination: PaginationQuery,
) => {
  const where: Prisma.BranchServiceWhereInput = {
    branchId,
    branch: { businessId },
    service: { businessId },
  };
  const [total, rows] = await Promise.all([
    prisma.branchService.count({ where }),
    prisma.branchService.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: [{ service: { name: "asc" } }, { id: "asc" }],
      select: {
        id: true,
        branchId: true,
        serviceId: true,
        price: true,
        durationMinutes: true,
        queueEnabled: true,
        appointmentEnabled: true,
        isActive: true,
        service: {
          select: { id: true, name: true, description: true },
        },
      },
    }),
  ]);

  const totalPages = Math.ceil(total / pagination.limit);
  return {
    items: rows.map(serializeBranchService),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages,
      hasNext: pagination.page < totalPages,
    },
  };
};

export const assignServiceToBranch = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  input: AssignBranchServiceBody,
): Promise<
  | { status: "OK"; branchService: ReturnType<typeof serializeBranchService> }
  | {
      status:
        | "BRANCH_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "SERVICE_NOT_FOUND"
        | "BRANCH_SERVICE_ALREADY_EXISTS";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

    const branch = await transaction.branch.findFirst({
      where: { id: branchId, businessId },
      select: {
        id: true,
        businessId: true,
        business: { select: { verificationStatus: true } },
      },
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };
    if (
      branch.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    // Prevents cross-business service assignment: service MUST belong to same businessId.
    const service = await transaction.service.findFirst({
      where: { id: input.serviceId, businessId },
      select: { id: true, name: true, description: true },
    });
    if (!service) return { status: "SERVICE_NOT_FOUND" };

    const duplicate = await transaction.branchService.findUnique({
      where: {
        branchId_serviceId: { branchId, serviceId: input.serviceId },
      },
      select: { id: true },
    });
    if (duplicate) return { status: "BRANCH_SERVICE_ALREADY_EXISTS" };

    const created = await transaction.branchService.create({
      data: {
        id: randomUUID(),
        branchId,
        serviceId: input.serviceId,
        price: input.price.toFixed(2),
        durationMinutes: input.durationMinutes,
        queueEnabled: input.queueEnabled,
        appointmentEnabled: input.appointmentEnabled,
        isActive: input.isActive,
      },
      select: {
        id: true,
        branchId: true,
        serviceId: true,
        price: true,
        durationMinutes: true,
        queueEnabled: true,
        appointmentEnabled: true,
        isActive: true,
        service: {
          select: { id: true, name: true, description: true },
        },
      },
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "BRANCH_SERVICE",
      entityId: created.id,
      action: "BRANCH_SERVICE_ASSIGNED",
      actor,
      newState: {
        branchServiceId: created.id,
        serviceId: created.serviceId,
        price: created.price.toNumber(),
        durationMinutes: created.durationMinutes,
        queueEnabled: created.queueEnabled,
        appointmentEnabled: created.appointmentEnabled,
        isActive: created.isActive,
      },
    });

    return {
      status: "OK",
      branchService: serializeBranchService(created),
    };
  });

export const updateManagedBranchService = async (
  actor: BusinessAuditActor,
  businessId: string,
  branchId: string,
  branchServiceId: string,
  input: UpdateBranchServiceBody,
): Promise<
  | { status: "OK"; branchService: ReturnType<typeof serializeBranchService> }
  | {
      status:
        | "BRANCH_SERVICE_NOT_FOUND"
        | "BUSINESS_SUSPENDED"
        | "SERVICE_HAS_ACTIVE_QUEUE_WORK"
        | "SERVICE_HAS_ACTIVE_QUEUE_SESSION"
        | "SERVICE_HAS_FUTURE_APPOINTMENTS";
    }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);
    await acquireBranchAppointmentLock(transaction, branchId);

    const existing = await transaction.branchService.findFirst({
      where: {
        id: branchServiceId,
        branchId,
        branch: { businessId },
        service: { businessId },
      },
      select: {
        id: true,
        branchId: true,
        serviceId: true,
        price: true,
        durationMinutes: true,
        queueEnabled: true,
        appointmentEnabled: true,
        isActive: true,
        branch: {
          select: {
            business: { select: { verificationStatus: true } },
          },
        },
      },
    });
    if (!existing) return { status: "BRANCH_SERVICE_NOT_FOUND" };
    if (
      existing.branch.business.verificationStatus ===
      BusinessVerificationStatus.SUSPENDED
    ) {
      return { status: "BUSINESS_SUSPENDED" };
    }

    const disablingOverall =
      input.isActive === false && existing.isActive;
    const disablingQueue =
      (input.queueEnabled === false && existing.queueEnabled) ||
      disablingOverall;
    const disablingAppointments =
      (input.appointmentEnabled === false && existing.appointmentEnabled) ||
      disablingOverall;

    if (disablingQueue) {
      const [activeQueueEntry, activeTaskSessionLane] = await Promise.all([
        transaction.queueEntry.findFirst({
          where: {
            branchId,
            status: { in: ACTIVE_QUEUE_ENTRY_STATUSES },
            services: { some: { branchServiceId } },
          },
          select: { id: true },
        }),
        transaction.queueSessionLane.findFirst({
          where: {
            branchId,
            lane: { branchServiceId, isActive: true },
            session: { status: { in: [...activeSessionStatuses] } },
          },
          select: { id: true },
        }),
      ]);

      if (activeQueueEntry) {
        return { status: "SERVICE_HAS_ACTIVE_QUEUE_WORK" };
      }
      if (activeTaskSessionLane) {
        return { status: "SERVICE_HAS_ACTIVE_QUEUE_SESSION" };
      }
    }

    if (disablingAppointments) {
      const futureAppointment = await transaction.appointmentService.findFirst({
        where: {
          branchServiceId,
          isActiveSlot: true,
          scheduledEnd: { gt: new Date() },
          appointment: { branchId, status: "confirmed" },
        },
        select: { id: true },
      });
      if (futureAppointment) {
        return { status: "SERVICE_HAS_FUTURE_APPOINTMENTS" };
      }
    }

    // Price and duration updates apply only to future requests/bookings; historical snapshots stay unchanged.
    const updated = await transaction.branchService.update({
      where: { id: branchServiceId },
      data: {
        ...(input.price !== undefined ? { price: input.price.toFixed(2) } : {}),
        ...(input.durationMinutes !== undefined
          ? { durationMinutes: input.durationMinutes }
          : {}),
        ...(input.queueEnabled !== undefined
          ? { queueEnabled: input.queueEnabled }
          : {}),
        ...(input.appointmentEnabled !== undefined
          ? { appointmentEnabled: input.appointmentEnabled }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: {
        id: true,
        branchId: true,
        serviceId: true,
        price: true,
        durationMinutes: true,
        queueEnabled: true,
        appointmentEnabled: true,
        isActive: true,
        service: {
          select: { id: true, name: true, description: true },
        },
      },
    });

    await recordBusinessManagementEvent(transaction, {
      businessId,
      branchId,
      entityType: "BRANCH_SERVICE",
      entityId: branchServiceId,
      action: "BRANCH_SERVICE_UPDATED",
      actor,
      reason: input.reason ?? null,
      previousState: {
        price: existing.price.toNumber(),
        durationMinutes: existing.durationMinutes,
        queueEnabled: existing.queueEnabled,
        appointmentEnabled: existing.appointmentEnabled,
        isActive: existing.isActive,
      },
      newState: {
        price: updated.price.toNumber(),
        durationMinutes: updated.durationMinutes,
        queueEnabled: updated.queueEnabled,
        appointmentEnabled: updated.appointmentEnabled,
        isActive: updated.isActive,
      },
    });

    return {
      status: "OK",
      branchService: serializeBranchService(updated),
    };
  });
