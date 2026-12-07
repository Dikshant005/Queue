import { readNoShowWorkerConfig } from "../config/no_show_worker_config.js";
import { prisma } from "../lib/prisma.js";
import { notifyQueueRequestDeclined } from "./notification_events.js";
import {
  lockEntryContext,
  recordEntryEvent,
} from "./queue_lifecycle_helpers.js";
import type {
  NoShowBatchResult,
  NoShowLogger,
} from "./queue_no_show_service.js";

const BRANCH_CLOSE_ADVISORY_NAMESPACE = 20260308;
export const BRANCH_CLOSED_DECLINE_REASON = "BRANCH_CLOSED";

export type BranchCloseEntryOutcome =
  | { status: "DECLINED_BRANCH_CLOSED"; entryId: string; branchId: string }
  | {
      status:
        | "SKIPPED_LOCKED"
        | "SKIPPED_NOT_ELIGIBLE"
        | "SKIPPED_NOT_DUE";
    };

const defaultLogger: NoShowLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

/**
 * Automatically declines one PENDING_APPROVAL entry for a branch whose active session
 * closing time (in its IANA timezone) has passed, using SYSTEM actor and BRANCH_CLOSED reason.
 */
export const processClosingPendingEntry = async (
  entryId: string,
  branchId: string,
): Promise<BranchCloseEntryOutcome> =>
  prisma.$transaction(async (transaction) => {
    const lockAttempts = await transaction.$queryRaw<
      Array<{ acquired: boolean }>
    >`
      SELECT pg_try_advisory_xact_lock(
        ${BRANCH_CLOSE_ADVISORY_NAMESPACE},
        hashtext(${entryId}::text)
      ) AS acquired
    `;
    if (!lockAttempts[0]?.acquired) {
      return { status: "SKIPPED_LOCKED" };
    }

    const locked = await lockEntryContext(transaction, branchId, entryId, {
      allowInactiveLane: true,
      skipLockedEntry: true,
    });
    if (locked.status !== "LOCKED") {
      return { status: "SKIPPED_LOCKED" };
    }

    const { context } = locked;
    const { entry } = context;
    if (entry.status !== "PENDING_APPROVAL") {
      return { status: "SKIPPED_NOT_ELIGIBLE" };
    }
    if (entry.capacityReserved) {
      throw new Error(
        `Inconsistent reserved capacity on PENDING_APPROVAL entry ${entry.id}.`,
      );
    }

    const updated = await transaction.$queryRaw<Array<{ declined_at: Date }>>`
      WITH close_check AS (
        SELECT (clock_timestamp() AT TIME ZONE 'UTC') AS declined_at_utc,
               clock_timestamp() AS now_tstz
      )
      UPDATE "queue_entries" AS entry
      SET "status" = 'DECLINED',
          "declined_at" = close_check.declined_at_utc,
          "declined_by_staff_id" = NULL,
          "decline_reason" = ${BRANCH_CLOSED_DECLINE_REASON},
          "updated_at" = close_check.declined_at_utc
      FROM close_check,
           "queue_sessions" AS session,
           "queue_branch_configurations" AS config
      WHERE entry."id" = ${entry.id}::uuid
        AND entry."branch_id" = ${branchId}::uuid
        AND entry."session_lane_id" = ${context.sessionLane.id}::uuid
        AND entry."status" = 'PENDING_APPROVAL'
        AND entry."capacity_reserved" = false
        AND session."id" = ${context.session.id}::uuid
        AND session."branch_id" = ${branchId}::uuid
        AND session."status" IN ('open', 'stopping_incoming')
        AND config."branch_id" = ${branchId}::uuid
        AND config."timezone" IS NOT NULL
        AND btrim(config."timezone") <> ''
        AND config."closing_time" IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM pg_timezone_names AS tz
          WHERE tz."name" = config."timezone"
        )
        AND COALESCE(
          session."branch_close_at" AT TIME ZONE 'UTC',
          (
            (
              (
                ((COALESCE(session."opened_at", session."starts_at") AT TIME ZONE 'UTC') AT TIME ZONE config."timezone")::date::timestamp
              ) + config."closing_time"
            ) AT TIME ZONE config."timezone"
          )
        ) <= close_check.now_tstz
      RETURNING entry."declined_at"
    `;
    if (!updated[0]) {
      return { status: "SKIPPED_NOT_DUE" };
    }

    await recordEntryEvent(
      transaction,
      entry.id,
      { actorType: "SYSTEM" },
      "DECLINED",
      "PENDING_APPROVAL",
      "DECLINED",
      {
        reason: BRANCH_CLOSED_DECLINE_REASON,
        metadata: {
          source: "BRANCH_CLOSING_AUTOMATION",
          sessionId: context.session.id,
        },
      },
    );

    await notifyQueueRequestDeclined(transaction, {
      userId: entry.customerId,
      branchId,
      queueEntryId: entry.id,
      reason: BRANCH_CLOSED_DECLINE_REASON,
    });

    return {
      status: "DECLINED_BRANCH_CLOSED",
      entryId: entry.id,
      branchId,
    };
  });

/**
 * Polls bounded PENDING_APPROVAL entries in branches whose active session has reached
 * closing time and declines each entry idempotently without modifying approved entries or sessions.
 */
export const processBranchClosingPendingBatch = async (
  options: {
    batchSize?: number;
    logger?: NoShowLogger;
  } = {},
): Promise<NoShowBatchResult> => {
  const logger = options.logger ?? defaultLogger;
  const batchSize = options.batchSize ?? readNoShowWorkerConfig().batchSize;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 500) {
    throw new Error("batchSize must be an integer between 1 and 500.");
  }

  const candidates = await prisma.$queryRaw<
    Array<{ id: string; branch_id: string }>
  >`
    SELECT entry."id", entry."branch_id"
    FROM "queue_sessions" AS session
    JOIN "queue_branch_configurations" AS config
      ON config."branch_id" = session."branch_id"
    JOIN "queue_session_lanes" AS session_lane
      ON session_lane."session_id" = session."id"
     AND session_lane."branch_id" = session."branch_id"
    JOIN "queue_entries" AS entry
      ON entry."session_lane_id" = session_lane."id"
     AND entry."branch_id" = session."branch_id"
    WHERE session."branch_id" IS NOT NULL
      AND session."status" IN ('open', 'stopping_incoming')
      AND config."timezone" IS NOT NULL
      AND btrim(config."timezone") <> ''
      AND config."closing_time" IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM pg_timezone_names AS tz
        WHERE tz."name" = config."timezone"
      )
      AND entry."status" = 'PENDING_APPROVAL'
      AND COALESCE(
        session."branch_close_at" AT TIME ZONE 'UTC',
        (
          (
            (
              ((COALESCE(session."opened_at", session."starts_at") AT TIME ZONE 'UTC') AT TIME ZONE config."timezone")::date::timestamp
            ) + config."closing_time"
          ) AT TIME ZONE config."timezone"
        )
      ) <= clock_timestamp()
    ORDER BY entry."created_at" ASC, entry."id" ASC
    LIMIT ${batchSize}
  `;

  let processedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const candidate of candidates) {
    try {
      const outcome = await processClosingPendingEntry(
        candidate.id,
        candidate.branch_id,
      );
      if (outcome.status === "DECLINED_BRANCH_CLOSED") {
        processedCount += 1;
      } else {
        skippedCount += 1;
      }
    } catch (error) {
      failedCount += 1;
      logger.error({
        event: "queue_branch_closing_entry_failed",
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
      event: "queue_branch_closing_batch_completed",
      ...result,
    });
  }

  return result;
};
