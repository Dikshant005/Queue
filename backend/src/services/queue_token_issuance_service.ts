import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { notifyQueueTokenIssued } from "./notification_events.js";

type TokenIssuanceActor = {
  userId: string;
  branchStaffId: string | null;
};

export type TokenFailure =
  | "ENTRY_NOT_FOUND"
  | "ENTRY_NOT_WAITING"
  | "CAPACITY_NOT_RESERVED"
  | "QUEUE_SESSION_UNAVAILABLE"
  | "QUEUE_LANE_UNAVAILABLE"
  | "ENTRY_QUEUE_RELATIONSHIP_INVALID"
  | "TOKEN_PREFIX_NOT_CONFIGURED"
  | "FIFO_ORDER_VIOLATION";

type TokenFailureResult = {
  [Status in TokenFailure]: { status: Status };
}[TokenFailure];

export type IssuedTokenData = {
  token: {
    id: string;
    number: number;
    prefix: string;
    display: string;
    status: string;
  };
  entry: { id: string; status: "WAITING" };
  lane: { id: string; name: string };
  session: { id: string; status: string };
};

type TokenIssuanceResult =
  | { status: "ISSUED" | "ALREADY_ISSUED"; data: IssuedTokenData }
  | TokenFailureResult;

type LockedSessionLane = {
  id: string;
  session_id: string;
  lane_id: string;
  token_prefix: string;
};

type LockedEntry = {
  id: string;
  customerId: string;
  status: string;
  capacityReserved: boolean;
  queueLaneId: string;
  sessionLaneId: string;
  token: {
    id: string;
    tokenNumber: number;
    tokenLetter: string;
    tokenDisplay: string;
    status: string;
  } | null;
};

const existingTokenData = (
  entry: LockedEntry,
  token: NonNullable<LockedEntry["token"]>,
  lane: { id: string; name: string },
  session: { id: string; status: string },
): IssuedTokenData => ({
  token: {
    id: token.id,
    number: token.tokenNumber,
    prefix: token.tokenLetter,
    display: token.tokenDisplay,
    status: token.status,
  },
  entry: { id: entry.id, status: "WAITING" },
  lane: { id: lane.id, name: lane.name },
  session,
});

export const issueQueueEntryToken = async (
  branchId: string,
  entryId: string,
  actor: TokenIssuanceActor,
): Promise<TokenIssuanceResult> =>
  prisma.$transaction(async (transaction) => {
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
    if (!laneReference) {
      return { status: "ENTRY_QUEUE_RELATIONSHIP_INVALID" };
    }

    // Keep the approval lock order: session, session lane, then entry.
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

    const sessionLanes = await transaction.$queryRaw<LockedSessionLane[]>`
      SELECT "id", "session_id", "lane_id", "token_prefix"
      FROM "queue_session_lanes"
      WHERE "id" = ${entryReference.sessionLaneId}
        AND "session_id" = ${laneReference.sessionId}
        AND "lane_id" = ${entryReference.queueLaneId}
        AND "branch_id" = ${branchId}
      FOR UPDATE
    `;
    const sessionLane = sessionLanes[0];
    if (!sessionLane) {
      return { status: "ENTRY_QUEUE_RELATIONSHIP_INVALID" };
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
        capacityReserved: true,
        queueLaneId: true,
        sessionLaneId: true,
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
    if (
      !entry ||
      entry.sessionLaneId !== entryReference.sessionLaneId ||
      entry.queueLaneId !== entryReference.queueLaneId ||
      sessionLane.lane_id !== entry.queueLaneId
    ) {
      return { status: "ENTRY_QUEUE_RELATIONSHIP_INVALID" };
    }

    const session = sessions[0];
    if (!session || (session.status !== "open" && session.status !== "stopping_incoming")) {
      return { status: "QUEUE_SESSION_UNAVAILABLE" };
    }

    if (entry.status !== "WAITING") {
      return { status: "ENTRY_NOT_WAITING" };
    }
    if (!entry.capacityReserved) {
      return { status: "CAPACITY_NOT_RESERVED" };
    }

    const lane = await transaction.queueLane.findFirst({
      where: { id: entry.queueLaneId, branchId },
      select: { id: true, name: true },
    });
    if (!lane) return { status: "QUEUE_LANE_UNAVAILABLE" };
    const laneName = lane.name;
    if (!laneName) return { status: "QUEUE_LANE_UNAVAILABLE" };

    if (entry.token) {
      const data = existingTokenData(
        entry,
        entry.token,
        { id: lane.id, name: laneName },
        session,
      );
      return { status: "ALREADY_ISSUED", data };
    }

    return allocateTokenForLockedEntry(transaction, {
      branchId,
      session,
      sessionLane: {
        id: sessionLane.id,
        sessionId: sessionLane.session_id,
        tokenPrefix: sessionLane.token_prefix,
      },
      lane: { id: lane.id, name: laneName },
      entry: { id: entry.id, customerId: entry.customerId },
      actor,
      enforceFifoOrder: true,
    });
  });

/** Allocates the next lane token and records TOKEN_ALLOCATED inside an already-locked queue transaction. */
export const allocateTokenForLockedEntry = async (
  transaction: Prisma.TransactionClient,
  input: {
    branchId: string;
    session: { id: string; status: string };
    sessionLane: { id: string; sessionId: string; tokenPrefix: string };
    lane: { id: string; name: string };
    entry: { id: string; customerId: string };
    actor: TokenIssuanceActor;
    enforceFifoOrder: boolean;
  },
): Promise<{ status: "ISSUED"; data: IssuedTokenData } | TokenFailureResult> => {
  if (!input.sessionLane.tokenPrefix.trim()) {
    return { status: "TOKEN_PREFIX_NOT_CONFIGURED" };
  }

  if (input.enforceFifoOrder) {
    const oldestEligibleEntries = await transaction.$queryRaw<
      Array<{ id: string }>
    >`
      SELECT entry."id"
      FROM "queue_entries" AS entry
      WHERE entry."session_lane_id" = ${input.sessionLane.id}
        AND entry."status" = 'WAITING'
        AND entry."capacity_reserved"
        AND NOT EXISTS (
          SELECT 1
          FROM "queue_tokens" AS token
          WHERE token."queue_entry_id" = entry."id"
            AND token."session_lane_id" = entry."session_lane_id"
        )
      -- Null sequences are legacy approvals; preserve their order by approval time,
      -- then reuse the existing createdAt/id stable tie-breaker.
      ORDER BY
        CASE WHEN entry."waiting_sequence" IS NULL THEN 0 ELSE 1 END,
        entry."waiting_sequence" ASC NULLS LAST,
        COALESCE(entry."approved_at", entry."created_at") ASC,
        entry."created_at" ASC,
        entry."id" ASC
      LIMIT 1
    `;
    if (oldestEligibleEntries[0]?.id !== input.entry.id) {
      return { status: "FIFO_ORDER_VIOLATION" };
    }
  }

  const counters = await transaction.$queryRaw<
    Array<{ last_token_number: number }>
  >`
    UPDATE "queue_session_lanes"
    SET "last_token_number" = "last_token_number" + 1,
        "updated_at" = CURRENT_TIMESTAMP
    WHERE "id" = ${input.sessionLane.id}
      AND "session_id" = ${input.sessionLane.sessionId}
      AND "branch_id" = ${input.branchId}
    RETURNING "last_token_number"
  `;
  const tokenNumber = counters[0]?.last_token_number;
  if (tokenNumber === undefined) {
    return { status: "QUEUE_SESSION_UNAVAILABLE" };
  }

  const prefix = input.sessionLane.tokenPrefix;
  const tokenDisplay = `${prefix}${tokenNumber}`;
  const token = await transaction.queueToken.create({
    data: {
      queueSessionId: input.session.id,
      userId: input.entry.customerId,
      tokenNumber,
      tokenLetter: prefix,
      tokenDisplay,
      status: "waiting",
      origin: "QUEUE_ENTRY",
      queueEntryId: input.entry.id,
      sessionLaneId: input.sessionLane.id,
    },
    select: {
      id: true,
      tokenNumber: true,
      tokenLetter: true,
      tokenDisplay: true,
      status: true,
    },
  });

  await transaction.queueEntryEvent.create({
    data: {
      queueEntryId: input.entry.id,
      previousStatus: "WAITING",
      newStatus: "WAITING",
      action: "TOKEN_ALLOCATED",
      actorType: input.actor.branchStaffId ? "BRANCH_STAFF" : "BUSINESS_OWNER",
      actorUserId: input.actor.branchStaffId ? null : input.actor.userId,
      actorStaffId: input.actor.branchStaffId,
    },
  });

  await notifyQueueTokenIssued(transaction, {
    userId: input.entry.customerId,
    branchId: input.branchId,
    queueEntryId: input.entry.id,
    tokenId: token.id,
    tokenDisplay: token.tokenDisplay,
  });

  return {
    status: "ISSUED",
    data: {
      token: {
        id: token.id,
        number: token.tokenNumber,
        prefix: token.tokenLetter,
        display: token.tokenDisplay,
        status: token.status,
      },
      entry: { id: input.entry.id, status: "WAITING" },
      lane: input.lane,
      session: input.session,
    },
  };
};
