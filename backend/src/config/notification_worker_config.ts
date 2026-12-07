export type NotificationWorkerConfig = {
  enabled: boolean;
  pollIntervalMs: number;
  batchSize: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
};

const DEFAULT_ENABLED = true;
const DEFAULT_POLL_INTERVAL_MS = 3000;
const MIN_POLL_INTERVAL_MS = 100;
const MAX_POLL_INTERVAL_MS = 3_600_000;
const DEFAULT_BATCH_SIZE = 25;
const MIN_BATCH_SIZE = 1;
const MAX_BATCH_SIZE = 500;
const DEFAULT_BASE_BACKOFF_MS = 5000;
const MIN_BACKOFF_MS = 50;
const MAX_BACKOFF_MS = 86_400_000;
const DEFAULT_MAX_BACKOFF_MS = 900_000;

const parseBooleanEnv = (
  raw: string | undefined,
  name: string,
  fallback: boolean,
): boolean => {
  if (raw === undefined || raw.trim() === "") return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  throw new Error(`${name} must be "true" or "false".`);
};

const parseBoundedIntegerEnv = (
  raw: string | undefined,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number => {
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
};

/** Reads and validates background notification outbox worker settings. */
export const readNotificationWorkerConfig = (
  env: Record<string, string | undefined> = process.env,
): NotificationWorkerConfig => {
  const baseBackoffMs = parseBoundedIntegerEnv(
    env.NOTIFICATION_WORKER_BASE_BACKOFF_MS,
    "NOTIFICATION_WORKER_BASE_BACKOFF_MS",
    DEFAULT_BASE_BACKOFF_MS,
    MIN_BACKOFF_MS,
    MAX_BACKOFF_MS,
  );
  const maxBackoffMs = Math.max(
    baseBackoffMs,
    parseBoundedIntegerEnv(
      env.NOTIFICATION_WORKER_MAX_BACKOFF_MS,
      "NOTIFICATION_WORKER_MAX_BACKOFF_MS",
      DEFAULT_MAX_BACKOFF_MS,
      MIN_BACKOFF_MS,
      MAX_BACKOFF_MS,
    ),
  );

  return {
    enabled: parseBooleanEnv(
      env.NOTIFICATION_WORKER_ENABLED,
      "NOTIFICATION_WORKER_ENABLED",
      DEFAULT_ENABLED,
    ),
    pollIntervalMs: parseBoundedIntegerEnv(
      env.NOTIFICATION_WORKER_POLL_INTERVAL_MS,
      "NOTIFICATION_WORKER_POLL_INTERVAL_MS",
      DEFAULT_POLL_INTERVAL_MS,
      MIN_POLL_INTERVAL_MS,
      MAX_POLL_INTERVAL_MS,
    ),
    batchSize: parseBoundedIntegerEnv(
      env.NOTIFICATION_WORKER_BATCH_SIZE,
      "NOTIFICATION_WORKER_BATCH_SIZE",
      DEFAULT_BATCH_SIZE,
      MIN_BATCH_SIZE,
      MAX_BATCH_SIZE,
    ),
    baseBackoffMs,
    maxBackoffMs,
  };
};
