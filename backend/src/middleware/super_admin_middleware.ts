import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { resolveActivePlatformAdmin } from "../services/platform_admin_identity_service.js";

const CORRELATION_HEADER_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

const extractCorrelationId = (
  headerValue: string | undefined,
): string => {
  const trimmed = headerValue?.trim();
  if (trimmed && CORRELATION_HEADER_PATTERN.test(trimmed)) {
    return trimmed;
  }
  return randomUUID();
};

export const createSuperAdminMiddleware = (
  resolveAdmin: typeof resolveActivePlatformAdmin = resolveActivePlatformAdmin,
): RequestHandler => {
  return async (req, res, next) => {
    if (!req.userId) {
      res.status(401).json({ status: "UNAUTHORIZED" });
      return;
    }

    const resolution = await resolveAdmin(req.userId);
    if (resolution.status !== "AUTHORIZED") {
      res.status(403).json({ status: "SUPER_ADMIN_REQUIRED" });
      return;
    }

    req.platformAdmin = resolution.admin;
    req.correlationId = extractCorrelationId(
      req.get("x-correlation-id") ?? req.get("x-request-id"),
    );
    next();
  };
};

/**
 * Enforces database-backed active platform super-admin authorization on every request
 * so privilege revocations take effect immediately regardless of JWT lifetime.
 */
export const superAdminMiddleware: RequestHandler =
  createSuperAdminMiddleware();
