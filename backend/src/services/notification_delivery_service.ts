import type { Prisma } from "../../generated/prisma/client.js";
import { readNotificationWorkerConfig } from "../config/notification_worker_config.js";
import { prisma } from "../lib/prisma.js";
import {
  createDefaultPushProvider,
  type PushNotificationProvider,
} from "./push_notification_provider.js";

export type NotificationLogger = {
  info: (payload: Record<string, unknown>) => void;
  error: (payload: Record<string, unknown>) => void;
};

export type NotificationBatchResult = {
  claimedCount: number;
  sentCount: number;
  retriedCount: number;
  failedCount: number;
  skippedCount: number;
};

const defaultLogger: NotificationLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

type ClaimedOutboxRow = {
  id: string;
  notification_id: string;
  attempts: number;
  max_attempts: number;
};

const toStringDataRecord = (
  payload: Prisma.JsonValue | null,
): Record<string, string> | undefined => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return undefined;
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value !== null && value !== undefined && typeof value !== "object") {
      result[key] = String(value);
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
};

const computeNextBackoffMs = (
  attemptIndex: number,
  baseBackoffMs: number,
  maxBackoffMs: number,
): number => {
  const exponent = Math.min(20, Math.max(0, attemptIndex));
  return Math.min(maxBackoffMs, baseBackoffMs * 2 ** exponent);
};

const isPushAllowedForCategory = (
  preference: {
    pushEnabled: boolean;
    queueEnabled: boolean;
    appointmentEnabled: boolean;
  } | null,
  category: string,
): boolean => {
  if (preference && !preference.pushEnabled) return false;
  if (category === "QUEUE" && preference && !preference.queueEnabled) {
    return false;
  }
  if (
    category === "APPOINTMENT" &&
    preference &&
    !preference.appointmentEnabled
  ) {
    return false;
  }
  return true;
};

/**
 * Claims one bounded batch of due PENDING (or expired PROCESSING lease) outbox rows
 * using FOR UPDATE SKIP LOCKED for multi-instance safety, then delivers outside transactions.
 */
export const processNotificationOutboxBatch = async (
  options: {
    batchSize?: number;
    baseBackoffMs?: number;
    maxBackoffMs?: number;
    provider?: PushNotificationProvider;
    logger?: NotificationLogger;
  } = {},
): Promise<NotificationBatchResult> => {
  const config = readNotificationWorkerConfig();
  const batchSize = options.batchSize ?? config.batchSize;
  const baseBackoffMs = options.baseBackoffMs ?? config.baseBackoffMs;
  const maxBackoffMs = options.maxBackoffMs ?? config.maxBackoffMs;
  const provider = options.provider ?? createDefaultPushProvider();
  const logger = options.logger ?? defaultLogger;

  const claimed = await prisma.$transaction(async (transaction) => {
    return transaction.$queryRaw<ClaimedOutboxRow[]>`
      WITH due AS (
        SELECT "id"
        FROM "notification_outbox"
        WHERE (
          "status" = 'PENDING'
          AND "next_attempt_at" <= (clock_timestamp() AT TIME ZONE 'UTC')
        ) OR (
          "status" = 'PROCESSING'
          AND "locked_at" IS NOT NULL
          AND "locked_at" < ((clock_timestamp() AT TIME ZONE 'UTC') - interval '5 minutes')
        )
        ORDER BY "next_attempt_at" ASC, "created_at" ASC, "id" ASC
        LIMIT ${batchSize}::int
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "notification_outbox" AS o
      SET "status" = 'PROCESSING',
          "locked_at" = (clock_timestamp() AT TIME ZONE 'UTC'),
          "updated_at" = (clock_timestamp() AT TIME ZONE 'UTC')
      FROM due
      WHERE o."id" = due."id"
      RETURNING o."id"::text AS id, o."notification_id"::text AS notification_id, o."attempts", o."max_attempts"
    `;
  });

  const summary: NotificationBatchResult = {
    claimedCount: claimed.length,
    sentCount: 0,
    retriedCount: 0,
    failedCount: 0,
    skippedCount: 0,
  };

  for (const row of claimed) {
    try {
      const notification = await prisma.notification.findUnique({
        where: { id: row.notification_id },
        select: {
          id: true,
          userId: true,
          category: true,
          eventType: true,
          title: true,
          message: true,
          payload: true,
        },
      });
      if (!notification) {
        await prisma.notificationOutbox.update({
          where: { id: row.id },
          data: {
            status: "FAILED",
            lockedAt: null,
            lastError: "Source notification missing.",
          },
        });
        summary.failedCount += 1;
        continue;
      }

      const [preference, devices] = await Promise.all([
        prisma.notificationPreference.findUnique({
          where: { userId: notification.userId },
          select: {
            pushEnabled: true,
            queueEnabled: true,
            appointmentEnabled: true,
          },
        }),
        prisma.userDevice.findMany({
          where: {
            userId: notification.userId,
            isActive: true,
            revokedAt: null,
          },
          select: {
            id: true,
            fcmToken: true,
            platform: true,
          },
        }),
      ]);

      if (!isPushAllowedForCategory(preference, notification.category)) {
        await prisma.notificationOutbox.update({
          where: { id: row.id },
          data: {
            status: "SKIPPED_PREFERENCE",
            lockedAt: null,
            lastError: null,
          },
        });
        summary.skippedCount += 1;
        continue;
      }

      if (devices.length === 0) {
        await prisma.notificationOutbox.update({
          where: { id: row.id },
          data: {
            status: "SKIPPED_NO_DEVICES",
            lockedAt: null,
            lastError: null,
          },
        });
        summary.skippedCount += 1;
        continue;
      }

      if (!provider.isConfigured) {
        await prisma.notificationOutbox.update({
          where: { id: row.id },
          data: {
            status: "PROVIDER_UNCONFIGURED",
            lockedAt: null,
            lastAttemptAt: new Date(),
            lastError:
              provider.unconfiguredReason ?? "Push provider not configured.",
          },
        });
        summary.skippedCount += 1;
        continue;
      }

      const message = {
        notificationId: notification.id,
        category: notification.category,
        eventType: notification.eventType,
        title: notification.title,
        body: notification.message,
        ...(toStringDataRecord(notification.payload)
          ? { data: toStringDataRecord(notification.payload) }
          : {}),
      };

      const deviceOutcomes = await Promise.all(
        devices.map(async (device) => {
          try {
            const outcome = await provider.sendToDevice(
              device.fcmToken,
              device.platform,
              message,
            );
            return { device, outcome };
          } catch (error) {
            return {
              device,
              outcome: {
                status: "TRANSIENT_FAILURE" as const,
                error: error instanceof Error ? error.message : String(error),
              },
            };
          }
        }),
      );

      let deliveredCount = 0;
      const transientErrors: string[] = [];
      const invalidDevices: Array<{ id: string; error: string }> = [];

      for (const { device, outcome } of deviceOutcomes) {
        if (outcome.status === "DELIVERED") {
          deliveredCount += 1;
        } else if (outcome.status === "INVALID_TOKEN") {
          invalidDevices.push({ id: device.id, error: outcome.error });
        } else {
          transientErrors.push(outcome.error);
        }
      }

      const attemptNow = new Date();
      if (invalidDevices.length > 0) {
        for (const invalid of invalidDevices) {
          await prisma.userDevice.updateMany({
            where: { id: invalid.id, isActive: true },
            data: {
              isActive: false,
              revokedAt: attemptNow,
              invalidatedReason: invalid.error.slice(0, 200),
            },
          });
        }
      }

      const nextAttempts = row.attempts + 1;
      if (deliveredCount > 0) {
        await prisma.notificationOutbox.update({
          where: { id: row.id },
          data: {
            status: "SENT",
            attempts: nextAttempts,
            lastAttemptAt: attemptNow,
            deliveredAt: attemptNow,
            lockedAt: null,
            lastError:
              transientErrors.length > 0
                ? transientErrors.join("; ").slice(0, 500)
                : null,
          },
        });
        summary.sentCount += 1;
        continue;
      }

      if (transientErrors.length === 0 && invalidDevices.length === devices.length) {
        await prisma.notificationOutbox.update({
          where: { id: row.id },
          data: {
            status: "SKIPPED_NO_DEVICES",
            attempts: nextAttempts,
            lastAttemptAt: attemptNow,
            lockedAt: null,
            lastError: "All target device tokens were invalidated.",
          },
        });
        summary.skippedCount += 1;
        continue;
      }

      const errorSummary =
        transientErrors.join("; ").slice(0, 500) ||
        "Transient push delivery error.";

      if (nextAttempts >= row.max_attempts) {
        await prisma.notificationOutbox.update({
          where: { id: row.id },
          data: {
            status: "FAILED",
            attempts: nextAttempts,
            lastAttemptAt: attemptNow,
            lockedAt: null,
            lastError: errorSummary,
          },
        });
        summary.failedCount += 1;
      } else {
        const backoffMs = computeNextBackoffMs(
          row.attempts,
          baseBackoffMs,
          maxBackoffMs,
        );
        await prisma.notificationOutbox.update({
          where: { id: row.id },
          data: {
            status: "PENDING",
            attempts: nextAttempts,
            lastAttemptAt: attemptNow,
            nextAttemptAt: new Date(attemptNow.getTime() + backoffMs),
            lockedAt: null,
            lastError: errorSummary,
          },
        });
        summary.retriedCount += 1;
      }
    } catch (error) {
      logger.error({
        event: "notification_outbox_item_failed",
        outboxId: row.id,
        error: error instanceof Error ? error.message : String(error),
      });
      await prisma.notificationOutbox
        .update({
          where: { id: row.id },
          data: {
            status: row.attempts + 1 >= row.max_attempts ? "FAILED" : "PENDING",
            attempts: row.attempts + 1,
            lastAttemptAt: new Date(),
            nextAttemptAt: new Date(Date.now() + baseBackoffMs),
            lockedAt: null,
            lastError:
              (error instanceof Error ? error.message : String(error)).slice(
                0,
                500,
              ),
          },
        })
        .catch(() => {});
      summary.failedCount += 1;
    }
  }

  return summary;
};
