import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  getBranchDetails,
  getBusinessDetails,
  listBranchServices,
  listBusinessBranches,
  listBusinessReviews,
  listBusinessesByCategory,
  searchBusinessesAndServices,
} from "../services/discovery_service.js";
import { getBranchQueueInformation } from "../services/queue_information_service.js";
import {
  branchIdParamsSchema,
  businessIdParamsSchema,
  categoryIdParamsSchema,
  paginationQuerySchema,
  searchQuerySchema,
} from "../validators/discovery_validator.js";

const parse = <T>(
  schema: ZodType<T>,
  input: unknown,
  res: Response,
): T | null => {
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

export const search = async (req: Request, res: Response) => {
  const query = parse(searchQuerySchema, req.query, res);
  if (!query) return;

  const results = await searchBusinessesAndServices(query);
  return res.status(200).json({ data: results });
};

export const getCategoryBusinesses = async (
  req: Request,
  res: Response,
) => {
  const params = parse(categoryIdParamsSchema, req.params, res);
  if (!params) return;
  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const result = await listBusinessesByCategory(
    params.categoryId,
    pagination,
  );
  if (!result) {
    return res.status(404).json({ status: "CATEGORY_NOT_FOUND" });
  }
  return res.status(200).json({ data: result });
};

export const getBusiness = async (req: Request, res: Response) => {
  const params = parse(businessIdParamsSchema, req.params, res);
  if (!params) return;

  const business = await getBusinessDetails(params.businessId);
  if (!business) {
    return res.status(404).json({ status: "BUSINESS_NOT_FOUND" });
  }
  return res.status(200).json({ data: business });
};

export const getBusinessBranches = async (
  req: Request,
  res: Response,
) => {
  const params = parse(businessIdParamsSchema, req.params, res);
  if (!params) return;
  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const result = await listBusinessBranches(
    params.businessId,
    pagination,
  );
  if (!result) {
    return res.status(404).json({ status: "BUSINESS_NOT_FOUND" });
  }
  return res.status(200).json({ data: result });
};

export const getBranch = async (req: Request, res: Response) => {
  const params = parse(branchIdParamsSchema, req.params, res);
  if (!params) return;

  const branch = await getBranchDetails(params.branchId);
  if (!branch) {
    return res.status(404).json({ status: "BRANCH_NOT_FOUND" });
  }
  return res.status(200).json({ data: branch });
};

export const getBranchQueue = async (req: Request, res: Response) => {
  const params = parse(branchIdParamsSchema, req.params, res);
  if (!params) return;

  const queue = await getBranchQueueInformation(params.branchId);
  if (!queue) {
    return res.status(404).json({ status: "BRANCH_NOT_FOUND" });
  }
  return res.status(200).json({ data: queue });
};

export const getBranchServices = async (
  req: Request,
  res: Response,
) => {
  const params = parse(branchIdParamsSchema, req.params, res);
  if (!params) return;
  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const services = await listBranchServices(params.branchId, pagination);
  if (!services) {
    return res.status(404).json({ status: "BRANCH_NOT_FOUND" });
  }
  return res.status(200).json({ data: services });
};

export const getBusinessReviews = async (
  req: Request,
  res: Response,
) => {
  const params = parse(businessIdParamsSchema, req.params, res);
  if (!params) return;
  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const reviews = await listBusinessReviews(
    params.businessId,
    pagination,
  );
  if (!reviews) {
    return res.status(404).json({ status: "BUSINESS_NOT_FOUND" });
  }
  return res.status(200).json({ data: reviews });
};
