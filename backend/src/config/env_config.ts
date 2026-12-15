import { z } from "zod";

import {
  readNoShowWorkerConfig,
} from "./no_show_worker_config.js";
import {
  readNotificationWorkerConfig,
} from "./notification_worker_config.js";

const MIN_PRODUCTION_SECRET_LENGTH = 32;
const MIN_SECRET_UNIQUE_CHARS = 6;
const PLACEHOLDER_SECRET_PATTERNS = [
  "changeme",
  "change-me",
  "change_this",
  "placeholder",
  "replace-me",
  "replace_with",
  "replace-with",
  "your-jwt",
  "your_jwt",
  "your-otp",
  "your_otp",
  "your-secret",
  "your_secret",
  "example",
  "default-secret",
  "supersecret",
];
const DEFAULT_DEV_CORS_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

export type TrustProxySetting = boolean | number | string;

export type AuthRateLimitConfig = {
  windowMs: number;
  signupIpMax: number;
  signupPhoneMax: number;
  loginIpMax: number;
  loginPhoneMax: number;
  verifyIpMax: number;
  verifyPhoneMax: number;
  refreshIpMax: number;
};

const parsePositiveIntEnv = (
  raw: string | undefined,
  name: string,
  fallback: number,
  max = 86_400_000,
): number => {
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}.`);
  }
  return parsed;
};

const parseNonNegativeIntEnv = (
  raw: string | undefined,
  name: string,
  fallback: number,
  max = 3600,
): number => {
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > max) {
    throw new Error(`${name} must be an integer between 0 and ${max}.`);
  }
  return parsed;
};

export const parseTrustProxySetting = (
  raw: string | undefined,
): TrustProxySetting => {
  if (raw === undefined || raw.trim() === "") return false;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "false" || trimmed === "0") return false;
  if (trimmed === "true") return 1;
  if (trimmed === "loopback" || trimmed === "linklocal" || trimmed === "uniquelocal") {
    return trimmed;
  }
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    if (Number.isSafeInteger(hops) && hops >= 1 && hops <= 10) {
      return hops;
    }
  }
  throw new Error(
    'TRUST_PROXY must be "false", "true", "loopback", or an integer hop count from 0 to 10.',
  );
};

export const parseAllowedCorsOrigins = (
  env: Record<string, string | undefined> = process.env,
): string[] => {
  const isProduction = env.NODE_ENV === "production";
  const raw = env.CORS_ORIGINS?.trim();

  if (!raw) {
    if (isProduction) {
      throw new Error(
        "CORS_ORIGINS environment variable must list explicit allowed origins in production.",
      );
    }
    return [...DEFAULT_DEV_CORS_ORIGINS];
  }

  const parts = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new Error("CORS_ORIGINS cannot be empty.");
  }

  const normalized: string[] = [];
  for (const candidate of parts) {
    if (candidate === "*") {
      throw new Error("CORS_ORIGINS must not contain wildcard '*'.");
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(candidate);
    } catch {
      throw new Error("CORS_ORIGINS entries must be valid http/https URLs.");
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      throw new Error("CORS_ORIGINS entries must use http or https protocol.");
    }
    if (parsedUrl.pathname !== "/" || parsedUrl.search || parsedUrl.hash) {
      throw new Error("CORS_ORIGINS entries must be bare origins without paths.");
    }
    normalized.push(parsedUrl.origin);
  }

  return Array.from(new Set(normalized));
};

export const readAuthRateLimitConfig = (
  env: Record<string, string | undefined> = process.env,
): AuthRateLimitConfig => ({
  windowMs: parsePositiveIntEnv(
    env.AUTH_RATE_LIMIT_WINDOW_MS,
    "AUTH_RATE_LIMIT_WINDOW_MS",
    15 * 60 * 1000,
  ),
  signupIpMax: parsePositiveIntEnv(
    env.OTP_SIGNUP_RATE_LIMIT_IP_MAX,
    "OTP_SIGNUP_RATE_LIMIT_IP_MAX",
    10,
  ),
  signupPhoneMax: parsePositiveIntEnv(
    env.OTP_SIGNUP_RATE_LIMIT_PHONE_MAX,
    "OTP_SIGNUP_RATE_LIMIT_PHONE_MAX",
    3,
  ),
  loginIpMax: parsePositiveIntEnv(
    env.OTP_LOGIN_RATE_LIMIT_IP_MAX,
    "OTP_LOGIN_RATE_LIMIT_IP_MAX",
    15,
  ),
  loginPhoneMax: parsePositiveIntEnv(
    env.OTP_LOGIN_RATE_LIMIT_PHONE_MAX,
    "OTP_LOGIN_RATE_LIMIT_PHONE_MAX",
    5,
  ),
  verifyIpMax: parsePositiveIntEnv(
    env.OTP_VERIFY_RATE_LIMIT_IP_MAX,
    "OTP_VERIFY_RATE_LIMIT_IP_MAX",
    20,
  ),
  verifyPhoneMax: parsePositiveIntEnv(
    env.OTP_VERIFY_RATE_LIMIT_PHONE_MAX,
    "OTP_VERIFY_RATE_LIMIT_PHONE_MAX",
    10,
  ),
  refreshIpMax: parsePositiveIntEnv(
    env.AUTH_REFRESH_RATE_LIMIT_IP_MAX,
    "AUTH_REFRESH_RATE_LIMIT_IP_MAX",
    60,
  ),
});

export const getOtpResendCooldownMs = (
  env: Record<string, string | undefined> = process.env,
): number => {
  const seconds = parseNonNegativeIntEnv(
    env.OTP_RESEND_COOLDOWN_SECONDS,
    "OTP_RESEND_COOLDOWN_SECONDS",
    30,
  );
  return seconds * 1000;
};

export type ServerLifecycleConfig = {
  port: number;
  shutdownTimeoutMs: number;
};

export const readServerLifecycleConfig = (
  env: Record<string, string | undefined> = process.env,
): ServerLifecycleConfig => ({
  port: parsePositiveIntEnv(env.PORT, "PORT", 3000, 65535),
  shutdownTimeoutMs: parsePositiveIntEnv(
    env.SHUTDOWN_TIMEOUT_MS,
    "SHUTDOWN_TIMEOUT_MS",
    10_000,
    120_000,
  ),
});

const validateSecret = (
  raw: string | undefined,
  name: string,
  isProduction: boolean,
): string => {
  const trimmed = raw?.trim();
  if (!trimmed) {
    throw new Error(`${name} environment variable is missing.`);
  }
  if (isProduction) {
    if (trimmed.length < MIN_PRODUCTION_SECRET_LENGTH) {
      throw new Error(
        `${name} must be at least ${MIN_PRODUCTION_SECRET_LENGTH} characters in production.`,
      );
    }
    const lower = trimmed.toLowerCase();
    if (PLACEHOLDER_SECRET_PATTERNS.some((pattern) => lower.includes(pattern))) {
      throw new Error(
        `${name} appears to use a placeholder value and cannot be used in production.`,
      );
    }
    if (new Set(trimmed).size < MIN_SECRET_UNIQUE_CHARS) {
      throw new Error(
        `${name} does not meet minimum entropy requirements for production.`,
      );
    }
  }
  return trimmed;
};

const validatePostgresUrl = (raw: string | undefined, name: string): void => {
  const trimmed = raw?.trim();
  if (!trimmed) {
    throw new Error(`${name} environment variable is missing.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${name} environment variable must be a valid URL.`);
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(`${name} must use postgresql:// or postgres:// protocol.`);
  }
};

export const validateRuntimeEnvironment = (
  env: Record<string, string | undefined> = process.env,
): void => {
  const isProduction = env.NODE_ENV === "production";

  validatePostgresUrl(env.DATABASE_URL, "DATABASE_URL");
  if (env.DIRECT_URL !== undefined && env.DIRECT_URL.trim() !== "") {
    validatePostgresUrl(env.DIRECT_URL, "DIRECT_URL");
  }

  const jwtSecret = validateSecret(env.JWT_SECRET, "JWT_SECRET", isProduction);
  const otpSecret = validateSecret(env.OTP_SECRET, "OTP_SECRET", isProduction);
  if (isProduction && jwtSecret === otpSecret) {
    throw new Error(
      "JWT_SECRET and OTP_SECRET must be distinct values in production.",
    );
  }

  const jwtExpiresIn = env.JWT_EXPIRES_IN?.trim();
  if (!jwtExpiresIn || !/^[1-9]\d*[smhd]$/.test(jwtExpiresIn)) {
    throw new Error(
      "JWT_EXPIRES_IN must be configured (e.g. 15m, 1h, 1d).",
    );
  }

  const refreshExpiresIn = env.REFRESH_TOKEN_EXPIRES_IN?.trim();
  if (!refreshExpiresIn || !/^[1-9]\d*d$/.test(refreshExpiresIn)) {
    throw new Error(
      "REFRESH_TOKEN_EXPIRES_IN must be a positive number of days (e.g. 30d).",
    );
  }

  const otpExpiry = Number(env.OTP_EXPIRY?.trim());
  if (!env.OTP_EXPIRY?.trim() || !Number.isSafeInteger(otpExpiry) || otpExpiry <= 0) {
    throw new Error("OTP_EXPIRY must be a positive integer.");
  }

  if (isProduction && env.OTP_TEST_MODE?.trim().toLowerCase() === "true") {
    throw new Error("OTP_TEST_MODE must not be enabled in production.");
  }

  if (isProduction) {
    if (env.OTP_PROVIDER?.trim() !== "textplate") {
      throw new Error("OTP_PROVIDER must be set to textplate in production.");
    }
    if (!env.TEXTPLATE_API_TOKEN?.trim()) {
      throw new Error("TEXTPLATE_API_TOKEN environment variable is missing.");
    }
    if (!env.TEXTPLATE_OTP_TEMPLATE_ID?.trim()) {
      throw new Error("TEXTPLATE_OTP_TEMPLATE_ID environment variable is missing.");
    }
    parsePositiveIntEnv(
      env.TEXTPLATE_TRIAL_MAX_SENDS,
      "TEXTPLATE_TRIAL_MAX_SENDS",
      1,
      10_000_000,
    );
  }

  readServerLifecycleConfig(env);
  parseAllowedCorsOrigins(env);
  parseTrustProxySetting(env.TRUST_PROXY);
  readAuthRateLimitConfig(env);
  getOtpResendCooldownMs(env);
  readNoShowWorkerConfig(env);
  readNotificationWorkerConfig(env);
};
