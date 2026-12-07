import {
  readNotificationWorkerConfig,
  type NotificationWorkerConfig,
} from "../config/notification_worker_config.js";
import {
  processNotificationOutboxBatch,
  type NotificationBatchResult,
  type NotificationLogger,
} from "../services/notification_delivery_service.js";
import type { PushNotificationProvider } from "../services/push_notification_provider.js";

export type NotificationWorkerHandle = {
  start: () => void;
  stop: () => Promise<void>;
  runOnce: () => Promise<NotificationBatchResult>;
  isRunning: () => boolean;
};

let activeSingletonWorker: NotificationWorkerHandle | null = null;

/**
 * Creates a non-overlapping, gracefully stoppable polling worker for asynchronous
 * outbox push notification delivery with exponential backoff retries.
 */
export const createNotificationWorker = (
  options: {
    config?: Partial<NotificationWorkerConfig>;
    provider?: PushNotificationProvider;
    logger?: NotificationLogger;
  } = {},
): NotificationWorkerHandle => {
  const baseConfig = readNotificationWorkerConfig();
  const config: NotificationWorkerConfig = {
    enabled: options.config?.enabled ?? baseConfig.enabled,
    pollIntervalMs:
      options.config?.pollIntervalMs ?? baseConfig.pollIntervalMs,
    batchSize: options.config?.batchSize ?? baseConfig.batchSize,
    baseBackoffMs: options.config?.baseBackoffMs ?? baseConfig.baseBackoffMs,
    maxBackoffMs: options.config?.maxBackoffMs ?? baseConfig.maxBackoffMs,
  };
  const logger: NotificationLogger = options.logger ?? {
    info: (payload) => console.info(JSON.stringify(payload)),
    error: (payload) => console.error(JSON.stringify(payload)),
  };

  let running = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlightRun: Promise<NotificationBatchResult> | null = null;

  const scheduleNext = () => {
    if (!running || stopped) return;
    timer = setTimeout(() => {
      timer = null;
      void runTick();
    }, config.pollIntervalMs);
    timer.unref();
  };

  const executeSweep = async (): Promise<NotificationBatchResult> => {
    try {
      return await processNotificationOutboxBatch({
        batchSize: config.batchSize,
        baseBackoffMs: config.baseBackoffMs,
        maxBackoffMs: config.maxBackoffMs,
        provider: options.provider,
        logger,
      });
    } catch (error) {
      logger.error({
        event: "notification_outbox_batch_error",
        error: error instanceof Error ? error.message : String(error),
      });
      return {
        claimedCount: 0,
        sentCount: 0,
        retriedCount: 0,
        failedCount: 1,
        skippedCount: 0,
      };
    }
  };

  const runOnce = (): Promise<NotificationBatchResult> => {
    if (inFlightRun) return inFlightRun;
    const run = executeSweep().finally(() => {
      if (inFlightRun === run) {
        inFlightRun = null;
      }
    });
    inFlightRun = run;
    return run;
  };

  const runTick = async () => {
    if (!running || stopped) return;
    try {
      await runOnce();
    } finally {
      scheduleNext();
    }
  };

  const start = () => {
    if (running || !config.enabled) return;
    running = true;
    stopped = false;
    logger.info({
      event: "notification_worker_started",
      pollIntervalMs: config.pollIntervalMs,
      batchSize: config.batchSize,
    });
    void runTick();
  };

  const stop = async () => {
    stopped = true;
    running = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (inFlightRun) {
      await inFlightRun;
    }
    logger.info({ event: "notification_worker_stopped" });
  };

  return {
    start,
    stop,
    runOnce,
    isRunning: () => running,
  };
};

export const startDefaultNotificationWorker = () => {
  if (!activeSingletonWorker) {
    activeSingletonWorker = createNotificationWorker();
  }
  activeSingletonWorker.start();
  return activeSingletonWorker;
};

export const stopDefaultNotificationWorker = async () => {
  if (!activeSingletonWorker) return;
  const worker = activeSingletonWorker;
  activeSingletonWorker = null;
  await worker.stop();
};
