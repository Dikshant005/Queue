import {
  readNoShowWorkerConfig,
  type NoShowWorkerConfig,
} from "../config/no_show_worker_config.js";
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

/** Creates a non-overlapping, gracefully stoppable polling worker for expired CALLED entries. */
export const createNoShowWorker = (
  options: {
    config?: Partial<NoShowWorkerConfig>;
    logger?: NoShowLogger;
  } = {},
): NoShowWorkerHandle => {
  const baseConfig = readNoShowWorkerConfig();
  const config: NoShowWorkerConfig = {
    enabled: options.config?.enabled ?? baseConfig.enabled,
    pollIntervalMs:
      options.config?.pollIntervalMs ?? baseConfig.pollIntervalMs,
    batchSize: options.config?.batchSize ?? baseConfig.batchSize,
  };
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

  const runOnce = (): Promise<NoShowBatchResult> => {
    if (inFlightRun) return inFlightRun;
    const run = processExpiredNoShowBatch({
      batchSize: config.batchSize,
      logger,
    }).finally(() => {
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
        event: "queue_no_show_worker_tick_failed",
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

/** Starts at most one process-wide no-show polling worker when enabled. */
export const startDefaultNoShowWorker = (): NoShowWorkerHandle | null => {
  const config = readNoShowWorkerConfig();
  if (!config.enabled) return null;
  if (activeSingletonWorker) return activeSingletonWorker;

  const worker = createNoShowWorker({ config });
  activeSingletonWorker = worker;
  worker.start();
  return worker;
};

/** Stops the process-wide no-show polling worker if running. */
export const stopDefaultNoShowWorker = async (): Promise<void> => {
  if (!activeSingletonWorker) return;
  const worker = activeSingletonWorker;
  activeSingletonWorker = null;
  await worker.stop();
};
