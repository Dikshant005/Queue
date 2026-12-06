import type { Prisma } from "../../generated/prisma/client.js";
import type {
  QueueEntryAction,
  QueueEntryStatus,
  QueueStaffRole,
} from "../../generated/prisma/enums.js";

export type QueueOperationActor = {
  userId: string;
  branchStaffId: string | null;
  isOwner?: boolean;
  roles?: ReadonlySet<(typeof QueueStaffRole)[keyof typeof QueueStaffRole]>;
};

export type QueueAuditActor =
  | QueueOperationActor
  | { actorType: "OTHER_USER"; userId: string }
  | { actorType: "SYSTEM" };

export type QueueOperationFailure =
  | "ENTRY_NOT_FOUND"
  | "FORBIDDEN"
  | "LANE_NOT_FOUND"
  | "QUEUE_SESSION_UNAVAILABLE"
  | "SESSION_CLOSED"
  | "LANE_UNAVAILABLE"
  | "LANE_PAUSED"
  | "NO_WAITING_TOKEN"
  | "NO_ISSUED_TOKEN"
  | "CAPACITY_NOT_RESERVED"
  | "CAPACITY_LIMIT_REACHED"
  | "ENTRY_NOT_CALLED"
  | "RESPONSE_DEADLINE_EXPIRED"
  | "INVALID_STATE_TRANSITION"
  | "CANCELLATION_REASON_REQUIRED"
  | "QUEUE_RELATIONSHIP_INVALID"
  | "STAFF_NOT_FOUND"
  | "STAFF_INACTIVE"
  | "STAFF_SERVICE_INELIGIBLE"
  | "STAFF_ALREADY_ASSIGNED"
  | "STAFF_NOT_ASSIGNED"
  | "SAME_STAFF_REASSIGNMENT"
  | "INSUFFICIENT_PERMISSION";

export type QueueOperationFailureResult = {
  [Status in QueueOperationFailure]: { status: Status };
}[QueueOperationFailure];

export type TokenData = {
  id: string;
  number: number;
  prefix: string;
  display: string;
  status: string;
};

export type LaneContext = {
  session: { id: string; status: string };
  sessionLane: {
    id: string;
    sessionId: string;
    laneId: string;
    capacity: number;
    reservedCount: number;
    lastQueuePositionSequence: number;
    tokenPrefix: string;
    isPaused: boolean;
  };
  lane: { id: string; kind: string; name: string | null; isActive: boolean };
};

export type LaneContextResult =
  | { status: "LOCKED"; context: LaneContext }
  | QueueOperationFailureResult;

export type EntryContext = LaneContext & {
  entry: {
    id: string;
    customerId: string;
    status: string;
    capacityReserved: boolean;
    capacityReleasedAt: Date | null;
    skipCount: number;
    calledAt: Date | null;
    responseDeadline: Date | null;
    presenceConfirmedAt: Date | null;
    assignedStaffId: string | null;
    assignedAt: Date | null;
    serviceStartedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    cancellationReason: string | null;
    noShowAt: Date | null;
    services: Array<{ branchServiceId: string }>;
    token: {
      id: string;
      tokenNumber: number;
      tokenLetter: string;
      tokenDisplay: string;
      status: string;
    } | null;
  };
};

export type EntryContextResult =
  | { status: "LOCKED"; context: EntryContext }
  | QueueOperationFailureResult;

export type LockContextOptions = {
  allowClosedSession?: boolean;
  allowInactiveLane?: boolean;
  skipLockedEntry?: boolean;
};

export const activeSessionStatuses = ["open", "stopping_incoming"] as const;

export const actorFields = (actor: QueueAuditActor) => {
  if ("actorType" in actor) {
    return actor.actorType === "SYSTEM"
      ? {
          actorType: "SYSTEM" as const,
          actorUserId: null,
          actorStaffId: null,
        }
      : {
          actorType: "OTHER_USER" as const,
          actorUserId: actor.userId,
          actorStaffId: null,
        };
  }

  return {
    actorType: actor.branchStaffId
      ? ("BRANCH_STAFF" as const)
      : ("BUSINESS_OWNER" as const),
    actorUserId: actor.branchStaffId ? null : actor.userId,
    actorStaffId: actor.branchStaffId,
  };
};

export const tokenData = (
  token: {
    id: string;
    tokenNumber: number;
    tokenLetter: string;
    tokenDisplay: string;
    status: string;
  },
): TokenData => ({
  id: token.id,
  number: token.tokenNumber,
  prefix: token.tokenLetter,
  display: token.tokenDisplay,
  status: token.status,
});

export const lockLaneContext = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  sessionId: string,
  sessionLaneId: string,
  laneId: string,
  options: LockContextOptions = {},
): Promise<LaneContextResult> => {
  const sessions = await transaction.$queryRaw<
    Array<{ id: string; status: string }>
  >`
    SELECT "id", "status"
    FROM "queue_sessions"
    WHERE "id" = ${sessionId}
      AND "branch_id" = ${branchId}
    FOR SHARE
  `;
  const session = sessions[0];
  if (!session) return { status: "QUEUE_SESSION_UNAVAILABLE" };
  if (
    !options.allowClosedSession &&
    !activeSessionStatuses.includes(
      session.status as (typeof activeSessionStatuses)[number],
    )
  ) {
    return session.status === "closed"
      ? { status: "SESSION_CLOSED" }
      : { status: "QUEUE_SESSION_UNAVAILABLE" };
  }

  const sessionLanes = await transaction.$queryRaw<
    Array<{
      id: string;
      session_id: string;
      lane_id: string;
      capacity: number;
      reserved_count: number;
      last_queue_position_sequence: number;
      token_prefix: string;
      is_paused: boolean;
    }>
  >`
    SELECT "id", "session_id", "lane_id", "capacity", "reserved_count",
           "last_queue_position_sequence", "token_prefix", "is_paused"
    FROM "queue_session_lanes"
    WHERE "id" = ${sessionLaneId}
      AND "session_id" = ${sessionId}
      AND "lane_id" = ${laneId}
      AND "branch_id" = ${branchId}
    FOR UPDATE
  `;
  const sessionLane = sessionLanes[0];
  if (!sessionLane) return { status: "QUEUE_SESSION_UNAVAILABLE" };

  const lanes = await transaction.$queryRaw<
    Array<{ id: string; kind: string; name: string | null; is_active: boolean }>
  >`
    SELECT "id", "kind"::text AS kind, "name", "is_active"
    FROM "queue_lanes"
    WHERE "id" = ${laneId}
      AND "branch_id" = ${branchId}
    FOR SHARE
  `;
  const lane = lanes[0];
  if (!lane) return { status: "LANE_NOT_FOUND" };
  if (!options.allowInactiveLane && !lane.is_active) {
    return { status: "LANE_UNAVAILABLE" };
  }

  return {
    status: "LOCKED",
    context: {
      session,
      sessionLane: {
        id: sessionLane.id,
        sessionId: sessionLane.session_id,
        laneId: sessionLane.lane_id,
        capacity: sessionLane.capacity,
        reservedCount: sessionLane.reserved_count,
        lastQueuePositionSequence: sessionLane.last_queue_position_sequence,
        tokenPrefix: sessionLane.token_prefix,
        isPaused: sessionLane.is_paused,
      },
      lane: {
        id: lane.id,
        kind: lane.kind,
        name: lane.name,
        isActive: lane.is_active,
      },
    },
  };
};

export const lockEntryContext = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  entryId: string,
  options: LockContextOptions = {},
): Promise<EntryContextResult> => {
  const entryReference = await transaction.queueEntry.findFirst({
    where: { id: entryId, branchId },
    select: { queueLaneId: true, sessionLaneId: true },
  });
  if (!entryReference) return { status: "ENTRY_NOT_FOUND" };

  const laneReference = await transaction.queueSessionLane.findFirst({
    where: {
      id: entryReference.sessionLaneId,
      laneId: entryReference.queueLaneId,
      branchId,
    },
    select: { id: true, sessionId: true, laneId: true },
  });
  if (!laneReference) return { status: "QUEUE_RELATIONSHIP_INVALID" };

  const lockedLane = await lockLaneContext(
    transaction,
    branchId,
    laneReference.sessionId,
    laneReference.id,
    laneReference.laneId,
    options,
  );
  if (lockedLane.status !== "LOCKED") return lockedLane;

  const lockedEntries = options.skipLockedEntry
    ? await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "queue_entries"
        WHERE "id" = ${entryId}
          AND "branch_id" = ${branchId}
          AND "session_lane_id" = ${laneReference.id}
          AND "queue_lane_id" = ${laneReference.laneId}
        FOR UPDATE SKIP LOCKED
      `
    : await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "queue_entries"
        WHERE "id" = ${entryId}
          AND "branch_id" = ${branchId}
          AND "session_lane_id" = ${laneReference.id}
          AND "queue_lane_id" = ${laneReference.laneId}
        FOR UPDATE
      `;
  if (lockedEntries.length !== 1) return { status: "ENTRY_NOT_FOUND" };

  const entry = await transaction.queueEntry.findFirst({
    where: { id: entryId, branchId },
    select: {
      id: true,
      customerId: true,
      status: true,
      capacityReserved: true,
      capacityReleasedAt: true,
      skipCount: true,
      calledAt: true,
      presenceConfirmationDeadlineAt: true,
      presenceConfirmedAt: true,
      assignedStaffId: true,
      assignedAt: true,
      serviceStartedAt: true,
      completedAt: true,
      cancelledAt: true,
      cancellationReason: true,
      noShowAt: true,
      services: {
        orderBy: { serviceOrder: "asc" },
        select: { branchServiceId: true },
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
  if (!entry) return { status: "ENTRY_NOT_FOUND" };

  return {
    status: "LOCKED",
    context: {
      ...lockedLane.context,
      entry: {
        id: entry.id,
        customerId: entry.customerId,
        status: entry.status,
        capacityReserved: entry.capacityReserved,
        capacityReleasedAt: entry.capacityReleasedAt,
        skipCount: entry.skipCount,
        calledAt: entry.calledAt,
        responseDeadline: entry.presenceConfirmationDeadlineAt,
        presenceConfirmedAt: entry.presenceConfirmedAt,
        assignedStaffId: entry.assignedStaffId,
        assignedAt: entry.assignedAt,
        serviceStartedAt: entry.serviceStartedAt,
        completedAt: entry.completedAt,
        cancelledAt: entry.cancelledAt,
        cancellationReason: entry.cancellationReason,
        noShowAt: entry.noShowAt,
        services: entry.services,
        token: entry.token,
      },
    },
  };
};

export const recordEntryEvent = async (
  transaction: Prisma.TransactionClient,
  entryId: string,
  actor: QueueAuditActor,
  action: (typeof QueueEntryAction)[keyof typeof QueueEntryAction],
  previousStatus: (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus] | null,
  newStatus: (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus],
  options: {
    reason?: string;
    metadata?: Prisma.InputJsonValue;
  } = {},
) => {
  await transaction.queueEntryEvent.create({
    data: {
      queueEntryId: entryId,
      previousStatus,
      newStatus,
      action,
      ...actorFields(actor),
      ...(options.reason ? { reason: options.reason } : {}),
      ...(options.metadata !== undefined ? { metadata: options.metadata } : {}),
    },
  });
};

/** Atomically releases one reserved capacity slot while guarding against negative counts. */
export const releaseReservedLaneCapacity = async (
  transaction: Prisma.TransactionClient,
  input: {
    sessionId: string;
    sessionLaneId: string;
    branchId: string;
    releasedAt: Date;
  },
): Promise<number> => {
  const updatedLanes = await transaction.$queryRaw<
    Array<{ reserved_count: number }>
  >`
    UPDATE "queue_session_lanes"
    SET "reserved_count" = "reserved_count" - 1,
        "updated_at" = ${input.releasedAt}
    WHERE "id" = ${input.sessionLaneId}::uuid
      AND "session_id" = ${input.sessionId}::uuid
      AND "branch_id" = ${input.branchId}::uuid
      AND "reserved_count" > 0
    RETURNING "reserved_count"
  `;
  const updatedLane = updatedLanes[0];
  if (!updatedLane) {
    throw new Error(
      "Queue session lane capacity underflow during capacity release.",
    );
  }
  return updatedLane.reserved_count;
};

/** Transitions an entry's token status and appends the matching token lifecycle event. */
export const transitionEntryTokenStatus = async (
  transaction: Prisma.TransactionClient,
  input: {
    tokenId: string;
    entryId: string;
    sessionLaneId: string;
    expectedStatus: string;
    nextStatus: string;
  },
): Promise<TokenData> => {
  const updatedTokens = await transaction.$queryRaw<
    Array<{
      id: string;
      token_number: number;
      token_letter: string;
      token_display: string;
      status: string;
    }>
  >`
    UPDATE "queue_tokens"
    SET "status" = ${input.nextStatus}
    WHERE "id" = ${input.tokenId}::uuid
      AND "queue_entry_id" = ${input.entryId}::uuid
      AND "session_lane_id" = ${input.sessionLaneId}::uuid
      AND "status" = ${input.expectedStatus}
    RETURNING "id", "token_number", "token_letter", "token_display", "status"
  `;
  const updatedToken = updatedTokens[0];
  if (!updatedToken) {
    throw new Error("Queue token changed during status transition.");
  }

  await transaction.queueTokenEvent.create({
    data: {
      queueTokenId: updatedToken.id,
      previousStatus: input.expectedStatus,
      newStatus: input.nextStatus,
    },
  });

  return {
    id: updatedToken.id,
    number: updatedToken.token_number,
    prefix: updatedToken.token_letter,
    display: updatedToken.token_display,
    status: updatedToken.status,
  };
};

/** Atomically reserves one lane capacity slot and advances waiting and queue-position sequences. */
export const reserveSessionLaneCapacitySlot = async (
  transaction: Prisma.TransactionClient,
  input: {
    sessionId: string;
    sessionLaneId: string;
    branchId: string;
  },
): Promise<{
  reservedCount: number;
  waitingSequence: number;
  queuePositionSequence: number;
} | null> => {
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
        "updated_at" = (clock_timestamp() AT TIME ZONE 'UTC')
    WHERE "id" = ${input.sessionLaneId}::uuid
      AND "session_id" = ${input.sessionId}::uuid
      AND "branch_id" = ${input.branchId}::uuid
      AND "is_paused" = false
      AND "reserved_count" < "capacity"
    RETURNING "reserved_count", "last_waiting_sequence",
              "last_queue_position_sequence"
  `;
  const row = reservations[0];
  if (!row) return null;
  return {
    reservedCount: row.reserved_count,
    waitingSequence: row.last_waiting_sequence,
    queuePositionSequence: row.last_queue_position_sequence,
  };
};

/** Acquires PostgreSQL transaction advisory lock matching trigger branch lock order. */
export const acquireBranchQueueLock = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
): Promise<void> => {
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${branchId}::text, 0))
  `;
};

/** Validates and canonicalizes an IANA timezone name via PostgreSQL pg_timezone_names. */
export const resolveValidBranchTimezone = async (
  transaction: Prisma.TransactionClient,
  rawTimezone: string | null | undefined,
): Promise<string | null> => {
  const trimmed = rawTimezone?.trim();
  if (!trimmed) return null;
  const rows = await transaction.$queryRaw<Array<{ name: string }>>`
    SELECT "name"
    FROM pg_timezone_names
    WHERE lower("name") = lower(${trimmed})
    LIMIT 1
  `;
  return rows[0]?.name ?? null;
};
