import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  approveBusinessVerification,
  getAdminBusinessDetail,
  listAdminVerificationQueue,
  listPlatformAdminAuditEvents,
  reinstateBusinessByAdmin,
  rejectBusinessVerification,
  suspendBusinessByAdmin,
} from "../services/admin_business_verification_service.js";
import type { PlatformAdminActor } from "../services/platform_admin_identity_service.js";
import {
  adminAuditEventsQuerySchema,
  adminBusinessIdParamsSchema,
  adminVerificationQueueQuerySchema,
  approveVerificationBodySchema,
  reinstateBusinessBodySchema,
  rejectVerificationBodySchema,
  suspendBusinessBodySchema,
} from "../validators/admin_business_validator.js";

const parse = <T>(schema: ZodType<T>, input: unknown, res: Response): T | null => {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({
      status: "VALIDATION_ERROR",
      errors: parsed.error.issues.map(({ path, message }) => ({
        path,
        message,
      })),
    });
    return null;
  }
  return parsed.data;
};

const requireAdminActor = (
  req: Request,
  res: Response,
): PlatformAdminActor | null => {
  if (!req.userId || !req.platformAdmin) {
    res.status(403).json({ status: "SUPER_ADMIN_REQUIRED" });
    return null;
  }
  return {
    adminId: req.platformAdmin.id,
    userId: req.platformAdmin.userId,
    role: req.platformAdmin.role,
    correlationId: req.correlationId ?? null,
  };
};

export const listAdminVerificationQueueRequest = async (
  req: Request,
  res: Response,
) => {
  if (!requireAdminActor(req, res)) return;

  const query = parse(adminVerificationQueueQuerySchema, req.query, res);
  if (!query) return;

  const data = await listAdminVerificationQueue(query);
  return res.status(200).json({ data });
};

export const getAdminBusinessVerificationDetailRequest = async (
  req: Request,
  res: Response,
) => {
  if (!requireAdminActor(req, res)) return;

  const params = parse(adminBusinessIdParamsSchema, req.params, res);
  if (!params) return;

  const detail = await getAdminBusinessDetail(params.businessId);
  if (!detail) {
    return res.status(404).json({ status: "BUSINESS_NOT_FOUND" });
  }
  return res.status(200).json({ data: detail });
};

export const getAdminBusinessDetailRequest =
  getAdminBusinessVerificationDetailRequest;

export const approveBusinessVerificationRequest = async (
  req: Request,
  res: Response,
) => {
  const actor = requireAdminActor(req, res);
  if (!actor) return;

  const params = parse(adminBusinessIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(approveVerificationBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await approveBusinessVerification(
    actor,
    params.businessId,
    body,
  );
  if (result.status === "BUSINESS_NOT_FOUND") {
    return res.status(404).json({ status: result.status });
  }
  if (result.status !== "OK") {
    return res.status(409).json({
      status: result.status,
      ...(result.currentStatus !== undefined
        ? { currentStatus: result.currentStatus }
        : {}),
      ...(result.missingRequirements !== undefined
        ? { missingRequirements: result.missingRequirements }
        : {}),
    });
  }
  return res.status(200).json({ data: result.business });
};

export const rejectBusinessVerificationRequest = async (
  req: Request,
  res: Response,
) => {
  const actor = requireAdminActor(req, res);
  if (!actor) return;

  const params = parse(adminBusinessIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(rejectVerificationBodySchema, req.body, res);
  if (!body) return;

  const result = await rejectBusinessVerification(
    actor,
    params.businessId,
    body,
  );
  if (result.status === "BUSINESS_NOT_FOUND") {
    return res.status(404).json({ status: result.status });
  }
  if (result.status !== "OK") {
    return res.status(409).json({
      status: result.status,
      ...(result.currentStatus !== undefined
        ? { currentStatus: result.currentStatus }
        : {}),
    });
  }
  return res.status(200).json({ data: result.business });
};

export const suspendBusinessByAdminRequest = async (
  req: Request,
  res: Response,
) => {
  const actor = requireAdminActor(req, res);
  if (!actor) return;

  const params = parse(adminBusinessIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(suspendBusinessBodySchema, req.body, res);
  if (!body) return;

  const result = await suspendBusinessByAdmin(actor, params.businessId, body);
  if (result.status === "BUSINESS_NOT_FOUND") {
    return res.status(404).json({ status: result.status });
  }
  if (result.status !== "OK") {
    return res.status(409).json({
      status: result.status,
      ...(result.currentStatus !== undefined
        ? { currentStatus: result.currentStatus }
        : {}),
    });
  }
  return res.status(200).json({ data: result.business });
};

export const reinstateBusinessByAdminRequest = async (
  req: Request,
  res: Response,
) => {
  const actor = requireAdminActor(req, res);
  if (!actor) return;

  const params = parse(adminBusinessIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(reinstateBusinessBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await reinstateBusinessByAdmin(
    actor,
    params.businessId,
    body,
  );
  if (result.status === "BUSINESS_NOT_FOUND") {
    return res.status(404).json({ status: result.status });
  }
  if (result.status !== "OK") {
    return res.status(409).json({
      status: result.status,
      ...(result.currentStatus !== undefined
        ? { currentStatus: result.currentStatus }
        : {}),
    });
  }
  return res.status(200).json({ data: result.business });
};

export const listPlatformAdminAuditEventsRequest = async (
  req: Request,
  res: Response,
) => {
  if (!requireAdminActor(req, res)) return;

  const query = parse(adminAuditEventsQuerySchema, req.query, res);
  if (!query) return;

  const data = await listPlatformAdminAuditEvents(query);
  return res.status(200).json({ data });
};
