import {
  readNoShowWorkerConfig,
  type NoShowWorkerConfig,
} from "../config/no_show_worker_config.js";
import { processBranchClosingPendingBatch } from "../services/queue_branch_closing_service.js";
import {
  processExpiredNoShowBatch,
  type NoShowBatchResult,
  type NoShowLogger,
} from "../services/queue_no_show_service.js";

export type NoShowWorkerHandle = {
  start: () => void;
  stop: () => Promise<void>;
  runOnce: () => Promise<NoShowBatchResult>;
  isRunning: () => boolean;
};

let activeSingletonWorker: NoShowWorkerHandle | null = null;

/**
 * Creates a non-overlapping, gracefully stoppable polling worker that hosts both
 * expired CALLED no-show transitions and branch-closing PENDING_APPROVAL auto-declines.
 */
export const createNoShowWorker = (
  options: {
    config?: Partial<NoShowWorkerConfig>;
    logger?: NoShowLogger;
    includeBranchClosing?: boolean;
  } = {},
): NoShowWorkerHandle => {
  const baseConfig = readNoShowWorkerConfig();
  const config: NoShowWorkerConfig = {
    enabled: options.config?.enabled ?? baseConfig.enabled,
    pollIntervalMs:
      options.config?.pollIntervalMs ?? baseConfig.pollIntervalMs,
    batchSize: options.config?.batchSize ?? baseConfig.batchSize,
  };
  const includeBranchClosing = options.includeBranchClosing ?? true;
  const logger: NoShowLogger = options.logger ?? {
    info: (payload) => console.info(JSON.stringify(payload)),
    error: (payload) => console.error(JSON.stringify(payload)),
  };

  let running = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlightRun: Promise<NoShowBatchResult> | null = null;

  const scheduleNext = () => {
    if (!running || stopped) return;
    timer = setTimeout(() => {
      timer = null;
      void runTick();
    }, config.pollIntervalMs);
    timer.unref();
  };

  const executeSweep = async (): Promise<NoShowBatchResult> => {
    const empty: NoShowBatchResult = {
      scannedCount: 0,
      processedCount: 0,
      skippedCount: 0,
      failedCount: 0,
    };

    let noShowResult = empty;
    try {
      noShowResult = await processExpiredNoShowBatch({
        batchSize: config.batchSize,
        logger,
      });
    } catch (error) {
      logger.error({
        event: "queue_no_show_batch_error",
        error: error instanceof Error ? error.message : String(error),
      });
      noShowResult = { ...empty, failedCount: 1 };
    }

    let closingResult = empty;
    if (includeBranchClosing) {
      try {
        closingResult = await processBranchClosingPendingBatch({
          batchSize: config.batchSize,
          logger,
        });
      } catch (error) {
        logger.error({
          event: "queue_branch_closing_batch_error",
          error: error instanceof Error ? error.message : String(error),
        });
        closingResult = { ...empty, failedCount: 1 };
      }
    }

    return {
      scannedCount: noShowResult.scannedCount + closingResult.scannedCount,
      processedCount:
        noShowResult.processedCount + closingResult.processedCount,
      skippedCount: noShowResult.skippedCount + closingResult.skippedCount,
      failedCount: noShowResult.failedCount + closingResult.failedCount,
    };
  };

  const runOnce = (): Promise<NoShowBatchResult> => {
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
    } catch (error) {
      logger.error({
        event: "queue_maintenance_worker_tick_failed",
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      scheduleNext();
    }
  };

  const start = () => {
    if (running || !config.enabled) return;
    running = true;
    stopped = false;
    logger.info({
      event: "queue_no_show_worker_started",
      pollIntervalMs: config.pollIntervalMs,
      batchSize: config.batchSize,
      includeBranchClosing,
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
    logger.info({ event: "queue_no_show_worker_stopped" });
  };

  return {
    start,
    stop,
    runOnce,
    isRunning: () => running,
  };
};

/** Starts at most one process-wide queue maintenance worker (no-show & branch-closing). */
export const startDefaultNoShowWorker = (): NoShowWorkerHandle | null => {
  const config = readNoShowWorkerConfig();
  if (!config.enabled) return null;
  if (activeSingletonWorker) return activeSingletonWorker;

  const worker = createNoShowWorker({ config, includeBranchClosing: true });
  activeSingletonWorker = worker;
  worker.start();
  return worker;
};

/** Stops the process-wide queue maintenance worker if running. */
export const stopDefaultNoShowWorker = async (): Promise<void> => {
  if (!activeSingletonWorker) return;
  const worker = activeSingletonWorker;
  activeSingletonWorker = null;
  await worker.stop();
};
