import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { QueuePermission } from "../../generated/prisma/enums.js";
import {
  resolveBranchStaffAuthorization,
  resolveBusinessPermissionAuthorization,
} from "../services/branch_staff_authorization_service.js";
import {
  addBranchReviewResponse,
  getBranchReviewDetailForStaff,
  getBusinessReviewDetailForStaff,
  getBusinessReviewScopeForStaff,
  listBranchReviewsForStaff,
  listBusinessReviewsForStaff,
  removeBranchReviewResponse,
  updateBranchReviewResponse,
  type StaffReviewActor,
  type StaffReviewFailure,
} from "../services/staff_review_service.js";
import {
  branchIdParamsSchema,
  businessIdParamsSchema,
} from "../validators/discovery_validator.js";
import {
  listStaffReviewsQuerySchema,
  staffBranchReviewParamsSchema,
  staffBusinessReviewParamsSchema,
  upsertBusinessResponseBodySchema,
} from "../validators/review_validator.js";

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

const failureStatusCodes: Record<StaffReviewFailure, number> = {
  REVIEW_NOT_FOUND: 404,
  RESPONSE_NOT_FOUND: 404,
  BRANCH_NOT_FOUND: 404,
  INSUFFICIENT_PERMISSION: 403,
  REVIEW_HIDDEN: 409,
  RESPONSE_ALREADY_EXISTS: 409,
};

const respondFailure = (res: Response, status: StaffReviewFailure) =>
  res.status(failureStatusCodes[status]).json({ status });

const authorizeBranchReviewer = async <T extends { branchId: string }>(
  req: Request,
  res: Response,
  schema: ZodType<T>,
) => {
  if (!req.userId) {
    res.status(401).json({ status: "UNAUTHORIZED" });
    return null;
  }
  const params = parse(schema, req.params, res);
  if (!params) return null;

  const authorization = await resolveBranchStaffAuthorization(
    req.userId,
    params.branchId,
  );
  if (authorization.status === "BRANCH_NOT_FOUND") {
    res.status(404).json({ status: "BRANCH_NOT_FOUND" });
    return null;
  }
  if (authorization.status === "STAFF_MEMBERSHIP_REQUIRED") {
    res.status(403).json({ status: "STAFF_MEMBERSHIP_REQUIRED" });
    return null;
  }
  if (!authorization.permissions.has(QueuePermission.MANAGE_REVIEWS)) {
    res.status(403).json({ status: "INSUFFICIENT_PERMISSION" });
    return null;
  }

  const actor: StaffReviewActor = {
    userId: req.userId,
    branchStaffId: authorization.branchStaffId,
    isOwner: authorization.isOwner,
  };
  return { ...params, actor };
};

const authorizeBusinessReviewer = async <T extends { businessId: string }>(
  req: Request,
  res: Response,
  schema: ZodType<T>,
) => {
  if (!req.userId) {
    res.status(401).json({ status: "UNAUTHORIZED" });
    return null;
  }
  const params = parse(schema, req.params, res);
  if (!params) return null;

  const authorization = await resolveBusinessPermissionAuthorization(
    req.userId,
    params.businessId,
    QueuePermission.MANAGE_REVIEWS,
  );
  if (authorization.status === "BUSINESS_NOT_FOUND") {
    res.status(404).json({ status: "BUSINESS_NOT_FOUND" });
    return null;
  }
  if (
    authorization.status === "STAFF_MEMBERSHIP_REQUIRED" ||
    authorization.status === "INSUFFICIENT_PERMISSION"
  ) {
    res.status(403).json({ status: authorization.status });
    return null;
  }

  return {
    ...params,
    userId: req.userId,
    branchActors: authorization.branchActors,
    authorizedBranchIds: [...authorization.branchActors.keys()],
  };
};

export const listBranchReviewsRequest = async (req: Request, res: Response) => {
  const auth = await authorizeBranchReviewer(req, res, branchIdParamsSchema);
  if (!auth) return;

  const query = parse(listStaffReviewsQuerySchema, req.query, res);
  if (!query) return;

  const data = await listBranchReviewsForStaff(auth.branchId, query);
  return res.status(200).json({ data });
};

export const getBranchReviewDetailRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeBranchReviewer(
    req,
    res,
    staffBranchReviewParamsSchema,
  );
  if (!auth) return;

  const detail = await getBranchReviewDetailForStaff(
    auth.branchId,
    auth.reviewId,
  );
  if (!detail) return respondFailure(res, "REVIEW_NOT_FOUND");
  return res.status(200).json({ data: detail });
};

const handleBranchResponseMutation = async (
  req: Request,
  res: Response,
  mode: "ADD" | "UPDATE" | "REMOVE",
) => {
  const auth = await authorizeBranchReviewer(
    req,
    res,
    staffBranchReviewParamsSchema,
  );
  if (!auth) return;

  let body: { text: string } | undefined;
  if (mode !== "REMOVE") {
    const parsed = parse(upsertBusinessResponseBodySchema, req.body, res);
    if (!parsed) return;
    body = parsed;
  }

  const result =
    mode === "ADD"
      ? await addBranchReviewResponse(
          auth.branchId,
          auth.reviewId,
          auth.actor,
          body!,
        )
      : mode === "UPDATE"
        ? await updateBranchReviewResponse(
            auth.branchId,
            auth.reviewId,
            auth.actor,
            body!,
          )
        : await removeBranchReviewResponse(
            auth.branchId,
            auth.reviewId,
            auth.actor,
          );

  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(mode === "ADD" ? 201 : 200).json({ data: result.data });
};

export const addBranchReviewResponseRequest = (req: Request, res: Response) =>
  handleBranchResponseMutation(req, res, "ADD");

export const updateBranchReviewResponseRequest = (
  req: Request,
  res: Response,
) => handleBranchResponseMutation(req, res, "UPDATE");

export const removeBranchReviewResponseRequest = (
  req: Request,
  res: Response,
) => handleBranchResponseMutation(req, res, "REMOVE");

export const listBusinessReviewsForStaffRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeBusinessReviewer(
    req,
    res,
    businessIdParamsSchema,
  );
  if (!auth) return;

  const query = parse(listStaffReviewsQuerySchema, req.query, res);
  if (!query) return;

  const result = await listBusinessReviewsForStaff(
    auth.businessId,
    auth.authorizedBranchIds,
    query,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.data });
};

export const getBusinessReviewDetailRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeBusinessReviewer(
    req,
    res,
    staffBusinessReviewParamsSchema,
  );
  if (!auth) return;

  const result = await getBusinessReviewDetailForStaff(
    auth.businessId,
    auth.authorizedBranchIds,
    auth.reviewId,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.data });
};

const handleBusinessResponseMutation = async (
  req: Request,
  res: Response,
  mode: "ADD" | "UPDATE" | "REMOVE",
) => {
  const auth = await authorizeBusinessReviewer(
    req,
    res,
    staffBusinessReviewParamsSchema,
  );
  if (!auth) return;

  let body: { text: string } | undefined;
  if (mode !== "REMOVE") {
    const parsed = parse(upsertBusinessResponseBodySchema, req.body, res);
    if (!parsed) return;
    body = parsed;
  }

  const ref = await getBusinessReviewScopeForStaff(
    auth.businessId,
    auth.reviewId,
  );
  if (!ref) return respondFailure(res, "REVIEW_NOT_FOUND");

  const actorInfo = auth.branchActors.get(ref.branchId);
  if (!actorInfo) return respondFailure(res, "INSUFFICIENT_PERMISSION");

  const actor: StaffReviewActor = {
    userId: auth.userId,
    branchStaffId: actorInfo.branchStaffId,
    isOwner: actorInfo.isOwner,
  };

  const result =
    mode === "ADD"
      ? await addBranchReviewResponse(ref.branchId, ref.id, actor, body!)
      : mode === "UPDATE"
        ? await updateBranchReviewResponse(ref.branchId, ref.id, actor, body!)
        : await removeBranchReviewResponse(ref.branchId, ref.id, actor);

  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(mode === "ADD" ? 201 : 200).json({ data: result.data });
};

export const addBusinessReviewResponseRequest = (req: Request, res: Response) =>
  handleBusinessResponseMutation(req, res, "ADD");

export const updateBusinessReviewResponseRequest = (
  req: Request,
  res: Response,
) => handleBusinessResponseMutation(req, res, "UPDATE");

export const removeBusinessReviewResponseRequest = (
  req: Request,
  res: Response,
) => handleBusinessResponseMutation(req, res, "REMOVE");
