import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  resolveBranchManagementAuthorization,
  resolveBusinessOwnerAuthorization,
  resolveBusinessOwnerOrManagerAuthorization,
} from "../services/business_authorization_service.js";
import {
  getOwnedBusinessDetails,
  getOwnedBusinessVerificationStatus,
  listOwnedBusinesses,
  registerBusiness,
  submitBusinessForVerification,
  updateOwnedBusinessCategories,
  updateOwnedBusinessProfile,
  updateOwnedBusinessStatus,
} from "../services/business_onboarding_service.js";
import {
  assignServiceToBranch,
  createBranch,
  createBusinessCatalogService,
  getManagedBranchDetails,
  listBusinessCatalogServices,
  listManagedBranchServices,
  listManagedBusinessBranches,
  updateBusinessCatalogService,
  updateManagedBranch,
  updateManagedBranchService,
  updateManagedBranchStatus,
} from "../services/business_branch_and_service_management_service.js";
import {
  acceptBranchStaffInvitation,
  addBranchStaffMember,
  createBranchStaffInvitation,
  listBranchStaffInvitations,
  listManagedBranchStaff,
  removeManagedBranchStaff,
  revokeBranchStaffInvitation,
  updateManagedBranchStaff,
} from "../services/business_staff_management_service.js";
import { paginationQuerySchema } from "../validators/discovery_validator.js";
import {
  acceptStaffInvitationBodySchema,
  addBranchStaffBodySchema,
  assignBranchServiceBodySchema,
  businessBranchInvitationParamsSchema,
  businessBranchParamsSchema,
  businessBranchServiceParamsSchema,
  businessBranchStaffParamsSchema,
  businessParamsSchema,
  businessServiceParamsSchema,
  createBranchBodySchema,
  createServiceBodySchema,
  createStaffInvitationBodySchema,
  registerBusinessBodySchema,
  removeBranchStaffBodySchema,
  updateBranchBodySchema,
  updateBranchServiceBodySchema,
  updateBranchStatusBodySchema,
  updateBranchStaffBodySchema,
  updateBusinessCategoriesBodySchema,
  updateBusinessProfileBodySchema,
  updateBusinessStatusBodySchema,
  updateServiceBodySchema,
} from "../validators/business_management_validator.js";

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

const requireUserId = (req: Request, res: Response): string | null => {
  if (!req.userId) {
    res.status(401).json({ status: "UNAUTHORIZED" });
    return null;
  }
  return req.userId;
};

const handleOwnerAuthFailure = (
  res: Response,
  status: "BUSINESS_NOT_FOUND" | "BUSINESS_OWNERSHIP_REQUIRED",
) => {
  if (status === "BUSINESS_NOT_FOUND") {
    return res.status(404).json({ status });
  }
  return res.status(403).json({ status });
};

const handleBranchAuthFailure = (
  res: Response,
  status:
    | "BUSINESS_NOT_FOUND"
    | "BRANCH_NOT_FOUND"
    | "INSUFFICIENT_PERMISSION",
) => {
  if (status === "INSUFFICIENT_PERMISSION") {
    return res.status(403).json({ status });
  }
  return res.status(404).json({ status });
};

const statusHttpMap: Record<string, number> = {
  USER_NOT_FOUND: 404,
  USER_INACTIVE: 403,
  CATEGORY_NOT_FOUND: 404,
  BUSINESS_NOT_FOUND: 404,
  BRANCH_NOT_FOUND: 404,
  SERVICE_NOT_FOUND: 404,
  BRANCH_SERVICE_NOT_FOUND: 404,
  STAFF_NOT_FOUND: 404,
  INVITATION_NOT_FOUND: 404,
  OWNER_REQUIRED_FOR_BRANCH_MANAGER: 403,
  CANNOT_MODIFY_SELF_MEMBERSHIP: 403,
  INVITATION_IDENTITY_MISMATCH: 403,
  BUSINESS_SUSPENDED: 403,
  INVITATION_EXPIRED: 410,
  DUPLICATE_BUSINESS_NAME: 409,
  IDEMPOTENCY_KEY_CONFLICT: 409,
  DUPLICATE_BRANCH_NAME: 409,
  DUPLICATE_SERVICE_NAME: 409,
  BRANCH_SERVICE_ALREADY_EXISTS: 409,
  INVALID_VERIFICATION_TRANSITION: 409,
  BRANCH_HAS_ACTIVE_QUEUE_SESSION: 409,
  BRANCH_HAS_ACTIVE_QUEUE_ENTRIES: 409,
  BRANCH_HAS_ACTIVE_APPOINTMENTS: 409,
  SERVICE_HAS_ACTIVE_QUEUE_WORK: 409,
  SERVICE_HAS_ACTIVE_QUEUE_SESSION: 409,
  SERVICE_HAS_FUTURE_APPOINTMENTS: 409,
  TARGET_IS_BUSINESS_OWNER: 409,
  STAFF_MEMBER_ALREADY_EXISTS: 409,
  STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS: 409,
  STAFF_HAS_ACTIVE_QUEUE_ENTRIES: 409,
  INVITATION_ALREADY_PENDING: 409,
  INVITATION_NOT_PENDING: 409,
  INVITATION_REVOKED: 409,
  INVITATION_ALREADY_USED: 409,
};

const respondFailure = (res: Response, status: string, extra?: object) => {
  const httpStatus = statusHttpMap[status] ?? 409;
  return res.status(httpStatus).json({ status, ...extra });
};

export const registerBusinessRequest = async (req: Request, res: Response) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const body = parse(registerBusinessBodySchema, req.body, res);
  if (!body) return;

  const result = await registerBusiness(userId, body);
  if (result.status !== "CREATED" && result.status !== "REPLAYED") {
    return respondFailure(res, result.status);
  }
  return res
    .status(result.status === "CREATED" ? 201 : 200)
    .json({ data: result.business });
};

export const listOwnedBusinessesRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const data = await listOwnedBusinesses(userId, pagination);
  return res.status(200).json({ data });
};

export const getOwnedBusinessDetailsRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const business = await getOwnedBusinessDetails(params.businessId);
  if (!business) return res.status(404).json({ status: "BUSINESS_NOT_FOUND" });
  return res.status(200).json({ data: business });
};

export const updateOwnedBusinessProfileRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateBusinessProfileBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const result = await updateOwnedBusinessProfile(
    userId,
    params.businessId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.business });
};

export const updateOwnedBusinessCategoriesRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateBusinessCategoriesBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const result = await updateOwnedBusinessCategories(
    userId,
    params.businessId,
    body.categoryIds,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.business });
};

export const updateOwnedBusinessStatusRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateBusinessStatusBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const result = await updateOwnedBusinessStatus(
    userId,
    params.businessId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.business });
};

export const getBusinessVerificationStatusRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const verification = await getOwnedBusinessVerificationStatus(
    params.businessId,
  );
  if (!verification) {
    return res.status(404).json({ status: "BUSINESS_NOT_FOUND" });
  }
  return res.status(200).json({ data: verification });
};

export const submitBusinessForVerificationRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const result = await submitBusinessForVerification(userId, params.businessId);
  if (result.status !== "OK") {
    return respondFailure(
      res,
      result.status,
      result.currentStatus ? { currentStatus: result.currentStatus } : undefined,
    );
  }
  return res.status(200).json({ data: result.verification });
};

export const createBranchRequest = async (req: Request, res: Response) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(createBranchBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const result = await createBranch(userId, params.businessId, body);
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(201).json({ data: result.branch });
};

export const listManagedBranchesRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const result = await listManagedBusinessBranches(
    userId,
    params.businessId,
    pagination,
  );
  if (result.status !== "OK") {
    return res
      .status(result.status === "BUSINESS_NOT_FOUND" ? 404 : 403)
      .json({ status: result.status });
  }
  return res.status(200).json({ data: result.data });
};

export const getManagedBranchDetailsRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const branch = await getManagedBranchDetails(
    params.businessId,
    params.branchId,
  );
  if (!branch) return res.status(404).json({ status: "BRANCH_NOT_FOUND" });
  return res.status(200).json({ data: branch });
};

export const updateManagedBranchRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateBranchBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await updateManagedBranch(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.branch });
};

export const updateManagedBranchStatusRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateBranchStatusBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await updateManagedBranchStatus(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.branch });
};

export const listBusinessServicesRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const auth = await resolveBusinessOwnerOrManagerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status === "BUSINESS_NOT_FOUND") {
    return res.status(404).json({ status: "BUSINESS_NOT_FOUND" });
  }
  if (auth.status === "INSUFFICIENT_PERMISSION") {
    return res.status(403).json({ status: "INSUFFICIENT_PERMISSION" });
  }

  const data = await listBusinessCatalogServices(params.businessId, pagination);
  return res.status(200).json({ data });
};

export const createBusinessServiceRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(createServiceBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const result = await createBusinessCatalogService(
    userId,
    params.businessId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(201).json({ data: result.service });
};

export const updateBusinessServiceRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessServiceParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateServiceBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBusinessOwnerAuthorization(
    userId,
    params.businessId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleOwnerAuthFailure(res, auth.status);
  }

  const result = await updateBusinessCatalogService(
    userId,
    params.businessId,
    params.serviceId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.service });
};

export const listManagedBranchServicesRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const data = await listManagedBranchServices(
    params.businessId,
    params.branchId,
    pagination,
  );
  return res.status(200).json({ data });
};

export const assignServiceToBranchRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(assignBranchServiceBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await assignServiceToBranch(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(201).json({ data: result.branchService });
};

export const updateManagedBranchServiceRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchServiceParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateBranchServiceBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await updateManagedBranchService(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    params.branchServiceId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.branchService });
};

export const listManagedBranchStaffRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const data = await listManagedBranchStaff(
    params.businessId,
    params.branchId,
    pagination,
  );
  return res.status(200).json({ data });
};

export const addBranchStaffMemberRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(addBranchStaffBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await addBranchStaffMember(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(201).json({ data: result.staff });
};

export const updateManagedBranchStaffRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchStaffParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateBranchStaffBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await updateManagedBranchStaff(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    params.staffId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.staff });
};

export const removeManagedBranchStaffRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchStaffParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(removeBranchStaffBodySchema, req.body, res);
  if (body === null) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await removeManagedBranchStaff(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    params.staffId,
    body?.reason ?? null,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.data });
};

export const createBranchStaffInvitationRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(createStaffInvitationBodySchema, req.body, res);
  if (!body) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await createBranchStaffInvitation(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(201).json({
    data: {
      invitation: result.invitation,
      invitationToken: result.invitationToken,
      deliveryStatus: result.deliveryStatus,
    },
  });
};

export const listBranchStaffInvitationsRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchParamsSchema, req.params, res);
  if (!params) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const data = await listBranchStaffInvitations(
    params.businessId,
    params.branchId,
    pagination,
  );
  return res.status(200).json({ data });
};

export const revokeBranchStaffInvitationRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const params = parse(businessBranchInvitationParamsSchema, req.params, res);
  if (!params) return;

  const auth = await resolveBranchManagementAuthorization(
    userId,
    params.businessId,
    params.branchId,
  );
  if (auth.status !== "AUTHORIZED") {
    return handleBranchAuthFailure(res, auth.status);
  }

  const result = await revokeBranchStaffInvitation(
    {
      userId: auth.userId,
      branchStaffId: auth.branchStaffId,
      isOwner: auth.isOwner,
    },
    params.businessId,
    params.branchId,
    params.invitationId,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.invitation });
};

export const acceptBranchStaffInvitationRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireUserId(req, res);
  if (!userId) return;

  const body = parse(acceptStaffInvitationBodySchema, req.body, res);
  if (!body) return;

  const result = await acceptBranchStaffInvitation(userId, body.token);
  if (result.status !== "OK") return respondFailure(res, result.status);
  return res.status(200).json({ data: result.data });
};
