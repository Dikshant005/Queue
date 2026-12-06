export type NoShowWorkerConfig = {
  enabled: boolean;
  pollIntervalMs: number;
  batchSize: number;
};

const DEFAULT_ENABLED = true;
const DEFAULT_POLL_INTERVAL_MS = 5000;
const MIN_POLL_INTERVAL_MS = 100;
const MAX_POLL_INTERVAL_MS = 3_600_000;
const DEFAULT_BATCH_SIZE = 25;
const MIN_BATCH_SIZE = 1;
const MAX_BATCH_SIZE = 500;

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

/** Reads and validates background no-show worker settings from environment variables. */
export const readNoShowWorkerConfig = (
  env: Record<string, string | undefined> = process.env,
): NoShowWorkerConfig => ({
  enabled: parseBooleanEnv(
    env.NO_SHOW_WORKER_ENABLED,
    "NO_SHOW_WORKER_ENABLED",
    DEFAULT_ENABLED,
  ),
  pollIntervalMs: parseBoundedIntegerEnv(
    env.NO_SHOW_WORKER_POLL_INTERVAL_MS,
    "NO_SHOW_WORKER_POLL_INTERVAL_MS",
    DEFAULT_POLL_INTERVAL_MS,
    MIN_POLL_INTERVAL_MS,
    MAX_POLL_INTERVAL_MS,
  ),
  batchSize: parseBoundedIntegerEnv(
    env.NO_SHOW_WORKER_BATCH_SIZE,
    "NO_SHOW_WORKER_BATCH_SIZE",
    DEFAULT_BATCH_SIZE,
    MIN_BATCH_SIZE,
    MAX_BATCH_SIZE,
  ),
});
