import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  activeSessionStatuses,
  lockLaneContext,
  recordEntryEvent,
  reserveSessionLaneCapacitySlot,
  tokenData,
  type QueueOperationActor,
  type TokenData,
} from "./queue_lifecycle_helpers.js";
import { allocateTokenForLockedEntry } from "./queue_token_issuance_service.js";

export type AppointmentCheckInData = {
  appointment: {
    id: string;
    bookingNumber: string;
    status: string;
    scheduledStart: Date;
    scheduledEnd: Date;
  };
  appointmentService: {
    id: string;
    branchServiceId: string;
    checkedInAt: Date;
  };
  entry: {
    id: string;
    entryType: "APPOINTMENT_SERVICE";
    status: string;
    capacityReserved: boolean;
    waitingSequence: number | null;
    queuePosition: number | null;
    approvedAt: Date | null;
    service: {
      branchServiceId: string;
      name: string;
      price: number;
      durationMinutes: number;
    };
  };
  token: TokenData | null;
  lane: {
    id: string;
    kind: string;
    name: string | null;
    reservedCount: number;
    capacity: number;
  };
  session: {
    id: string;
    status: string;
  };
};

export type AppointmentCheckInFailureStatus =
  | "BRANCH_NOT_FOUND"
  | "APPOINTMENT_NOT_FOUND"
  | "APPOINTMENT_SERVICE_NOT_FOUND"
  | "APPOINTMENT_NOT_ELIGIBLE"
  | "QUEUE_NOT_CONFIGURED"
  | "NO_ACTIVE_SESSION"
  | "QUEUE_SESSION_UNAVAILABLE"
  | "SESSION_CLOSED"
  | "LANE_NOT_FOUND"
  | "LANE_UNAVAILABLE"
  | "QUEUE_LANE_UNAVAILABLE"
  | "QUEUE_LANE_PAUSED"
  | "QUEUE_SERVICE_UNAVAILABLE"
  | "CHECK_IN_TOO_EARLY"
  | "CHECK_IN_WINDOW_EXPIRED"
  | "LANE_FULL"
  | "TOKEN_PREFIX_NOT_CONFIGURED";

export type AppointmentCheckInResult =
  | { status: "CHECKED_IN"; data: AppointmentCheckInData }
  | { status: "ALREADY_CHECKED_IN"; data: AppointmentCheckInData }
  | { status: AppointmentCheckInFailureStatus };

class RollbackCheckInError extends Error {
  constructor(readonly result: { status: AppointmentCheckInFailureStatus }) {
    super(result.status);
  }
}

const isUniqueConstraintError = (
  error: unknown,
): error is { code: "P2002" } =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

const fetchExistingCheckInData = async (
  client: Pick<Prisma.TransactionClient, "queueEntry">,
  branchId: string,
  appointment: {
    id: string;
    bookingNumber: string;
    status: string;
    scheduledStart: Date;
    scheduledEnd: Date;
  },
  appointmentService: {
    id: string;
    branchServiceId: string;
  },
): Promise<AppointmentCheckInData | null> => {
  const existing = await client.queueEntry.findFirst({
    where: {
      appointmentServiceId: appointmentService.id,
      branchId,
    },
    select: {
      id: true,
      entryType: true,
      status: true,
      capacityReserved: true,
      waitingSequence: true,
      queuePositionSequence: true,
      approvedAt: true,
      createdAt: true,
      lane: {
        select: { id: true, kind: true, name: true },
      },
      sessionLane: {
        select: {
          reservedCount: true,
          capacity: true,
          session: { select: { id: true, status: true } },
        },
      },
      services: {
        orderBy: { serviceOrder: "asc" },
        take: 1,
        select: {
          branchServiceId: true,
          serviceNameSnapshot: true,
          servicePriceSnapshot: true,
          durationMinutesSnapshot: true,
        },
      },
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
  });
  if (!existing) return null;

  const svc = existing.services[0];
  return {
    appointment: {
      id: appointment.id,
      bookingNumber: appointment.bookingNumber,
      status: appointment.status,
      scheduledStart: appointment.scheduledStart,
      scheduledEnd: appointment.scheduledEnd,
    },
    appointmentService: {
      id: appointmentService.id,
      branchServiceId: appointmentService.branchServiceId,
      checkedInAt: existing.approvedAt ?? existing.createdAt,
    },
    entry: {
      id: existing.id,
      entryType: "APPOINTMENT_SERVICE",
      status: existing.status,
      capacityReserved: existing.capacityReserved,
      waitingSequence: existing.waitingSequence,
      queuePosition: existing.queuePositionSequence,
      approvedAt: existing.approvedAt,
      service: svc
        ? {
            branchServiceId: svc.branchServiceId,
            name: svc.serviceNameSnapshot,
            price: svc.servicePriceSnapshot.toNumber(),
            durationMinutes: svc.durationMinutesSnapshot,
          }
        : {
            branchServiceId: appointmentService.branchServiceId,
            name: "",
            price: 0,
            durationMinutes: 0,
          },
    },
    token: existing.token ? tokenData(existing.token) : null,
    lane: {
      id: existing.lane.id,
      kind: existing.lane.kind,
      name: existing.lane.name,
      reservedCount: existing.sessionLane.reservedCount,
      capacity: existing.sessionLane.capacity,
    },
    session: existing.sessionLane.session,
  };
};

/**
 * Checks in one appointment service directly into its eligible queue lane,
 * reserving capacity, assigning queue sequence, issuing a token, and recording audit events.
 */
export const checkInAppointmentService = async (
  branchId: string,
  appointmentId: string,
  appointmentServiceId: string,
  actor: QueueOperationActor,
): Promise<AppointmentCheckInResult> => {
  try {
    return await prisma.$transaction(async (transaction) => {
      const branch = await transaction.branch.findUnique({
        where: { id: branchId },
        select: {
          id: true,
          businessId: true,
          isActive: true,
          business: { select: { status: true } },
          queueConfiguration: {
            select: {
              operatingModel: true,
              timezone: true,
              appointmentEarlyCheckInMinutes: true,
              appointmentLateGraceMinutes: true,
            },
          },
        },
      });
      if (!branch || !branch.isActive || branch.business.status !== "active") {
        return { status: "BRANCH_NOT_FOUND" };
      }

      const appointment = await transaction.appointment.findFirst({
        where: { id: appointmentId, branchId },
        select: {
          id: true,
          userId: true,
          branchId: true,
          bookingNumber: true,
          scheduledStart: true,
          scheduledEnd: true,
          status: true,
          cancelledAt: true,
        },
      });
      if (!appointment) {
        return { status: "APPOINTMENT_NOT_FOUND" };
      }

      const appointmentService =
        await transaction.appointmentService.findFirst({
          where: { id: appointmentServiceId, appointmentId },
          select: {
            id: true,
            appointmentId: true,
            branchServiceId: true,
            price: true,
            durationMinutes: true,
          },
        });
      if (!appointmentService) {
        return { status: "APPOINTMENT_SERVICE_NOT_FOUND" };
      }

      const preExisting = await fetchExistingCheckInData(
        transaction,
        branchId,
        appointment,
        appointmentService,
      );
      if (preExisting) {
        return { status: "ALREADY_CHECKED_IN", data: preExisting };
      }

      const config = branch.queueConfiguration;
      const rawTimezone = config?.timezone?.trim();
      if (
        !config ||
        !rawTimezone ||
        config.appointmentEarlyCheckInMinutes < 0 ||
        config.appointmentLateGraceMinutes < 0
      ) {
        return { status: "QUEUE_NOT_CONFIGURED" };
      }

      const tzRows = await transaction.$queryRaw<Array<{ name: string }>>`
        SELECT "name"
        FROM pg_timezone_names
        WHERE lower("name") = lower(${rawTimezone})
        LIMIT 1
      `;
      const branchTimezone = tzRows[0]?.name;
      if (!branchTimezone) {
        return { status: "QUEUE_NOT_CONFIGURED" };
      }

      if (
        appointment.status !== "confirmed" ||
        appointment.cancelledAt !== null
      ) {
        return { status: "APPOINTMENT_NOT_ELIGIBLE" };
      }

      const activeSession = await transaction.queueSession.findFirst({
        where: {
          branchId,
          status: { in: [...activeSessionStatuses] },
        },
        select: { id: true },
      });
      if (!activeSession) {
        return { status: "NO_ACTIVE_SESSION" };
      }

      const lane =
        config.operatingModel === "VISIT"
          ? await transaction.queueLane.findFirst({
              where: { branchId, kind: "VISIT", branchServiceId: null },
              select: { id: true, isActive: true, name: true },
            })
          : await transaction.queueLane.findFirst({
              where: {
                branchId,
                kind: "TASK",
                branchServiceId: appointmentService.branchServiceId,
              },
              select: { id: true, isActive: true, name: true },
            });
      if (!lane || !lane.isActive || !lane.name?.trim()) {
        return { status: "QUEUE_LANE_UNAVAILABLE" };
      }

      const sessionLaneRef = await transaction.queueSessionLane.findUnique({
        where: {
          sessionId_laneId: { sessionId: activeSession.id, laneId: lane.id },
        },
        select: { id: true },
      });
      if (!sessionLaneRef) {
        return { status: "QUEUE_LANE_UNAVAILABLE" };
      }

      // Canonical lock order: QueueSession (SHARE) -> QueueSessionLane (UPDATE) -> QueueLane (SHARE) -> BranchService -> Appointment -> AppointmentService.
      const lockedLane = await lockLaneContext(
        transaction,
        branchId,
        activeSession.id,
        sessionLaneRef.id,
        lane.id,
      );
      if (lockedLane.status !== "LOCKED") {
        return { status: lockedLane.status as AppointmentCheckInFailureStatus };
      }
      const { context } = lockedLane;
      if (context.sessionLane.isPaused) {
        return { status: "QUEUE_LANE_PAUSED" };
      }
      if (!context.lane.name?.trim()) {
        return { status: "QUEUE_LANE_UNAVAILABLE" };
      }
      if (!context.sessionLane.tokenPrefix.trim()) {
        return { status: "TOKEN_PREFIX_NOT_CONFIGURED" };
      }

      const branchServices = await transaction.$queryRaw<
        Array<{
          id: string;
          is_active: boolean;
          appointment_enabled: boolean;
          service_name: string;
        }>
      >`
        SELECT bs."id",
               bs."is_active",
               bs."appointment_enabled",
               svc."name" AS service_name
        FROM "branch_services" AS bs
        INNER JOIN "services" AS svc
          ON svc."id" = bs."service_id"
         AND svc."business_id" = ${branch.businessId}::uuid
        WHERE bs."id" = ${appointmentService.branchServiceId}::uuid
          AND bs."branch_id" = ${branchId}::uuid
        FOR SHARE OF bs
      `;
      const branchService = branchServices[0];
      if (
        !branchService ||
        !branchService.is_active ||
        !branchService.appointment_enabled
      ) {
        return { status: "QUEUE_SERVICE_UNAVAILABLE" };
      }

      const windowRows = await transaction.$queryRaw<
        Array<{
          status: string;
          cancelled_at: Date | null;
          scheduled_start: Date;
          scheduled_end: Date;
        }>
      >`
        SELECT
          appt."status",
          appt."cancelled_at",
          appt."scheduled_start",
          appt."scheduled_end"
        FROM "appointments" AS appt
        WHERE appt."id" = ${appointmentId}::uuid
          AND appt."branch_id" = ${branchId}::uuid
          AND ${branchTimezone}::text IS NOT NULL
        FOR SHARE OF appt
      `;
      const windowRow = windowRows[0];
      if (!windowRow) {
        return { status: "APPOINTMENT_NOT_FOUND" };
      }

      const lockedServices = await transaction.$queryRaw<
        Array<{
          id: string;
          checked_in_at_utc: Date;
          too_early: boolean;
          too_late: boolean;
        }>
      >`
        SELECT
          "id",
          (clock_timestamp() AT TIME ZONE 'UTC') AS checked_in_at_utc,
          (
            clock_timestamp() <
            (("scheduled_start" AT TIME ZONE 'UTC') -
              make_interval(mins => ${config.appointmentEarlyCheckInMinutes}))
          ) AS too_early,
          (
            clock_timestamp() >
            (("scheduled_start" AT TIME ZONE 'UTC') +
              make_interval(mins => ${config.appointmentLateGraceMinutes}))
          ) AS too_late
        FROM "appointment_services"
        WHERE "id" = ${appointmentServiceId}::uuid
          AND "appointment_id" = ${appointmentId}::uuid
        FOR UPDATE
      `;
      const lockedService = lockedServices[0];
      if (!lockedService) {
        return { status: "APPOINTMENT_SERVICE_NOT_FOUND" };
      }

      const lockedAppointment = {
        ...appointment,
        scheduledStart: windowRow.scheduled_start,
        scheduledEnd: windowRow.scheduled_end,
      };

      // Re-check inside lock so concurrent duplicate requests return ALREADY_CHECKED_IN without mutating capacity.
      const lockedExisting = await fetchExistingCheckInData(
        transaction,
        branchId,
        lockedAppointment,
        appointmentService,
      );
      if (lockedExisting) {
        return { status: "ALREADY_CHECKED_IN", data: lockedExisting };
      }

      if (
        windowRow.status !== "confirmed" ||
        windowRow.cancelled_at !== null
      ) {
        return { status: "APPOINTMENT_NOT_ELIGIBLE" };
      }
      if (lockedService.too_early) {
        return { status: "CHECK_IN_TOO_EARLY" };
      }
      if (lockedService.too_late) {
        return { status: "CHECK_IN_WINDOW_EXPIRED" };
      }

      if (context.sessionLane.reservedCount >= context.sessionLane.capacity) {
        return { status: "LANE_FULL" };
      }

      const reservation = await reserveSessionLaneCapacitySlot(transaction, {
        sessionId: context.session.id,
        sessionLaneId: context.sessionLane.id,
        branchId,
      });
      if (!reservation) {
        return { status: "LANE_FULL" };
      }

      const createdEntry = await transaction.queueEntry.create({
        data: {
          branchId,
          queueLaneId: context.lane.id,
          sessionLaneId: context.sessionLane.id,
          customerId: appointment.userId,
          entryType: "APPOINTMENT_SERVICE",
          appointmentServiceId: appointmentService.id,
          status: "WAITING",
          capacityReserved: true,
          waitingSequence: reservation.waitingSequence,
          queuePositionSequence: reservation.queuePositionSequence,
          approvedAt: lockedService.checked_in_at_utc,
          approvedByStaffId: actor.branchStaffId,
          services: {
            create: {
              branchService: {
                connect: {
                  branchId_id: {
                    branchId,
                    id: appointmentService.branchServiceId,
                  },
                },
              },
              serviceNameSnapshot: branchService.service_name,
              servicePriceSnapshot: appointmentService.price,
              durationMinutesSnapshot: appointmentService.durationMinutes,
              serviceOrder: 0,
            },
          },
        },
        select: {
          id: true,
          status: true,
          waitingSequence: true,
          queuePositionSequence: true,
          approvedAt: true,
        },
      });

      await recordEntryEvent(
        transaction,
        createdEntry.id,
        actor,
        "CREATED",
        null,
        "WAITING",
        {
          metadata: {
            source: "APPOINTMENT_CHECK_IN",
            appointmentId,
            appointmentServiceId,
            branchTimezone,
          },
        },
      );

      const issued = await allocateTokenForLockedEntry(transaction, {
        branchId,
        session: context.session,
        sessionLane: {
          id: context.sessionLane.id,
          sessionId: context.session.id,
          tokenPrefix: context.sessionLane.tokenPrefix,
        },
        lane: { id: context.lane.id, name: context.lane.name },
        entry: { id: createdEntry.id, customerId: appointment.userId },
        actor,
        enforceFifoOrder: false,
      });
      if (issued.status !== "ISSUED") {
        throw new RollbackCheckInError({
          status: issued.status as AppointmentCheckInFailureStatus,
        });
      }

      return {
        status: "CHECKED_IN",
        data: {
          appointment: {
            id: lockedAppointment.id,
            bookingNumber: lockedAppointment.bookingNumber,
            status: lockedAppointment.status,
            scheduledStart: lockedAppointment.scheduledStart,
            scheduledEnd: lockedAppointment.scheduledEnd,
          },
          appointmentService: {
            id: appointmentService.id,
            branchServiceId: appointmentService.branchServiceId,
            checkedInAt: createdEntry.approvedAt ?? lockedService.checked_in_at_utc,
          },
          entry: {
            id: createdEntry.id,
            entryType: "APPOINTMENT_SERVICE",
            status: createdEntry.status,
            capacityReserved: true,
            waitingSequence: createdEntry.waitingSequence,
            queuePosition: createdEntry.queuePositionSequence,
            approvedAt: createdEntry.approvedAt,
            service: {
              branchServiceId: appointmentService.branchServiceId,
              name: branchService.service_name,
              price: appointmentService.price.toNumber(),
              durationMinutes: appointmentService.durationMinutes,
            },
          },
          token: issued.data.token,
          lane: {
            id: context.lane.id,
            kind: context.lane.kind,
            name: context.lane.name,
            reservedCount: reservation.reservedCount,
            capacity: context.sessionLane.capacity,
          },
          session: context.session,
        },
      };
    });
  } catch (error) {
    if (error instanceof RollbackCheckInError) {
      return error.result;
    }
    if (isUniqueConstraintError(error)) {
      const appointment = await prisma.appointment.findFirst({
        where: { id: appointmentId, branchId },
        select: {
          id: true,
          bookingNumber: true,
          status: true,
          scheduledStart: true,
          scheduledEnd: true,
        },
      });
      const appointmentService = await prisma.appointmentService.findFirst({
        where: { id: appointmentServiceId, appointmentId },
        select: { id: true, branchServiceId: true },
      });
      if (appointment && appointmentService) {
        const existing = await fetchExistingCheckInData(
          prisma,
          branchId,
          appointment,
          appointmentService,
        );
        if (existing) {
          return { status: "ALREADY_CHECKED_IN", data: existing };
        }
      }
    }
    throw error;
  }
};
