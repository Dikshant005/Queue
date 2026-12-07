import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  notifyQueuePresenceConfirmed,
  notifyQueueTokenCalled,
  notifyQueueTokenSkipped,
} from "./notification_events.js";
import {
  activeSessionStatuses,
  lockEntryContext,
  lockLaneContext,
  recordEntryEvent,
  tokenData,
  type LaneContext,
  type QueueOperationActor,
  type QueueOperationFailureResult,
  type TokenData,
} from "./queue_lifecycle_helpers.js";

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
        customer_id: string;
        skip_count: number;
        capacity_reserved: boolean;
        token_id: string | null;
        token_number: number | null;
        token_prefix: string | null;
        token_display: string | null;
        token_status: string | null;
      }>
    >`
      SELECT entry."id",
             entry."customer_id",
             entry."skip_count",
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
    );
    await transaction.queueTokenEvent.create({
      data: {
        queueTokenId: updatedToken.id,
        previousStatus: "waiting",
        newStatus: "called",
      },
    });

    await notifyQueueTokenCalled(transaction, {
      userId: candidate.customer_id,
      branchId,
      queueEntryId: candidate.id,
      tokenDisplay: updatedToken.token_display,
      skipCount: candidate.skip_count,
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
      { reason: reason ?? undefined },
    );
    await transaction.queueTokenEvent.create({
      data: {
        queueTokenId: updatedToken.id,
        previousStatus: "called",
        newStatus: "waiting",
      },
    });

    await notifyQueueTokenSkipped(transaction, {
      userId: entry.customerId,
      branchId,
      queueEntryId: entry.id,
      tokenDisplay: updatedToken.token_display,
      skipCount: updatedEntries[0].skip_count,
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

    await notifyQueuePresenceConfirmed(transaction, {
      userId: entry.customerId,
      branchId,
      queueEntryId: entry.id,
      tokenDisplay: updatedToken.token_display,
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
