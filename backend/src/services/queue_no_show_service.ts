import { prisma } from "../lib/prisma.js";
import { readNoShowWorkerConfig } from "../config/no_show_worker_config.js";
import { notifyQueueNoShow } from "./notification_events.js";
import {
  lockEntryContext,
  recordEntryEvent,
  releaseReservedLaneCapacity,
  transitionEntryTokenStatus,
} from "./queue_lifecycle_helpers.js";

const NO_SHOW_ADVISORY_NAMESPACE = 20260307;

export type NoShowEntryOutcome =
  | { status: "MARKED_NO_SHOW"; entryId: string; branchId: string }
  | {
      status:
        | "SKIPPED_LOCKED"
        | "SKIPPED_NOT_ELIGIBLE"
        | "SKIPPED_NOT_EXPIRED";
    };

export type NoShowBatchResult = {
  scannedCount: number;
  processedCount: number;
  skippedCount: number;
  failedCount: number;
};

export type NoShowLogger = {
  info: (payload: Record<string, unknown>) => void;
  error: (payload: Record<string, unknown>) => void;
};

const defaultLogger: NoShowLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

/** Transitions a single expired CALLED entry to NO_SHOW atomically under canonical locks. */
export const processExpiredNoShowEntry = async (
  entryId: string,
  branchId: string,
): Promise<NoShowEntryOutcome> =>
  prisma.$transaction(async (transaction) => {
    const lockAttempts = await transaction.$queryRaw<
      Array<{ acquired: boolean }>
    >`
      SELECT pg_try_advisory_xact_lock(
        ${NO_SHOW_ADVISORY_NAMESPACE},
        hashtext(${entryId}::text)
      ) AS acquired
    `;
    if (!lockAttempts[0]?.acquired) {
      return { status: "SKIPPED_LOCKED" };
    }

    const locked = await lockEntryContext(transaction, branchId, entryId, {
      allowClosedSession: true,
      allowInactiveLane: true,
      skipLockedEntry: true,
    });
    if (locked.status !== "LOCKED") {
      return { status: "SKIPPED_LOCKED" };
    }

    const { context } = locked;
    const { entry } = context;

    if (entry.status !== "CALLED") {
      return { status: "SKIPPED_NOT_ELIGIBLE" };
    }
    if (!entry.capacityReserved || !entry.token || entry.token.status !== "called") {
      throw new Error(
        `Inconsistent CALLED queue entry state during no-show processing for entry ${entry.id}.`,
      );
    }

    const updatedEntries = await transaction.$queryRaw<
      Array<{ no_show_at: Date }>
    >`
      WITH expiry_check AS (
        SELECT clock_timestamp() AS marked_at
      )
      UPDATE "queue_entries" AS entry
      SET "status" = 'NO_SHOW',
          "no_show_at" = expiry_check.marked_at,
          "presence_confirmation_deadline_at" = NULL,
          "capacity_reserved" = false,
          "capacity_released_at" = expiry_check.marked_at,
          "updated_at" = expiry_check.marked_at
      FROM expiry_check
      WHERE entry."id" = ${entry.id}::uuid
        AND entry."branch_id" = ${branchId}::uuid
        AND entry."session_lane_id" = ${context.sessionLane.id}::uuid
        AND entry."status" = 'CALLED'
        AND entry."capacity_reserved" = true
        AND entry."presence_confirmation_deadline_at" IS NOT NULL
        AND entry."presence_confirmation_deadline_at" <= expiry_check.marked_at
      RETURNING entry."no_show_at"
    `;
    const updatedEntry = updatedEntries[0];
    if (!updatedEntry) {
      return { status: "SKIPPED_NOT_EXPIRED" };
    }

    await releaseReservedLaneCapacity(transaction, {
      sessionId: context.session.id,
      sessionLaneId: context.sessionLane.id,
      branchId,
      releasedAt: updatedEntry.no_show_at,
    });

    await transitionEntryTokenStatus(transaction, {
      tokenId: entry.token.id,
      entryId: entry.id,
      sessionLaneId: context.sessionLane.id,
      expectedStatus: "called",
      nextStatus: "no_show",
    });

    await recordEntryEvent(
      transaction,
      entry.id,
      { actorType: "SYSTEM" },
      "NO_SHOW",
      "CALLED",
      "NO_SHOW",
      {
        metadata: {
          presenceConfirmationDeadlineAt:
            entry.responseDeadline?.toISOString() ?? null,
        },
      },
    );

    await notifyQueueNoShow(transaction, {
      userId: entry.customerId,
      branchId,
      queueEntryId: entry.id,
      tokenDisplay: entry.token.tokenDisplay,
    });

    return { status: "MARKED_NO_SHOW", entryId: entry.id, branchId };
  });

/** Polls and processes at most one bounded batch of database-expired CALLED queue entries. */
export const processExpiredNoShowBatch = async (
  options: {
    batchSize?: number;
    logger?: NoShowLogger;
  } = {},
): Promise<NoShowBatchResult> => {
  const logger = options.logger ?? defaultLogger;
  const batchSize =
    options.batchSize ?? readNoShowWorkerConfig().batchSize;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 500) {
    throw new Error("batchSize must be an integer between 1 and 500.");
  }

  const candidates = await prisma.$queryRaw<
    Array<{ id: string; branch_id: string }>
  >`
    SELECT entry."id", entry."branch_id"
    FROM "queue_entries" AS entry
    WHERE entry."status" = 'CALLED'
      AND entry."presence_confirmation_deadline_at" IS NOT NULL
      AND entry."presence_confirmation_deadline_at" <= clock_timestamp()
    ORDER BY entry."presence_confirmation_deadline_at" ASC, entry."id" ASC
    LIMIT ${batchSize}
  `;

  let processedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const candidate of candidates) {
    try {
      const outcome = await processExpiredNoShowEntry(
        candidate.id,
        candidate.branch_id,
      );
      if (outcome.status === "MARKED_NO_SHOW") {
        processedCount += 1;
      } else {
        skippedCount += 1;
      }
    } catch (error) {
      failedCount += 1;
      logger.error({
        event: "queue_no_show_entry_failed",
        entryId: candidate.id,
        branchId: candidate.branch_id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const result: NoShowBatchResult = {
    scannedCount: candidates.length,
    processedCount,
    skippedCount,
    failedCount,
  };

  if (processedCount > 0 || failedCount > 0) {
    logger.info({
      event: "queue_no_show_batch_completed",
      ...result,
    });
  }

  return result;
};
