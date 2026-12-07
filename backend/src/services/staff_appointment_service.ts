import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  ensureActiveBranch,
  resolveBranchAppointmentTimezone,
} from "./appointment_configuration_service.js";
import { acquireBranchAppointmentLock } from "./appointment_scheduling_service.js";
import {
  notifyAppointmentCancelled,
  notifyAppointmentCompleted,
  notifyAppointmentNoShow,
} from "./notification_events.js";
import type { QueueOperationActor } from "./queue_lifecycle_helpers.js";
import type { ListBranchAppointmentsQuery } from "../validators/staff_appointment_validator.js";

export type StaffAppointmentFailure =
  | "BRANCH_NOT_FOUND"
  | "APPOINTMENT_NOT_FOUND"
  | "INVALID_APPOINTMENT_STATUS"
  | "APPOINTMENT_ALREADY_CHECKED_IN"
  | "APPOINTMENT_NO_SHOW_TOO_EARLY";

const staffAppointmentSelect = {
  id: true,
  branchId: true,
  bookingNumber: true,
  status: true,
  scheduledStart: true,
  scheduledEnd: true,
  totalPrice: true,
  totalDurationMinutes: true,
  cancellationReason: true,
  cancellationNotes: true,
  cancelledAt: true,
  checkedInAt: true,
  createdAt: true,
  updatedAt: true,
  user: {
    select: {
      id: true,
      fullName: true,
      phone: true,
    },
  },
  branch: {
    select: {
      id: true,
      name: true,
      appointmentConfiguration: {
        select: {
          timezone: true,
        },
      },
    },
  },
  appointmentServices: {
    orderBy: [{ serviceOrder: "asc" }, { id: "asc" }],
    select: {
      id: true,
      branchServiceId: true,
      serviceNameSnapshot: true,
      price: true,
      durationMinutes: true,
      serviceOrder: true,
      scheduledStart: true,
      scheduledEnd: true,
      isActiveSlot: true,
      branchService: {
        select: {
          service: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
      assignedStaff: {
        select: {
          id: true,
          member: {
            select: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                },
              },
            },
          },
        },
      },
      queueEntry: {
        select: {
          id: true,
          entryType: true,
          status: true,
          queueLaneId: true,
          sessionLaneId: true,
          assignedStaffId: true,
          approvedAt: true,
          serviceStartedAt: true,
          completedAt: true,
          cancelledAt: true,
          noShowAt: true,
          createdAt: true,
          token: {
            select: {
              id: true,
              tokenNumber: true,
              tokenLetter: true,
              tokenDisplay: true,
              status: true,
            },
          },
        },
      },
    },
  },
  appointmentEvents: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      eventType: true,
      previousStatus: true,
      newStatus: true,
      actorType: true,
      actorUserId: true,
      reason: true,
      metadata: true,
      createdAt: true,
    },
  },
} satisfies Prisma.AppointmentSelect;

type StaffAppointmentRecord = Prisma.AppointmentGetPayload<{
  select: typeof staffAppointmentSelect;
}>;

const serializeStaffAppointment = (
  record: StaffAppointmentRecord,
  options: { includeEvents?: boolean } = {},
) => {
  const servicesSumCents = record.appointmentServices.reduce(
    (sum, svc) => sum + Math.round(svc.price.toNumber() * 100),
    0,
  );
  const servicesSumDuration = record.appointmentServices.reduce(
    (sum, svc) => sum + svc.durationMinutes,
    0,
  );
  const storedTotalPrice = record.totalPrice.toNumber();
  const totalPrice =
    storedTotalPrice > 0 || record.appointmentServices.length === 0
      ? storedTotalPrice
      : servicesSumCents / 100;
  const totalDurationMinutes =
    record.totalDurationMinutes > 0 || record.appointmentServices.length === 0
      ? record.totalDurationMinutes
      : servicesSumDuration;

  const base = {
    id: record.id,
    branchId: record.branchId,
    bookingNumber: record.bookingNumber,
    status: record.status,
    scheduledStart: record.scheduledStart,
    scheduledEnd: record.scheduledEnd,
    totalPrice,
    totalDurationMinutes,
    cancellationReason: record.cancellationReason,
    cancellationNotes: record.cancellationNotes,
    cancelledAt: record.cancelledAt,
    checkedInAt: record.checkedInAt,
    timezone: record.branch.appointmentConfiguration?.timezone ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    customer: {
      id: record.user.id,
      fullName: record.user.fullName,
      phone: record.user.phone,
    },
    services: record.appointmentServices.map((svc) => ({
      id: svc.id,
      branchServiceId: svc.branchServiceId,
      serviceId: svc.branchService.service.id,
      name: svc.serviceNameSnapshot || svc.branchService.service.name,
      price: svc.price.toNumber(),
      durationMinutes: svc.durationMinutes,
      serviceOrder: svc.serviceOrder,
      scheduledStart: svc.scheduledStart,
      scheduledEnd: svc.scheduledEnd,
      isActiveSlot: svc.isActiveSlot,
      assignedStaff: svc.assignedStaff
        ? {
            id: svc.assignedStaff.id,
            fullName: svc.assignedStaff.member.user.fullName,
          }
        : null,
      checkedIn: svc.queueEntry !== null,
      checkIn: svc.queueEntry
        ? {
            queueEntryId: svc.queueEntry.id,
            entryType: svc.queueEntry.entryType,
            status: svc.queueEntry.status,
            queueLaneId: svc.queueEntry.queueLaneId,
            sessionLaneId: svc.queueEntry.sessionLaneId,
            assignedStaffId: svc.queueEntry.assignedStaffId,
            checkedInAt:
              svc.queueEntry.approvedAt ?? svc.queueEntry.createdAt,
            serviceStartedAt: svc.queueEntry.serviceStartedAt,
            completedAt: svc.queueEntry.completedAt,
            cancelledAt: svc.queueEntry.cancelledAt,
            noShowAt: svc.queueEntry.noShowAt,
            token: svc.queueEntry.token
              ? {
                  id: svc.queueEntry.token.id,
                  number: svc.queueEntry.token.tokenNumber,
                  prefix: svc.queueEntry.token.tokenLetter,
                  display: svc.queueEntry.token.tokenDisplay,
                  status: svc.queueEntry.token.status,
                }
              : null,
          }
        : null,
    })),
  };

  if (!options.includeEvents) {
    return base;
  }

  return {
    ...base,
    events: record.appointmentEvents.map((event) => ({
      id: event.id,
      eventType: event.eventType,
      previousStatus: event.previousStatus,
      newStatus: event.newStatus,
      actorType: event.actorType,
      actorUserId: event.actorUserId,
      reason: event.reason,
      metadata: event.metadata,
      createdAt: event.createdAt,
    })),
  };
};

export type StaffAppointmentDetail = ReturnType<
  typeof serializeStaffAppointment
>;

type AppointmentPageRow = {
  id: string | null;
  totalCount: bigint;
};

const loadBranchAppointmentDetail = async (
  client: Pick<Prisma.TransactionClient, "appointment">,
  branchId: string,
  appointmentId: string,
  options: { includeEvents?: boolean } = {},
): Promise<StaffAppointmentDetail | null> => {
  const record = await client.appointment.findFirst({
    where: { id: appointmentId, branchId },
    select: staffAppointmentSelect,
  });
  if (!record) return null;
  return serializeStaffAppointment(record, options);
};

/**
 * Lists branch appointments for authorized staff with branch-timezone date filtering,
 * status/staff/service filters, and deterministic pagination without acquiring locks.
 */
export const listBranchAppointments = async (
  branchId: string,
  query: ListBranchAppointmentsQuery,
): Promise<
  | { status: "BRANCH_NOT_FOUND" }
  | {
      status: "OK";
      data: {
        branchId: string;
        timezone: string;
        items: StaffAppointmentDetail[];
        pagination: {
          page: number;
          limit: number;
          total: number;
          totalPages: number;
          hasNext: boolean;
        };
      };
    }
> => {
  const branch = await ensureActiveBranch(prisma, branchId);
  if (!branch) return { status: "BRANCH_NOT_FOUND" };

  const timezone = await resolveBranchAppointmentTimezone(prisma, branchId);
  const startDate = query.date ?? query.fromDate ?? null;
  const endDate = query.date ?? query.toDate ?? null;
  const statusFilter = query.status ?? null;
  const staffIdFilter = query.staffId ?? null;
  const branchServiceIdFilter = query.branchServiceId ?? null;
  const serviceIdFilter = query.serviceId ?? null;
  const offset = (query.page - 1) * query.limit;

  const pageRows = await prisma.$queryRaw<AppointmentPageRow[]>`
    WITH filtered AS (
      SELECT
        appt."id",
        appt."scheduled_start"
      FROM "appointments" AS appt
      WHERE appt."branch_id" = ${branchId}::uuid
        AND (
          ${startDate}::date IS NULL
          OR appt."scheduled_start" >= (
            (${startDate}::date::timestamp) AT TIME ZONE ${timezone}::text AT TIME ZONE 'UTC'
          )
        )
        AND (
          ${endDate}::date IS NULL
          OR appt."scheduled_start" < (
            ((${endDate}::date + 1)::timestamp) AT TIME ZONE ${timezone}::text AT TIME ZONE 'UTC'
          )
        )
        AND (
          ${statusFilter}::text IS NULL
          OR appt."status" = ${statusFilter}::text
        )
        AND (
          ${staffIdFilter}::uuid IS NULL
          OR appt."assigned_staff_id" = ${staffIdFilter}::uuid
          OR EXISTS (
            SELECT 1
            FROM "appointment_services" AS f_svc
            WHERE f_svc."appointment_id" = appt."id"
              AND f_svc."assigned_staff_id" = ${staffIdFilter}::uuid
          )
        )
        AND (
          (${branchServiceIdFilter}::uuid IS NULL AND ${serviceIdFilter}::uuid IS NULL)
          OR EXISTS (
            SELECT 1
            FROM "appointment_services" AS s_svc
            INNER JOIN "branch_services" AS s_bs
              ON s_bs."id" = s_svc."branch_service_id"
            WHERE s_svc."appointment_id" = appt."id"
              AND (
                ${branchServiceIdFilter}::uuid IS NULL
                OR s_svc."branch_service_id" = ${branchServiceIdFilter}::uuid
              )
              AND (
                ${serviceIdFilter}::uuid IS NULL
                OR s_bs."service_id" = ${serviceIdFilter}::uuid
              )
          )
        )
    ),
    totals AS (
      SELECT COUNT(*) AS "totalCount" FROM filtered
    ),
    paged AS (
      SELECT "id", "scheduled_start"
      FROM filtered
      ORDER BY "scheduled_start" ASC, "id" ASC
      LIMIT ${query.limit}::int
      OFFSET ${offset}::int
    )
    SELECT totals."totalCount", paged."id"
    FROM totals
    LEFT JOIN paged ON TRUE
    ORDER BY paged."scheduled_start" ASC NULLS LAST, paged."id" ASC NULLS LAST
  `;

  const total = Number(pageRows[0]?.totalCount ?? 0n);
  const totalPages = Math.ceil(total / query.limit);
  const hasNext = query.page < totalPages;
  const orderedIds = pageRows
    .map((row) => row.id)
    .filter((id): id is string => id !== null);

  if (orderedIds.length === 0) {
    return {
      status: "OK",
      data: {
        branchId,
        timezone,
        items: [],
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages,
          hasNext,
        },
      },
    };
  }

  const records = await prisma.appointment.findMany({
    where: {
      branchId,
      id: { in: orderedIds },
    },
    select: staffAppointmentSelect,
  });
  const byId = new Map(
    records.map((record) => [
      record.id,
      serializeStaffAppointment(record, { includeEvents: false }),
    ]),
  );
  const items = orderedIds
    .map((id) => byId.get(id))
    .filter((item): item is StaffAppointmentDetail => item !== undefined);

  return {
    status: "OK",
    data: {
      branchId,
      timezone,
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasNext,
      },
    },
  };
};

/** Retrieves branch-scoped appointment details including services, assigned staff, queue check-in state, and events. */
export const getBranchAppointmentDetail = async (
  branchId: string,
  appointmentId: string,
): Promise<
  | { status: "BRANCH_NOT_FOUND" | "APPOINTMENT_NOT_FOUND" }
  | { status: "OK"; data: StaffAppointmentDetail }
> => {
  const branch = await ensureActiveBranch(prisma, branchId);
  if (!branch) return { status: "BRANCH_NOT_FOUND" };

  const detail = await loadBranchAppointmentDetail(
    prisma,
    branchId,
    appointmentId,
    { includeEvents: true },
  );
  if (!detail) return { status: "APPOINTMENT_NOT_FOUND" };

  return { status: "OK", data: detail };
};

type TransitionSpec = {
  targetStatus: "cancelled" | "completed" | "no_show";
  eventType: "CANCELLED" | "COMPLETED" | "NO_SHOW";
  rejectIfCheckedIn: boolean;
  enforceNoShowEligibilityWindow: boolean;
  reason: string | null;
  notes: string | null;
};

const transitionStaffAppointment = async (
  branchId: string,
  appointmentId: string,
  actor: QueueOperationActor,
  spec: TransitionSpec,
): Promise<
  | { status: "OK"; data: StaffAppointmentDetail }
  | { status: StaffAppointmentFailure }
> =>
  prisma.$transaction(async (transaction) => {
    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const ref = await transaction.appointment.findFirst({
      where: { id: appointmentId, branchId },
      select: { id: true, branchId: true },
    });
    if (!ref) return { status: "APPOINTMENT_NOT_FOUND" };

    await acquireBranchAppointmentLock(transaction, ref.branchId);

    const lockedRows = await transaction.$queryRaw<
      Array<{
        id: string;
        status: string;
        cancelled_at: Date | null;
        scheduled_start: Date;
      }>
    >`
      SELECT "id", "status", "cancelled_at", "scheduled_start"
      FROM "appointments"
      WHERE "id" = ${appointmentId}::uuid
        AND "branch_id" = ${branchId}::uuid
      FOR UPDATE
    `;
    const appt = lockedRows[0];
    if (!appt) return { status: "APPOINTMENT_NOT_FOUND" };

    // Lock child appointment_services rows in canonical order (matching check-in & customer cancel)
    // before checking queue_entries so concurrent check-in/transition cannot race.
    const lockedServiceRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "appointment_services"
      WHERE "appointment_id" = ${appointmentId}::uuid
      ORDER BY "service_order" ASC, "id" ASC
      FOR UPDATE
    `;
    const serviceIds = lockedServiceRows.map((row) => row.id);

    if (appt.status !== "confirmed" || appt.cancelled_at !== null) {
      return { status: "INVALID_APPOINTMENT_STATUS" };
    }

    if (spec.rejectIfCheckedIn && serviceIds.length > 0) {
      const checkedInRows = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "queue_entries"
        WHERE "appointment_service_id" = ANY(${serviceIds}::uuid[])
        LIMIT 1
      `;
      if (checkedInRows.length > 0) {
        return { status: "APPOINTMENT_ALREADY_CHECKED_IN" };
      }
    }

    let lateGraceMinutes = 0;
    if (spec.enforceNoShowEligibilityWindow) {
      const queueConfig = await transaction.queueBranchConfiguration.findUnique({
        where: { branchId },
        select: { appointmentLateGraceMinutes: true },
      });
      lateGraceMinutes = Math.max(
        0,
        queueConfig?.appointmentLateGraceMinutes ?? 0,
      );
    }

    const clockRows = await transaction.$queryRaw<
      Array<{ utc_now: Date; too_early_for_no_show: boolean }>
    >`
      SELECT
        (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now,
        (
          clock_timestamp() <=
          ((${appt.scheduled_start}::timestamp AT TIME ZONE 'UTC') +
            make_interval(mins => ${lateGraceMinutes}::int))
        ) AS too_early_for_no_show
    `;
    const clock = clockRows[0];

    if (spec.enforceNoShowEligibilityWindow && clock.too_early_for_no_show) {
      return { status: "APPOINTMENT_NO_SHOW_TOO_EARLY" };
    }

    await transaction.appointment.update({
      where: { id: appointmentId },
      data: {
        status: spec.targetStatus,
        ...(spec.targetStatus === "cancelled"
          ? {
              cancelledAt: clock.utc_now,
              cancellationReason: spec.reason,
              cancellationNotes: spec.notes,
            }
          : {}),
      },
    });

    await transaction.appointmentEvent.create({
      data: {
        appointmentId,
        eventType: spec.eventType,
        previousStatus: "confirmed",
        newStatus: spec.targetStatus,
        actorType: actor.isOwner ? "BUSINESS_OWNER" : "BRANCH_STAFF",
        actorUserId: actor.userId,
        reason: spec.reason,
        metadata: {
          source: "STAFF_APPOINTMENT_MANAGEMENT",
          ...(actor.branchStaffId ? { actorStaffId: actor.branchStaffId } : {}),
          ...(spec.notes ? { notes: spec.notes } : {}),
        },
      },
    });

    const updated = await loadBranchAppointmentDetail(
      transaction,
      branchId,
      appointmentId,
      { includeEvents: true },
    );
    if (!updated) return { status: "APPOINTMENT_NOT_FOUND" };

    if (spec.targetStatus === "cancelled") {
      await notifyAppointmentCancelled(transaction, {
        userId: updated.customer.id,
        branchId,
        appointmentId,
        bookingNumber: updated.bookingNumber,
        reason: spec.reason,
      });
    } else if (spec.targetStatus === "completed") {
      await notifyAppointmentCompleted(transaction, {
        userId: updated.customer.id,
        branchId,
        appointmentId,
        bookingNumber: updated.bookingNumber,
      });
    } else if (spec.targetStatus === "no_show") {
      await notifyAppointmentNoShow(transaction, {
        userId: updated.customer.id,
        branchId,
        appointmentId,
        bookingNumber: updated.bookingNumber,
      });
    }

    return { status: "OK", data: updated };
  });

/** Cancels a confirmed appointment as authorized staff (requiring a reason and rejecting if checked in), without mutating queue entries. */
export const cancelBranchAppointmentByStaff = async (
  branchId: string,
  appointmentId: string,
  actor: QueueOperationActor,
  input: { reason: string; notes?: string },
) =>
  transitionStaffAppointment(branchId, appointmentId, actor, {
    targetStatus: "cancelled",
    eventType: "CANCELLED",
    rejectIfCheckedIn: true,
    enforceNoShowEligibilityWindow: false,
    reason: input.reason,
    notes: input.notes ?? null,
  });

/** Marks a confirmed appointment as completed as authorized staff without mutating independent queue entry lifecycles. */
export const completeBranchAppointmentByStaff = async (
  branchId: string,
  appointmentId: string,
  actor: QueueOperationActor,
  input: { reason?: string; notes?: string } = {},
) =>
  transitionStaffAppointment(branchId, appointmentId, actor, {
    targetStatus: "completed",
    eventType: "COMPLETED",
    rejectIfCheckedIn: false,
    enforceNoShowEligibilityWindow: false,
    reason: input.reason ?? null,
    notes: input.notes ?? null,
  });

/** Marks a confirmed appointment as no_show as authorized staff after grace window elapses and only when no service was checked in. */
export const markBranchAppointmentNoShowByStaff = async (
  branchId: string,
  appointmentId: string,
  actor: QueueOperationActor,
  input: { reason?: string; notes?: string } = {},
) =>
  transitionStaffAppointment(branchId, appointmentId, actor, {
    targetStatus: "no_show",
    eventType: "NO_SHOW",
    rejectIfCheckedIn: true,
    enforceNoShowEligibilityWindow: true,
    reason: input.reason ?? null,
    notes: input.notes ?? null,
  });
