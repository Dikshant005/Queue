import { createHash } from "node:crypto";
import type { Request, RequestHandler } from "express";

type BucketEntry = {
  count: number;
  resetAt: number;
};

export type RateLimitOptions = {
  name: string;
  windowMs: number;
  maxRequests: number;
  keyGenerator: (req: Request) => string | null;
  now?: () => number;
  maxEntries?: number;
};

const hashIdentifier = (raw: string): string => {
  return createHash("sha256").update(raw).digest("hex").slice(0, 24);
};

export const extractClientIp = (req: Request): string => {
  // Express resolves `req.ip` safely using configured `trust proxy` hops without blindly trusting arbitrary X-Forwarded-For headers.
  return req.ip?.trim() || req.socket?.remoteAddress || "unknown";
};

export const normalizePhoneForRateLimit = (raw: string): string => {
  const compact = raw.replace(/[\s-]+/g, "");
  if (/^\+91[6-9]\d{9}$/.test(compact)) {
    return compact.slice(3);
  }
  if (/^91[6-9]\d{9}$/.test(compact)) {
    return compact.slice(2);
  }
  if (/^0[6-9]\d{9}$/.test(compact)) {
    return compact.slice(1);
  }
  return compact;
};

export const phoneKeyGenerator = (req: Request): string | null => {
  const body = req.body as { phone?: unknown } | undefined;
  if (!body || typeof body.phone !== "string") {
    return null;
  }
  const normalized = normalizePhoneForRateLimit(body.phone);
  if (!normalized) {
    return null;
  }
  return `phone:${hashIdentifier(normalized)}`;
};

export const ipKeyGenerator = (req: Request): string => {
  return `ip:${extractClientIp(req)}`;
};

/**
 * In-memory fixed-window rate limiter keyed per route and client/phone identifier.
 * Limitation: state is process-local and does not synchronize across multiple backend instances.
 */
export const createRateLimitMiddleware = (
  options: RateLimitOptions,
): RequestHandler & { reset: () => void } => {
  const buckets = new Map<string, BucketEntry>();
  const nowFn = options.now ?? (() => Date.now());
  const maxEntries = options.maxEntries ?? 10_000;

  const pruneExpired = (now: number) => {
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
    while (buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  };

  const handler: RequestHandler & { reset: () => void } = (req, res, next) => {
    const rawKey = options.keyGenerator(req);
    if (!rawKey) {
      next();
      return;
    }

    const bucketKey = `${options.name}:${rawKey}`;
    const now = nowFn();
    const existing = buckets.get(bucketKey);

    if (!existing || existing.resetAt <= now) {
      if (buckets.size >= maxEntries) {
        pruneExpired(now);
      }
      buckets.set(bucketKey, {
        count: 1,
        resetAt: now + options.windowMs,
      });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000),
      );
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        status: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests. Please try again later.",
        retryAfterSeconds,
      });
      return;
    }

    existing.count += 1;
    next();
  };

  handler.reset = () => {
    buckets.clear();
  };

  return handler;
};
