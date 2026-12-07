import type { Prisma } from "../../generated/prisma/client.js";
import type { QueueEntryStatus } from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { notifyQueueEntryCancelled } from "./notification_events.js";
import {
  lockEntryContext,
  recordEntryEvent,
  releaseReservedLaneCapacity,
  tokenData,
  transitionEntryTokenStatus,
  type EntryContext,
  type QueueAuditActor,
  type QueueOperationActor,
  type QueueOperationFailureResult,
  type TokenData,
} from "./queue_lifecycle_helpers.js";

type CancellationData = {
  entry: {
    id: string;
    branchId: string;
    status: "CANCELLED";
    cancelledAt: Date;
    capacityReserved: false;
    capacityReleasedAt: Date | null;
    reason: string | null;
  };
  token: TokenData | null;
};

type CustomerCancelResult =
  | { status: "CANCELLED" | "ALREADY_CANCELLED"; data: CancellationData }
  | QueueOperationFailureResult;

type StaffCancelResult =
  | { status: "CANCELLED"; data: CancellationData }
  | QueueOperationFailureResult;

type CancellableStatus =
  | "PENDING_APPROVAL"
  | "WAITING"
  | "CALLED"
  | "READY_FOR_SERVICE"
  | "IN_SERVICE";

const expectedTokenStatusByEntryStatus: Record<
  CancellableStatus,
  string | null
> = {
  PENDING_APPROVAL: null,
  WAITING: "waiting",
  CALLED: "called",
  READY_FOR_SERVICE: "ready_for_service",
  IN_SERVICE: "in_service",
};

const isCancellableStatus = (status: string): status is CancellableStatus =>
  status === "PENDING_APPROVAL" ||
  status === "WAITING" ||
  status === "CALLED" ||
  status === "READY_FOR_SERVICE" ||
  status === "IN_SERVICE";

const validateCancellableEntry = (
  entry: EntryContext["entry"],
): { status: "VALID"; currentStatus: CancellableStatus } | QueueOperationFailureResult => {
  if (!isCancellableStatus(entry.status)) {
    return { status: "INVALID_STATE_TRANSITION" };
  }

  if (entry.status === "PENDING_APPROVAL") {
    if (entry.capacityReserved || entry.token !== null) {
      return { status: "INVALID_STATE_TRANSITION" };
    }
    return { status: "VALID", currentStatus: entry.status };
  }

  if (!entry.capacityReserved) {
    return { status: "CAPACITY_NOT_RESERVED" };
  }

  const expectedTokenStatus = expectedTokenStatusByEntryStatus[entry.status];
  if (entry.status === "WAITING") {
    if (entry.token && entry.token.status !== expectedTokenStatus) {
      return { status: "INVALID_STATE_TRANSITION" };
    }
    return { status: "VALID", currentStatus: entry.status };
  }

  if (!entry.token) return { status: "NO_ISSUED_TOKEN" };
  if (entry.token.status !== expectedTokenStatus) {
    return { status: "INVALID_STATE_TRANSITION" };
  }
  return { status: "VALID", currentStatus: entry.status };
};

const performCancellation = async (
  transaction: Prisma.TransactionClient,
  input: {
    branchId: string;
    context: EntryContext;
    previousStatus: CancellableStatus;
    actor: QueueAuditActor;
    actorUserId: string;
    reason: string | null;
  },
): Promise<{ status: "CANCELLED"; data: CancellationData }> => {
  const { entry } = input.context;
  const updatedEntries = await transaction.$queryRaw<
    Array<{
      cancelled_at: Date;
      capacity_released_at: Date | null;
    }>
  >`
    WITH cancel_time AS (
      SELECT clock_timestamp() AS cancelled_at
    )
    UPDATE "queue_entries" AS entry
    SET "status" = 'CANCELLED',
        "cancelled_at" = cancel_time.cancelled_at,
        "cancelled_by_user_id" = ${input.actorUserId}::uuid,
        "cancellation_reason" = ${input.reason},
        "presence_confirmation_deadline_at" = NULL,
        "capacity_reserved" = false,
        "capacity_released_at" = CASE
          WHEN entry."capacity_reserved" THEN cancel_time.cancelled_at
          ELSE entry."capacity_released_at"
        END,
        "updated_at" = cancel_time.cancelled_at
    FROM cancel_time
    WHERE entry."id" = ${entry.id}::uuid
      AND entry."branch_id" = ${input.branchId}::uuid
      AND entry."session_lane_id" = ${input.context.sessionLane.id}::uuid
      AND entry."status" = ${input.previousStatus}::"QueueEntryStatus"
      AND entry."capacity_reserved" = ${entry.capacityReserved}
    RETURNING entry."cancelled_at", entry."capacity_released_at"
  `;
  const updatedEntry = updatedEntries[0];
  if (!updatedEntry) {
    throw new Error("Queue entry state changed unexpectedly during cancellation.");
  }

  if (entry.capacityReserved) {
    await releaseReservedLaneCapacity(transaction, {
      sessionId: input.context.session.id,
      sessionLaneId: input.context.sessionLane.id,
      branchId: input.branchId,
      releasedAt: updatedEntry.cancelled_at,
    });
  }

  const nextToken = entry.token
    ? await transitionEntryTokenStatus(transaction, {
        tokenId: entry.token.id,
        entryId: entry.id,
        sessionLaneId: input.context.sessionLane.id,
        expectedStatus: entry.token.status,
        nextStatus: "cancelled",
      })
    : null;

  await recordEntryEvent(
    transaction,
    entry.id,
    input.actor,
    "CANCELLED",
    input.previousStatus as (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus],
    "CANCELLED",
    {
      reason: input.reason ?? undefined,
      metadata: { capacityReleased: entry.capacityReserved },
    },
  );

  await notifyQueueEntryCancelled(transaction, {
    userId: entry.customerId,
    branchId: input.branchId,
    queueEntryId: entry.id,
    reason: input.reason,
  });

  return {
    status: "CANCELLED",
    data: {
      entry: {
        id: entry.id,
        branchId: input.branchId,
        status: "CANCELLED",
        cancelledAt: updatedEntry.cancelled_at,
        capacityReserved: false,
        capacityReleasedAt: updatedEntry.capacity_released_at,
        reason: input.reason,
      },
      token: nextToken,
    },
  };
};

/** Cancels a customer's own pre-service queue entry or replays an existing cancellation idempotently. */
export const cancelCustomerQueueEntry = async (
  customerUserId: string,
  entryId: string,
  reason: string | null = null,
): Promise<CustomerCancelResult> =>
  prisma.$transaction(async (transaction) => {
    const reference = await transaction.queueEntry.findFirst({
      where: { id: entryId },
      select: { id: true, branchId: true, customerId: true },
    });
    if (!reference) return { status: "ENTRY_NOT_FOUND" };
    if (reference.customerId !== customerUserId) {
      return { status: "FORBIDDEN" };
    }

    const locked = await lockEntryContext(
      transaction,
      reference.branchId,
      entryId,
      {
        allowClosedSession: true,
        allowInactiveLane: true,
      },
    );
    if (locked.status !== "LOCKED") return locked;

    const { context } = locked;
    const { entry } = context;
    if (entry.customerId !== customerUserId) {
      return { status: "FORBIDDEN" };
    }

    if (entry.status === "CANCELLED" && entry.cancelledAt) {
      return {
        status: "ALREADY_CANCELLED",
        data: {
          entry: {
            id: entry.id,
            branchId: reference.branchId,
            status: "CANCELLED",
            cancelledAt: entry.cancelledAt,
            capacityReserved: false,
            capacityReleasedAt: entry.capacityReleasedAt,
            reason: entry.cancellationReason,
          },
          token: entry.token ? tokenData(entry.token) : null,
        },
      };
    }

    if (entry.status === "IN_SERVICE") {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const validation = validateCancellableEntry(entry);
    if (validation.status !== "VALID") return validation;

    return performCancellation(transaction, {
      branchId: reference.branchId,
      context,
      previousStatus: validation.currentStatus,
      actor: { actorType: "OTHER_USER", userId: customerUserId },
      actorUserId: customerUserId,
      reason,
    });
  });

/** Cancels a branch queue entry as authorized staff, requiring a reason after service starts. */
export const cancelStaffQueueEntry = async (
  branchId: string,
  entryId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<StaffCancelResult> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockEntryContext(transaction, branchId, entryId, {
      allowClosedSession: true,
      allowInactiveLane: true,
    });
    if (locked.status !== "LOCKED") return locked;

    const { context } = locked;
    const { entry } = context;

    const validation = validateCancellableEntry(entry);
    if (validation.status !== "VALID") return validation;

    if (validation.currentStatus === "IN_SERVICE" && !reason) {
      return { status: "CANCELLATION_REASON_REQUIRED" };
    }

    return performCancellation(transaction, {
      branchId,
      context,
      previousStatus: validation.currentStatus,
      actor,
      actorUserId: actor.userId,
      reason,
    });
  });
