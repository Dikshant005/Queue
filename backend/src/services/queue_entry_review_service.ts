import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  notifyQueueRequestApproved,
  notifyQueueRequestDeclined,
} from "./notification_events.js";

type ReviewActor = {
  userId: string;
  branchStaffId: string | null;
};

type ReviewFailure =
  | "ENTRY_NOT_FOUND"
  | "ENTRY_NOT_PENDING"
  | "ENTRY_NOT_APPROVABLE"
  | "QUEUE_SESSION_UNAVAILABLE"
  | "QUEUE_LANE_UNAVAILABLE"
  | "QUEUE_LANE_PAUSED"
  | "QUEUE_SERVICE_UNAVAILABLE"
  | "LANE_FULL";

type ReviewFailureResult = {
  [Status in ReviewFailure]: { status: Status };
}[ReviewFailure];

type ApprovalResult =
  | { status: "APPROVED"; entryId: string; reservedCount: number }
  | ReviewFailureResult;

type DeclineResult =
  | { status: "DECLINED"; entryId: string; reason: string | null }
  | ReviewFailureResult;

type LockedReviewContext = {
  entry: {
    id: string;
    customerId: string;
    status: string;
    entryType: string;
    queueLaneId: string;
    sessionLaneId: string;
    capacityReserved: boolean;
    services: Array<{ branchServiceId: string }>;
  };
  sessionStatus: string;
  sessionLane: {
    id: string;
    sessionId: string;
    laneId: string;
    capacity: number;
    reservedCount: number;
    lastWaitingSequence: number;
    isPaused: boolean;
  };
};

type ContextResult =
  | { status: "LOCKED"; context: LockedReviewContext }
  | { status: "ENTRY_NOT_FOUND" | "QUEUE_SESSION_UNAVAILABLE" };

type CapacityReservationFailure = ReviewFailureResult;

class RollbackReview extends Error {
  constructor(readonly result: CapacityReservationFailure) {
    super(result.status);
  }
}

const lockReviewContext = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  entryId: string,
): Promise<ContextResult> => {
  const entryReference = await transaction.queueEntry.findFirst({
    where: { id: entryId, branchId },
    select: { queueLaneId: true, sessionLaneId: true },
  });
  if (!entryReference) return { status: "ENTRY_NOT_FOUND" };

  const laneReference = await transaction.queueSessionLane.findFirst({
    where: {
      id: entryReference.sessionLaneId,
      branchId,
      laneId: entryReference.queueLaneId,
    },
    select: { sessionId: true, laneId: true },
  });
  if (!laneReference) return { status: "QUEUE_SESSION_UNAVAILABLE" };

  // Lock order: session (shared), session lane, entry, then branch services.
  const sessions = await transaction.$queryRaw<
    Array<{ id: string; status: string }>
  >`
    SELECT "id", "status"
    FROM "queue_sessions"
    WHERE "id" = ${laneReference.sessionId}
      AND "branch_id" = ${branchId}
    FOR SHARE
  `;
  if (sessions.length !== 1) {
    return { status: "QUEUE_SESSION_UNAVAILABLE" };
  }

  const sessionLanes = await transaction.$queryRaw<
    Array<{
      id: string;
      session_id: string;
      lane_id: string;
      capacity: number;
      reserved_count: number;
      last_waiting_sequence: number;
      is_paused: boolean;
    }>
  >`
    SELECT "id", "session_id", "lane_id", "capacity", "reserved_count",
           "last_waiting_sequence", "is_paused"
    FROM "queue_session_lanes"
    WHERE "id" = ${entryReference.sessionLaneId}
      AND "session_id" = ${laneReference.sessionId}
      AND "lane_id" = ${entryReference.queueLaneId}
      AND "branch_id" = ${branchId}
    FOR UPDATE
  `;
  if (sessionLanes.length !== 1) {
    return { status: "QUEUE_SESSION_UNAVAILABLE" };
  }

  const lockedEntries = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "queue_entries"
    WHERE "id" = ${entryId}
      AND "branch_id" = ${branchId}
    FOR UPDATE
  `;
  if (lockedEntries.length !== 1) {
    return { status: "ENTRY_NOT_FOUND" };
  }

  const entry = await transaction.queueEntry.findFirst({
    where: { id: entryId, branchId },
    select: {
      id: true,
      customerId: true,
      status: true,
      entryType: true,
      queueLaneId: true,
      sessionLaneId: true,
      capacityReserved: true,
      services: {
        orderBy: { serviceOrder: "asc" },
        select: { branchServiceId: true },
      },
    },
  });
  if (
    !entry ||
    entry.sessionLaneId !== entryReference.sessionLaneId ||
    entry.queueLaneId !== entryReference.queueLaneId
  ) {
    return { status: "ENTRY_NOT_FOUND" };
  }

  const sessionLane = sessionLanes[0];
  if (!sessionLane) return { status: "QUEUE_SESSION_UNAVAILABLE" };

  return {
    status: "LOCKED",
    context: {
      entry,
      sessionStatus: sessions[0]?.status ?? "closed",
      sessionLane: {
        id: sessionLane.id,
        sessionId: sessionLane.session_id,
        laneId: sessionLane.lane_id,
        capacity: sessionLane.capacity,
        reservedCount: sessionLane.reserved_count,
        lastWaitingSequence: sessionLane.last_waiting_sequence,
        isPaused: sessionLane.is_paused,
      },
    },
  };
};

const lockAndValidateServices = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  entryId: string,
  services: Array<{ branchServiceId: string }>,
): Promise<boolean> => {
  const branchServices = await transaction.$queryRaw<
    Array<{ id: string; is_active: boolean; queue_enabled: boolean }>
  >`
    SELECT branch_service."id", branch_service."is_active", branch_service."queue_enabled"
    FROM "branch_services" AS branch_service
    INNER JOIN "queue_entry_services" AS entry_service
      ON entry_service."branch_id" = branch_service."branch_id"
      AND entry_service."branch_service_id" = branch_service."id"
    WHERE entry_service."queue_entry_id" = ${entryId}
      AND entry_service."branch_id" = ${branchId}
    ORDER BY branch_service."id"
    FOR SHARE OF branch_service
  `;

  return (
    branchServices.length === services.length &&
    branchServices.every(
      (service) => service.is_active && service.queue_enabled,
    )
  );
};

const isEntryValidForOperatingModel = (
  operatingModel: string,
  entry: LockedReviewContext["entry"],
  lane: {
    kind: string;
    branchServiceId: string | null;
    isActive: boolean;
  },
): boolean => {
  if (!lane.isActive || entry.capacityReserved) return false;

  if (operatingModel === "VISIT") {
    return (
      entry.entryType === "CUSTOMER_VISIT" &&
      lane.kind === "VISIT" &&
      lane.branchServiceId === null &&
      entry.services.length > 0
    );
  }

  if (operatingModel === "TASK") {
    return (
      entry.entryType === "CUSTOMER_TASK" &&
      lane.kind === "TASK" &&
      entry.services.length === 1 &&
      entry.services[0]?.branchServiceId === lane.branchServiceId
    );
  }

  return false;
};

const recordEntryEvent = async (
  transaction: Prisma.TransactionClient,
  entryId: string,
  actor: ReviewActor,
  action: "APPROVED" | "DECLINED",
  newStatus: "WAITING" | "DECLINED",
  reason: string | null,
) => {
  await transaction.queueEntryEvent.create({
    data: {
      queueEntryId: entryId,
      previousStatus: "PENDING_APPROVAL",
      newStatus,
      action,
      actorType: actor.branchStaffId ? "BRANCH_STAFF" : "BUSINESS_OWNER",
      actorUserId: actor.branchStaffId ? null : actor.userId,
      actorStaffId: actor.branchStaffId,
      reason,
    },
  });
};

export const approveQueueEntry = async (
  branchId: string,
  entryId: string,
  actor: ReviewActor,
): Promise<ApprovalResult> => {
  try {
    return await prisma.$transaction(async (transaction) => {
      const locked = await lockReviewContext(transaction, branchId, entryId);
      if (locked.status !== "LOCKED") return { status: locked.status };

      const { entry, sessionStatus, sessionLane } = locked.context;
      if (entry.status !== "PENDING_APPROVAL") {
        return { status: "ENTRY_NOT_PENDING" };
      }
      if (sessionStatus !== "open" && sessionStatus !== "stopping_incoming") {
        return { status: "QUEUE_SESSION_UNAVAILABLE" };
      }
      if (sessionLane.isPaused) return { status: "QUEUE_LANE_PAUSED" };

      const configuration = await transaction.queueBranchConfiguration.findUnique({
        where: { branchId },
        select: { operatingModel: true },
      });
      const lane = await transaction.queueLane.findFirst({
        where: { id: entry.queueLaneId, branchId },
        select: { kind: true, branchServiceId: true, isActive: true },
      });
      if (!configuration) return { status: "QUEUE_SESSION_UNAVAILABLE" };
      if (!lane) return { status: "QUEUE_LANE_UNAVAILABLE" };
      if (!isEntryValidForOperatingModel(configuration.operatingModel, entry, lane)) {
        return { status: "ENTRY_NOT_APPROVABLE" };
      }

      const servicesAreEligible = await lockAndValidateServices(
        transaction,
        branchId,
        entry.id,
        entry.services,
      );
      if (!servicesAreEligible) {
        return { status: "QUEUE_SERVICE_UNAVAILABLE" };
      }
      if (sessionLane.reservedCount >= sessionLane.capacity) {
        return { status: "LANE_FULL" };
      }

      const reservations = await transaction.$queryRaw<
        Array<{
          reserved_count: number;
          last_waiting_sequence: number;
          last_queue_position_sequence: number;
        }>
      >`
        UPDATE "queue_session_lanes"
        SET "reserved_count" = "reserved_count" + 1,
            "last_waiting_sequence" = "last_waiting_sequence" + 1,
            "last_queue_position_sequence" = "last_queue_position_sequence" + 1,
            "updated_at" = CURRENT_TIMESTAMP
        WHERE "id" = ${sessionLane.id}
          AND "session_id" = ${sessionLane.sessionId}
          AND "branch_id" = ${branchId}
          AND "is_paused" = false
          AND "reserved_count" < "capacity"
        RETURNING "reserved_count", "last_waiting_sequence",
                  "last_queue_position_sequence"
      `;
      const reservation = reservations[0];
      if (!reservation) {
        throw new RollbackReview({
          status: sessionLane.isPaused ? "QUEUE_LANE_PAUSED" : "LANE_FULL",
        });
      }

      const updatedEntry = await transaction.queueEntry.updateMany({
        where: {
          id: entry.id,
          branchId,
          status: "PENDING_APPROVAL",
          capacityReserved: false,
        },
        data: {
          status: "WAITING",
          capacityReserved: true,
          waitingSequence: reservation.last_waiting_sequence,
          queuePositionSequence: reservation.last_queue_position_sequence,
          approvedAt: new Date(),
          approvedByStaffId: actor.branchStaffId,
        },
      });
      if (updatedEntry.count !== 1) {
        throw new RollbackReview({ status: "ENTRY_NOT_PENDING" });
      }

      await recordEntryEvent(
        transaction,
        entry.id,
        actor,
        "APPROVED",
        "WAITING",
        null,
      );

      await notifyQueueRequestApproved(transaction, {
        userId: entry.customerId,
        branchId,
        queueEntryId: entry.id,
      });

      return {
        status: "APPROVED",
        entryId: entry.id,
        reservedCount: reservation.reserved_count,
      };
    });
  } catch (error) {
    if (error instanceof RollbackReview) return error.result;
    throw error;
  }
};

export const declineQueueEntry = async (
  branchId: string,
  entryId: string,
  actor: ReviewActor,
  reason: string | null,
): Promise<DeclineResult> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockReviewContext(transaction, branchId, entryId);
    if (locked.status !== "LOCKED") return { status: locked.status };

    const { entry } = locked.context;
    if (entry.status !== "PENDING_APPROVAL") {
      return { status: "ENTRY_NOT_PENDING" };
    }

    const declinedAt = new Date();
    const updatedEntry = await transaction.queueEntry.updateMany({
      where: {
        id: entry.id,
        branchId,
        status: "PENDING_APPROVAL",
        capacityReserved: false,
      },
      data: {
        status: "DECLINED",
        declinedAt,
        declinedByStaffId: actor.branchStaffId,
        declineReason: reason,
      },
    });
    if (updatedEntry.count !== 1) {
      return { status: "ENTRY_NOT_PENDING" };
    }

    await recordEntryEvent(
      transaction,
      entry.id,
      actor,
      "DECLINED",
      "DECLINED",
      reason,
    );

    await notifyQueueRequestDeclined(transaction, {
      userId: entry.customerId,
      branchId,
      queueEntryId: entry.id,
      reason,
    });

    return { status: "DECLINED", entryId: entry.id, reason };
  });
