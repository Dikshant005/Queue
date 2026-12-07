import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  acquireBranchAppointmentLock,
  centsToDecimalString,
  loadBranchAppointmentContext,
  resolveAppointmentBranchServices,
  validateAndAssignSlotInTransaction,
  type SchedulingValidationFailure,
} from "./appointment_scheduling_service.js";
import {
  loadCustomerAppointmentById,
  type CustomerAppointmentSummary,
} from "./customer_appointment_query_service.js";
import {
  notifyAppointmentBooked,
  notifyAppointmentCancelled,
  notifyAppointmentRescheduled,
} from "./notification_events.js";

export type BookAppointmentResult =
  | { status: "CREATED"; data: CustomerAppointmentSummary }
  | { status: "REPLAYED"; data: CustomerAppointmentSummary }
  | { status: "IDEMPOTENCY_KEY_CONFLICT" }
  | { status: SchedulingValidationFailure };

export type CancelAppointmentResult =
  | { status: "CANCELLED"; data: CustomerAppointmentSummary }
  | { status: "ALREADY_CANCELLED"; data: CustomerAppointmentSummary }
  | {
      status:
        | "APPOINTMENT_NOT_FOUND"
        | "APPOINTMENT_ALREADY_CHECKED_IN"
        | "INVALID_APPOINTMENT_STATUS"
        | "CANCELLATION_CUTOFF_PASSED";
    };

export type RescheduleAppointmentResult =
  | { status: "RESCHEDULED"; data: CustomerAppointmentSummary }
  | {
      status:
        | "APPOINTMENT_NOT_FOUND"
        | "APPOINTMENT_ALREADY_CHECKED_IN"
        | "INVALID_APPOINTMENT_STATUS"
        | "RESCHEDULING_CUTOFF_PASSED"
        | SchedulingValidationFailure;
    };

const createBookingRequestFingerprint = (
  branchId: string,
  branchServiceIds: string[],
  scheduledStart: Date,
): string =>
  createHash("sha256")
    .update(
      JSON.stringify({
        branchId: branchId.toLowerCase(),
        branchServiceIds: branchServiceIds.map((id) => id.toLowerCase()),
        scheduledStart: scheduledStart.toISOString(),
      }),
    )
    .digest("hex");

const generateBookingNumber = (): string => {
  const now = new Date();
  const datePart = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`;
  const randomPart = randomBytes(5).toString("hex").toUpperCase();
  return `APT-${datePart}-${randomPart}`;
};

const getErrorCode = (error: unknown): string | null => {
  if (typeof error !== "object" || error === null) return null;
  const err = error as {
    code?: unknown;
    cause?: { code?: unknown };
    meta?: { driverAdapterError?: { cause?: { code?: unknown } } };
  };
  if (typeof err.code === "string") return err.code;
  if (typeof err.cause?.code === "string") return err.cause.code;
  if (typeof err.meta?.driverAdapterError?.cause?.code === "string") {
    return err.meta.driverAdapterError.cause.code;
  }
  return null;
};

const isUniqueConstraintError = (error: unknown): boolean =>
  getErrorCode(error) === "P2002";

const isExclusionConstraintError = (error: unknown): boolean => {
  const code = getErrorCode(error);
  if (code === "23P01") return true;
  if (error instanceof Error && error.message.includes("23P01")) return true;
  if (
    error instanceof Error &&
    error.message.includes("excl_staff_appointment_service_no_overlap")
  ) {
    return true;
  }
  return false;
};

const findExistingIdempotentBooking = async (
  client: Pick<Prisma.TransactionClient, "appointment">,
  customerId: string,
  branchId: string,
  idempotencyKey: string,
  requestFingerprint: string,
): Promise<
  | { status: "REPLAYED"; data: CustomerAppointmentSummary }
  | { status: "IDEMPOTENCY_KEY_CONFLICT" }
  | null
> => {
  const existing = await client.appointment.findFirst({
    where: { userId: customerId, branchId, idempotencyKey },
    select: { id: true, requestFingerprint: true },
  });
  if (!existing) return null;
  if (existing.requestFingerprint !== requestFingerprint) {
    return { status: "IDEMPOTENCY_KEY_CONFLICT" };
  }
  const summary = await loadCustomerAppointmentById(
    client,
    customerId,
    existing.id,
  );
  if (!summary) return null;
  return { status: "REPLAYED", data: summary };
};

/**
 * Books a single- or multi-service customer appointment using server-side prices,
 * durations, operating hours, closures, cutoffs, and least-loaded staff assignment.
 * Does not create QueueEntry or QueueToken records or reserve queue capacity.
 */
export const bookCustomerAppointment = async (
  customerId: string,
  branchId: string,
  input: {
    branchServiceIds: string[];
    scheduledStart: Date;
    idempotencyKey?: string;
  },
): Promise<BookAppointmentResult> => {
  const idempotencyKey = input.idempotencyKey ?? null;
  const requestFingerprint = idempotencyKey
    ? createBookingRequestFingerprint(
        branchId,
        input.branchServiceIds,
        input.scheduledStart,
      )
    : null;

  try {
    return await prisma.$transaction(async (transaction) => {
      if (idempotencyKey && requestFingerprint) {
        const preReplay = await findExistingIdempotentBooking(
          transaction,
          customerId,
          branchId,
          idempotencyKey,
          requestFingerprint,
        );
        if (preReplay) return preReplay;
      }

      await acquireBranchAppointmentLock(transaction, branchId);

      if (idempotencyKey && requestFingerprint) {
        const lockedReplay = await findExistingIdempotentBooking(
          transaction,
          customerId,
          branchId,
          idempotencyKey,
          requestFingerprint,
        );
        if (lockedReplay) return lockedReplay;
      }

      const branchResult = await loadBranchAppointmentContext(
        transaction,
        branchId,
        { lockForShare: true },
      );
      if (branchResult.status !== "OK") {
        return { status: branchResult.status };
      }
      const { context } = branchResult;

      const servicesResult = await resolveAppointmentBranchServices(
        transaction,
        branchId,
        context.businessId,
        input.branchServiceIds,
        { lockForShare: true },
      );
      if (servicesResult.status !== "OK") {
        return { status: servicesResult.status };
      }

      const slotResult = await validateAndAssignSlotInTransaction(
        transaction,
        context,
        servicesResult.services,
        input.scheduledStart,
      );
      if (slotResult.status !== "OK") {
        return { status: slotResult.status };
      }

      const created = await transaction.appointment.create({
        data: {
          userId: customerId,
          branchId,
          // Per-service AppointmentService.assignedStaffId is authoritative; keep Appointment.assignedStaffId null.
          assignedStaffId: null,
          bookingNumber: generateBookingNumber(),
          scheduledStart: slotResult.scheduledStart,
          scheduledEnd: slotResult.scheduledEnd,
          totalPrice: centsToDecimalString(servicesResult.totalPriceCents),
          totalDurationMinutes: servicesResult.totalDurationMinutes,
          status: "confirmed",
          idempotencyKey,
          requestFingerprint,
          appointmentServices: {
            create: slotResult.assignments.map((assignment) => ({
              branchServiceId: assignment.branchServiceId,
              serviceNameSnapshot: assignment.serviceNameSnapshot,
              price: assignment.priceDecimalString,
              durationMinutes: assignment.durationMinutes,
              serviceOrder: assignment.serviceOrder,
              scheduledStart: assignment.scheduledStart,
              scheduledEnd: assignment.scheduledEnd,
              assignedStaffId: assignment.assignedStaffId,
              isActiveSlot: true,
            })),
          },
          appointmentEvents: {
            create: {
              eventType: "BOOKED",
              previousStatus: null,
              newStatus: "confirmed",
              actorType: "CUSTOMER",
              actorUserId: customerId,
              metadata: {
                scheduledStart: slotResult.scheduledStart.toISOString(),
                scheduledEnd: slotResult.scheduledEnd.toISOString(),
                serviceCount: slotResult.assignments.length,
              },
            },
          },
        },
        select: { id: true, bookingNumber: true },
      });

      await notifyAppointmentBooked(transaction, {
        userId: customerId,
        branchId,
        appointmentId: created.id,
        bookingNumber: created.bookingNumber,
      });

      const summary = await loadCustomerAppointmentById(
        transaction,
        customerId,
        created.id,
      );
      if (!summary) {
        throw new Error("Created appointment could not be reloaded.");
      }

      return { status: "CREATED", data: summary };
    });
  } catch (error) {
    if (isExclusionConstraintError(error)) {
      return { status: "SLOT_UNAVAILABLE" };
    }
    if (isUniqueConstraintError(error) && idempotencyKey && requestFingerprint) {
      const replay = await findExistingIdempotentBooking(
        prisma,
        customerId,
        branchId,
        idempotencyKey,
        requestFingerprint,
      );
      if (replay) return replay;
    }
    throw error;
  }
};

/**
 * Cancels an authenticated customer's appointment before the configured cutoff.
 * Rejects cancellation if any appointment service already has an associated QueueEntry.
 * Never mutates QueueEntry or QueueToken records.
 */
export const cancelCustomerAppointment = async (
  customerId: string,
  appointmentId: string,
  input: { reason?: string; notes?: string },
): Promise<CancelAppointmentResult> =>
  prisma.$transaction(async (transaction) => {
    const lockedRows = await transaction.$queryRaw<
      Array<{
        id: string;
        branch_id: string;
        status: string;
        cancelled_at: Date | null;
        scheduled_start: Date;
      }>
    >`
      SELECT "id", "branch_id", "status", "cancelled_at", "scheduled_start"
      FROM "appointments"
      WHERE "id" = ${appointmentId}::uuid
        AND "user_id" = ${customerId}::uuid
      FOR UPDATE
    `;
    const appt = lockedRows[0];
    if (!appt) {
      return { status: "APPOINTMENT_NOT_FOUND" };
    }

    const lockedServiceRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "appointment_services"
      WHERE "appointment_id" = ${appointmentId}::uuid
      ORDER BY "service_order" ASC, "id" ASC
      FOR UPDATE
    `;
    const serviceIds = lockedServiceRows.map((row) => row.id);

    if (serviceIds.length > 0) {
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

    if (appt.status === "cancelled") {
      const existing = await loadCustomerAppointmentById(
        transaction,
        customerId,
        appointmentId,
        { includeCheckIn: true },
      );
      if (!existing) return { status: "APPOINTMENT_NOT_FOUND" };
      return { status: "ALREADY_CANCELLED", data: existing };
    }

    if (appt.status !== "confirmed" || appt.cancelled_at !== null) {
      return { status: "INVALID_APPOINTMENT_STATUS" };
    }

    const configRows = await transaction.$queryRaw<
      Array<{ cancellation_cutoff_minutes: number; timezone: string }>
    >`
      SELECT "cancellation_cutoff_minutes", "timezone"
      FROM "branch_appointment_configurations"
      WHERE "branch_id" = ${appt.branch_id}::uuid
      FOR SHARE
    `;
    const cutoffMinutes = configRows[0]?.cancellation_cutoff_minutes ?? 60;

    const clockRows = await transaction.$queryRaw<
      Array<{ utc_now: Date; cutoff_passed: boolean }>
    >`
      SELECT
        (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now,
        (
          clock_timestamp() >=
          ((${appt.scheduled_start}::timestamp AT TIME ZONE 'UTC') -
            make_interval(mins => ${cutoffMinutes}))
        ) AS cutoff_passed
    `;
    const clock = clockRows[0];
    if (clock.cutoff_passed) {
      return { status: "CANCELLATION_CUTOFF_PASSED" };
    }

    await transaction.appointment.update({
      where: { id: appointmentId },
      data: {
        status: "cancelled",
        cancelledAt: clock.utc_now,
        cancellationReason: input.reason ?? null,
        cancellationNotes: input.notes ?? null,
      },
    });

    await transaction.appointmentEvent.create({
      data: {
        appointmentId,
        eventType: "CANCELLED",
        previousStatus: "confirmed",
        newStatus: "cancelled",
        actorType: "CUSTOMER",
        actorUserId: customerId,
        reason: input.reason ?? null,
        metadata: input.notes ? { notes: input.notes } : undefined,
      },
    });

    const summary = await loadCustomerAppointmentById(
      transaction,
      customerId,
      appointmentId,
      { includeCheckIn: true },
    );
    if (!summary) {
      return { status: "APPOINTMENT_NOT_FOUND" };
    }

    await notifyAppointmentCancelled(transaction, {
      userId: customerId,
      branchId: appt.branch_id,
      appointmentId,
      bookingNumber: summary.bookingNumber,
      reason: input.reason ?? null,
    });

    return { status: "CANCELLED", data: summary };
  });

/**
 * Reschedules an authenticated customer's appointment in place before the configured
 * rescheduling cutoff, validating availability, operating hours, closures, and staff assignment.
 * Rejects rescheduling if any appointment service already has an associated QueueEntry.
 */
export const rescheduleCustomerAppointment = async (
  customerId: string,
  appointmentId: string,
  input: { scheduledStart: Date },
): Promise<RescheduleAppointmentResult> => {
  try {
    return await prisma.$transaction(async (transaction) => {
      const ref = await transaction.appointment.findFirst({
        where: { id: appointmentId, userId: customerId },
        select: { id: true, branchId: true },
      });
      if (!ref) {
        return { status: "APPOINTMENT_NOT_FOUND" };
      }

      await acquireBranchAppointmentLock(transaction, ref.branchId);

      const lockedRows = await transaction.$queryRaw<
        Array<{
          id: string;
          branch_id: string;
          status: string;
          cancelled_at: Date | null;
          scheduled_start: Date;
          scheduled_end: Date;
        }>
      >`
        SELECT "id", "branch_id", "status", "cancelled_at", "scheduled_start", "scheduled_end"
        FROM "appointments"
        WHERE "id" = ${appointmentId}::uuid
          AND "user_id" = ${customerId}::uuid
          AND "branch_id" = ${ref.branchId}::uuid
        FOR UPDATE
      `;
      const appt = lockedRows[0];
      if (!appt) {
        return { status: "APPOINTMENT_NOT_FOUND" };
      }

      const existingServices = await transaction.$queryRaw<
        Array<{
          id: string;
          branch_service_id: string;
          service_name_snapshot: string;
          price: Prisma.Decimal;
          duration_minutes: number;
          service_order: number;
        }>
      >`
        SELECT
          "id",
          "branch_service_id",
          "service_name_snapshot",
          "price",
          "duration_minutes",
          "service_order"
        FROM "appointment_services"
        WHERE "appointment_id" = ${appointmentId}::uuid
        ORDER BY "service_order" ASC, "id" ASC
        FOR UPDATE
      `;
      if (existingServices.length === 0) {
        return { status: "INVALID_APPOINTMENT_STATUS" };
      }

      const serviceIds = existingServices.map((svc) => svc.id);
      const checkedInRows = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "queue_entries"
        WHERE "appointment_service_id" = ANY(${serviceIds}::uuid[])
        LIMIT 1
      `;
      if (checkedInRows.length > 0) {
        return { status: "APPOINTMENT_ALREADY_CHECKED_IN" };
      }

      if (appt.status !== "confirmed" || appt.cancelled_at !== null) {
        return { status: "INVALID_APPOINTMENT_STATUS" };
      }

      const branchResult = await loadBranchAppointmentContext(
        transaction,
        ref.branchId,
        { lockForShare: true },
      );
      if (branchResult.status !== "OK") {
        return { status: branchResult.status };
      }
      const { context } = branchResult;

      const cutoffRows = await transaction.$queryRaw<
        Array<{ cutoff_passed: boolean }>
      >`
        SELECT
          (
            clock_timestamp() >=
            ((${appt.scheduled_start}::timestamp AT TIME ZONE 'UTC') -
              make_interval(mins => ${context.config.reschedulingCutoffMinutes}))
          ) AS cutoff_passed
      `;
      if (cutoffRows[0].cutoff_passed) {
        return { status: "RESCHEDULING_CUTOFF_PASSED" };
      }

      // Ensure booked branch services remain active and appointment-enabled,
      // while preserving original price and duration snapshots.
      const branchServicesCheck = await resolveAppointmentBranchServices(
        transaction,
        ref.branchId,
        context.businessId,
        existingServices.map((svc) => svc.branch_service_id),
        { lockForShare: true },
      );
      if (branchServicesCheck.status !== "OK") {
        return { status: branchServicesCheck.status };
      }

      const preservedServices = existingServices.map((svc, index) => ({
        id: svc.id,
        branchServiceId: svc.branch_service_id,
        name:
          svc.service_name_snapshot ||
          branchServicesCheck.services[index]?.name ||
          "",
        priceDecimalString: Number(svc.price).toFixed(2),
        durationMinutes: svc.duration_minutes,
      }));

      const slotResult = await validateAndAssignSlotInTransaction(
        transaction,
        context,
        preservedServices,
        input.scheduledStart,
        { excludeAppointmentId: appointmentId },
      );
      if (slotResult.status !== "OK") {
        return { status: slotResult.status };
      }

      // Temporarily clear assigned_staff_id on this appointment's services inside the
      // transaction so shifting multi-service times for the same staff avoids transient
      // self-overlap against the immediate EXCLUDE constraint.
      await transaction.$executeRaw`
        UPDATE "appointment_services"
        SET "assigned_staff_id" = NULL
        WHERE "appointment_id" = ${appointmentId}::uuid
      `;

      for (let index = 0; index < existingServices.length; index += 1) {
        const existingSvc = existingServices[index];
        const assignment = slotResult.assignments[index];
        await transaction.appointmentService.update({
          where: { id: existingSvc.id },
          data: {
            scheduledStart: assignment.scheduledStart,
            scheduledEnd: assignment.scheduledEnd,
            assignedStaffId: assignment.assignedStaffId,
          },
        });
      }

      await transaction.appointment.update({
        where: { id: appointmentId },
        data: {
          scheduledStart: slotResult.scheduledStart,
          scheduledEnd: slotResult.scheduledEnd,
          assignedStaffId: null,
        },
      });

      const rescheduleEvent = await transaction.appointmentEvent.create({
        data: {
          appointmentId,
          eventType: "RESCHEDULED",
          previousStatus: "confirmed",
          newStatus: "confirmed",
          actorType: "CUSTOMER",
          actorUserId: customerId,
          metadata: {
            previousScheduledStart: appt.scheduled_start.toISOString(),
            previousScheduledEnd: appt.scheduled_end.toISOString(),
            newScheduledStart: slotResult.scheduledStart.toISOString(),
            newScheduledEnd: slotResult.scheduledEnd.toISOString(),
          },
        },
        select: { id: true },
      });

      const summary = await loadCustomerAppointmentById(
        transaction,
        customerId,
        appointmentId,
        { includeCheckIn: true },
      );
      if (!summary) {
        return { status: "APPOINTMENT_NOT_FOUND" };
      }

      await notifyAppointmentRescheduled(transaction, {
        userId: customerId,
        branchId: ref.branchId,
        appointmentId,
        bookingNumber: summary.bookingNumber,
        eventId: rescheduleEvent.id,
      });

      return { status: "RESCHEDULED", data: summary };
    });
  } catch (error) {
    if (isExclusionConstraintError(error)) {
      return { status: "SLOT_UNAVAILABLE" };
    }
    throw error;
  }
};
