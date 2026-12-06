import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";

type QueueOperationActor = {
  userId: string;
  branchStaffId: string | null;
};

type QueueOperationFailure =
  | "ENTRY_NOT_FOUND"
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
  | "QUEUE_RELATIONSHIP_INVALID";

type QueueOperationFailureResult = {
  [Status in QueueOperationFailure]: { status: Status };
}[QueueOperationFailure];

type TokenData = {
  id: string;
  number: number;
  prefix: string;
  display: string;
  status: string;
};

type LaneContext = {
  session: { id: string; status: string };
  sessionLane: {
    id: string;
    sessionId: string;
    laneId: string;
    capacity: number;
    lastQueuePositionSequence: number;
    isPaused: boolean;
  };
  lane: { id: string; name: string | null; isActive: boolean };
};

type LaneContextResult =
  | { status: "LOCKED"; context: LaneContext }
  | QueueOperationFailureResult;

type EntryContext = LaneContext & {
  entry: {
    id: string;
    status: string;
    capacityReserved: boolean;
    skipCount: number;
    calledAt: Date | null;
    responseDeadline: Date | null;
    presenceConfirmedAt: Date | null;
    token: {
      id: string;
      tokenNumber: number;
      tokenLetter: string;
      tokenDisplay: string;
      status: string;
    } | null;
  };
};

type EntryContextResult =
  | { status: "LOCKED"; context: EntryContext }
  | QueueOperationFailureResult;

type CallNextData = {
  token: TokenData;
  entry: { id: string; status: "CALLED" };
  lane: { id: string; name: string | null };
  session: { id: string; status: string };
  calledAt: Date;
  responseDeadline: Date;
};

type SkipData = {
  token: TokenData;
  entry: { id: string; status: "WAITING" };
  queuePosition: number;
};

type PresenceData = {
  token: TokenData;
  entry: { id: string; status: "READY_FOR_SERVICE" };
  confirmedAt: Date;
};

const activeSessionStatuses = ["open", "stopping_incoming"] as const;

const actorFields = (actor: QueueOperationActor) => ({
  actorType: actor.branchStaffId ? ("BRANCH_STAFF" as const) : ("BUSINESS_OWNER" as const),
  actorUserId: actor.branchStaffId ? null : actor.userId,
  actorStaffId: actor.branchStaffId,
});

const tokenData = (
  token: NonNullable<EntryContext["entry"]["token"]>,
): TokenData => ({
  id: token.id,
  number: token.tokenNumber,
  prefix: token.tokenLetter,
  display: token.tokenDisplay,
  status: token.status,
});

const lockLaneContext = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  sessionId: string,
  sessionLaneId: string,
  laneId: string,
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
  if (!activeSessionStatuses.includes(session.status as (typeof activeSessionStatuses)[number])) {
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
      last_queue_position_sequence: number;
      is_paused: boolean;
    }>
  >`
    SELECT "id", "session_id", "lane_id", "capacity",
           "last_queue_position_sequence", "is_paused"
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
    Array<{ id: string; name: string | null; is_active: boolean }>
  >`
    SELECT "id", "name", "is_active"
    FROM "queue_lanes"
    WHERE "id" = ${laneId}
      AND "branch_id" = ${branchId}
    FOR SHARE
  `;
  const lane = lanes[0];
  if (!lane) return { status: "LANE_NOT_FOUND" };
  if (!lane.is_active) return { status: "LANE_UNAVAILABLE" };

  return {
    status: "LOCKED",
    context: {
      session,
      sessionLane: {
        id: sessionLane.id,
        sessionId: sessionLane.session_id,
        laneId: sessionLane.lane_id,
        capacity: sessionLane.capacity,
        lastQueuePositionSequence: sessionLane.last_queue_position_sequence,
        isPaused: sessionLane.is_paused,
      },
      lane: { id: lane.id, name: lane.name, isActive: lane.is_active },
    },
  };
};

const lockEntryContext = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  entryId: string,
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
  );
  if (lockedLane.status !== "LOCKED") return lockedLane;

  const lockedEntries = await transaction.$queryRaw<Array<{ id: string }>>`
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
      status: true,
      capacityReserved: true,
      skipCount: true,
      calledAt: true,
      presenceConfirmationDeadlineAt: true,
      presenceConfirmedAt: true,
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
        status: entry.status,
        capacityReserved: entry.capacityReserved,
        skipCount: entry.skipCount,
        calledAt: entry.calledAt,
        responseDeadline: entry.presenceConfirmationDeadlineAt,
        presenceConfirmedAt: entry.presenceConfirmedAt,
        token: entry.token,
      },
    },
  };
};

const recordEntryEvent = async (
  transaction: Prisma.TransactionClient,
  entryId: string,
  actor: QueueOperationActor,
  action: "CALLED" | "SKIPPED" | "PRESENCE_CONFIRMED",
  previousStatus: "WAITING" | "CALLED",
  newStatus: "CALLED" | "WAITING" | "READY_FOR_SERVICE",
  reason?: string,
) => {
  await transaction.queueEntryEvent.create({
    data: {
      queueEntryId: entryId,
      previousStatus,
      newStatus,
      action,
      ...actorFields(actor),
      ...(reason ? { reason } : {}),
    },
  });
};

const getActiveLaneForCall = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  laneId: string,
): Promise<
  | { status: "LOCKED"; context: LaneContext }
  | QueueOperationFailureResult
> => {
  const lane = await transaction.queueLane.findFirst({
    where: { id: laneId, branchId },
    select: { id: true },
  });
  if (!lane) return { status: "LANE_NOT_FOUND" };

  const activeSession = await transaction.queueSession.findFirst({
    where: {
      branchId,
      status: { in: [...activeSessionStatuses] },
    },
    orderBy: { startsAt: "desc" },
    select: { id: true },
  });
  if (!activeSession) {
    const closedSession = await transaction.queueSession.findFirst({
      where: { branchId, status: "closed" },
      orderBy: { startsAt: "desc" },
      select: { id: true },
    });
    return closedSession
      ? { status: "SESSION_CLOSED" }
      : { status: "QUEUE_SESSION_UNAVAILABLE" };
  }

  const sessionLane = await transaction.queueSessionLane.findFirst({
    where: {
      sessionId: activeSession.id,
      laneId,
      branchId,
    },
    select: { id: true },
  });
  if (!sessionLane) return { status: "QUEUE_SESSION_UNAVAILABLE" };

  return lockLaneContext(
    transaction,
    branchId,
    activeSession.id,
    sessionLane.id,
    laneId,
  );
};

export const callNextQueueEntry = async (
  branchId: string,
  laneId: string,
  actor: QueueOperationActor,
): Promise<
  | { status: "CALLED"; data: CallNextData }
  | QueueOperationFailureResult
> =>
  prisma.$transaction(async (transaction) => {
    const laneResult = await getActiveLaneForCall(transaction, branchId, laneId);
    if (laneResult.status !== "LOCKED") return laneResult;
    const { context } = laneResult;
    if (context.sessionLane.isPaused) return { status: "LANE_PAUSED" };

    const candidates = await transaction.$queryRaw<
      Array<{
        id: string;
        capacity_reserved: boolean;
        token_id: string | null;
        token_number: number | null;
        token_prefix: string | null;
        token_display: string | null;
        token_status: string | null;
      }>
    >`
      SELECT entry."id",
             entry."capacity_reserved",
             token."id" AS token_id,
             token."token_number",
             token."token_letter" AS token_prefix,
             token."token_display",
             token."status" AS token_status
      FROM "queue_entries" AS entry
      LEFT JOIN "queue_tokens" AS token
        ON token."queue_entry_id" = entry."id"
       AND token."session_lane_id" = entry."session_lane_id"
      WHERE entry."session_lane_id" = ${context.sessionLane.id}
        AND entry."status" = 'WAITING'
      ORDER BY
        CASE WHEN entry."queue_position_sequence" IS NULL THEN 0 ELSE 1 END,
        entry."queue_position_sequence" ASC NULLS LAST,
        CASE WHEN entry."waiting_sequence" IS NULL THEN 0 ELSE 1 END,
        entry."waiting_sequence" ASC NULLS LAST,
        COALESCE(entry."approved_at", entry."created_at") ASC,
        entry."created_at" ASC,
        entry."id" ASC
      LIMIT 1
      FOR UPDATE OF entry
    `;
    const candidate = candidates[0];
    if (!candidate) return { status: "NO_WAITING_TOKEN" };
    if (!candidate.capacity_reserved) {
      return { status: "CAPACITY_NOT_RESERVED" };
    }
    if (!candidate.token_id) return { status: "NO_ISSUED_TOKEN" };
    if (candidate.token_status !== "waiting") {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const activeCalls = await transaction.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::INTEGER AS count
      FROM "queue_entries"
      WHERE "session_lane_id" = ${context.sessionLane.id}
        AND "status" = 'CALLED'
        AND "presence_confirmation_deadline_at" > clock_timestamp()
    `;
    if ((activeCalls[0]?.count ?? 0) >= context.sessionLane.capacity) {
      return { status: "CAPACITY_LIMIT_REACHED" };
    }

    const updatedEntries = await transaction.$queryRaw<
      Array<{ called_at: Date; response_deadline: Date }>
    >`
      WITH call_time AS (
        SELECT clock_timestamp() AS called_at
      )
      UPDATE "queue_entries" AS entry
      SET "status" = 'CALLED',
          "called_at" = call_time.called_at,
          "presence_confirmation_deadline_at" =
            call_time.called_at + INTERVAL '5 minutes',
          "updated_at" = call_time.called_at
      FROM call_time
      WHERE entry."id" = ${candidate.id}
        AND entry."session_lane_id" = ${context.sessionLane.id}
        AND entry."status" = 'WAITING'
        AND entry."capacity_reserved"
      RETURNING entry."called_at",
                entry."presence_confirmation_deadline_at" AS response_deadline
    `;
    const updatedEntry = updatedEntries[0];
    if (!updatedEntry) return { status: "INVALID_STATE_TRANSITION" };

    const updatedTokens = await transaction.$queryRaw<
      Array<{ id: string; token_number: number; token_letter: string; token_display: string; status: string }>
    >`
      UPDATE "queue_tokens"
      SET "status" = 'called',
          "called_at" = ${updatedEntry.called_at}
      WHERE "id" = ${candidate.token_id}
        AND "queue_entry_id" = ${candidate.id}
        AND "session_lane_id" = ${context.sessionLane.id}
        AND "status" = 'waiting'
      RETURNING "id", "token_number", "token_letter", "token_display", "status"
    `;
    const updatedToken = updatedTokens[0];
    if (!updatedToken) throw new Error("Queue token changed during call-next.");

    await recordEntryEvent(
      transaction,
      candidate.id,
      actor,
      "CALLED",
      "WAITING",
      "CALLED",
      undefined,
    );
    await transaction.queueTokenEvent.create({
      data: {
        queueTokenId: updatedToken.id,
        previousStatus: "waiting",
        newStatus: "called",
      },
    });

    return {
      status: "CALLED",
      data: {
        token: {
          id: updatedToken.id,
          number: updatedToken.token_number,
          prefix: updatedToken.token_letter,
          display: updatedToken.token_display,
          status: updatedToken.status,
        },
        entry: { id: candidate.id, status: "CALLED" },
        lane: { id: context.lane.id, name: context.lane.name },
        session: context.session,
        calledAt: updatedEntry.called_at,
        responseDeadline: updatedEntry.response_deadline,
      },
    };
  });

export const skipCalledQueueEntry = async (
  branchId: string,
  entryId: string,
  actor: QueueOperationActor,
  reason: string | null,
): Promise<
  | { status: "SKIPPED"; data: SkipData }
  | QueueOperationFailureResult
> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockEntryContext(transaction, branchId, entryId);
    if (locked.status !== "LOCKED") return locked;
    const { context } = locked;
    const { entry } = context;
    if (entry.status !== "CALLED") return { status: "ENTRY_NOT_CALLED" };
    if (!entry.capacityReserved) return { status: "CAPACITY_NOT_RESERVED" };
    if (!entry.token) return { status: "NO_ISSUED_TOKEN" };
    if (entry.token.status !== "called") {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const positions = await transaction.$queryRaw<
      Array<{ last_queue_position_sequence: number }>
    >`
      UPDATE "queue_session_lanes"
      SET "last_queue_position_sequence" =
            "last_queue_position_sequence" + 1,
          "updated_at" = clock_timestamp()
      WHERE "id" = ${context.sessionLane.id}
        AND "session_id" = ${context.session.id}
        AND "branch_id" = ${branchId}
      RETURNING "last_queue_position_sequence"
    `;
    const queuePosition = positions[0]?.last_queue_position_sequence;
    if (queuePosition === undefined) {
      throw new Error("Queue position counter changed during skip.");
    }

    const updatedEntries = await transaction.$queryRaw<Array<{ skip_count: number }>>`
      UPDATE "queue_entries"
      SET "status" = 'WAITING',
          "queue_position_sequence" = ${queuePosition},
          "skip_count" = "skip_count" + 1,
          "presence_confirmation_deadline_at" = NULL,
          "updated_at" = clock_timestamp()
      WHERE "id" = ${entry.id}
        AND "session_lane_id" = ${context.sessionLane.id}
        AND "status" = 'CALLED'
        AND "capacity_reserved"
      RETURNING "skip_count"
    `;
    if (!updatedEntries[0]) {
      throw new Error("Queue entry changed during skip.");
    }

    const updatedTokens = await transaction.$queryRaw<
      Array<{ id: string; token_number: number; token_letter: string; token_display: string; status: string }>
    >`
      UPDATE "queue_tokens"
      SET "status" = 'waiting'
      WHERE "id" = ${entry.token.id}
        AND "queue_entry_id" = ${entry.id}
        AND "session_lane_id" = ${context.sessionLane.id}
        AND "status" = 'called'
      RETURNING "id", "token_number", "token_letter", "token_display", "status"
    `;
    const updatedToken = updatedTokens[0];
    if (!updatedToken) throw new Error("Queue token changed during skip.");

    await recordEntryEvent(
      transaction,
      entry.id,
      actor,
      "SKIPPED",
      "CALLED",
      "WAITING",
      reason ?? undefined,
    );
    await transaction.queueTokenEvent.create({
      data: {
        queueTokenId: updatedToken.id,
        previousStatus: "called",
        newStatus: "waiting",
      },
    });

    return {
      status: "SKIPPED",
      data: {
        token: {
          id: updatedToken.id,
          number: updatedToken.token_number,
          prefix: updatedToken.token_letter,
          display: updatedToken.token_display,
          status: updatedToken.status,
        },
        entry: { id: entry.id, status: "WAITING" },
        queuePosition,
      },
    };
  });

export const confirmQueueEntryPresence = async (
  branchId: string,
  entryId: string,
  actor: QueueOperationActor,
): Promise<
  | { status: "CONFIRMED" | "ALREADY_CONFIRMED"; data: PresenceData }
  | QueueOperationFailureResult
> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockEntryContext(transaction, branchId, entryId);
    if (locked.status !== "LOCKED") return locked;
    const { context } = locked;
    const { entry } = context;

    if (entry.status === "READY_FOR_SERVICE" && entry.presenceConfirmedAt && entry.token) {
      return {
        status: "ALREADY_CONFIRMED",
        data: {
          token: tokenData(entry.token),
          entry: { id: entry.id, status: "READY_FOR_SERVICE" },
          confirmedAt: entry.presenceConfirmedAt,
        },
      };
    }
    if (entry.status !== "CALLED") {
      return { status: "ENTRY_NOT_CALLED" };
    }
    if (!entry.capacityReserved) return { status: "CAPACITY_NOT_RESERVED" };
    if (!entry.token) return { status: "NO_ISSUED_TOKEN" };
    if (entry.token.status !== "called") {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const updatedEntries = await transaction.$queryRaw<
      Array<{ presence_confirmed_at: Date }>
    >`
      WITH confirmation_time AS (
        SELECT clock_timestamp() AS confirmed_at
      )
      UPDATE "queue_entries" AS entry
      SET "status" = 'READY_FOR_SERVICE',
          "presence_confirmed_at" = confirmation_time.confirmed_at,
          "presence_confirmed_by_staff_id" = ${actor.branchStaffId}::uuid,
          "presence_confirmation_deadline_at" = NULL,
          "updated_at" = confirmation_time.confirmed_at
      FROM confirmation_time
      WHERE entry."id" = ${entry.id}
        AND entry."session_lane_id" = ${context.sessionLane.id}
        AND entry."status" = 'CALLED'
        AND entry."presence_confirmation_deadline_at" > confirmation_time.confirmed_at
        AND entry."capacity_reserved"
      RETURNING entry."presence_confirmed_at"
    `;
    const updatedEntry = updatedEntries[0];
    if (!updatedEntry) return { status: "RESPONSE_DEADLINE_EXPIRED" };

    const updatedTokens = await transaction.$queryRaw<
      Array<{ id: string; token_number: number; token_letter: string; token_display: string; status: string }>
    >`
      UPDATE "queue_tokens"
      SET "status" = 'ready_for_service'
      WHERE "id" = ${entry.token.id}
        AND "queue_entry_id" = ${entry.id}
        AND "session_lane_id" = ${context.sessionLane.id}
        AND "status" = 'called'
      RETURNING "id", "token_number", "token_letter", "token_display", "status"
    `;
    const updatedToken = updatedTokens[0];
    if (!updatedToken) {
      throw new Error("Queue token changed during presence confirmation.");
    }

    await recordEntryEvent(
      transaction,
      entry.id,
      actor,
      "PRESENCE_CONFIRMED",
      "CALLED",
      "READY_FOR_SERVICE",
    );
    await transaction.queueTokenEvent.create({
      data: {
        queueTokenId: updatedToken.id,
        previousStatus: "called",
        newStatus: "ready_for_service",
      },
    });

    return {
      status: "CONFIRMED",
      data: {
        token: {
          id: updatedToken.id,
          number: updatedToken.token_number,
          prefix: updatedToken.token_letter,
          display: updatedToken.token_display,
          status: updatedToken.status,
        },
        entry: { id: entry.id, status: "READY_FOR_SERVICE" },
        confirmedAt: updatedEntry.presence_confirmed_at,
      },
    };
  });
