import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  createCustomerReview,
  deleteCustomerReview,
  getCustomerReviewDetail,
  listCustomerReviews,
  reportReviewByCustomer,
  updateCustomerReview,
  type CustomerReviewFailure,
} from "../services/customer_review_service.js";
import {
  createReviewBodySchema,
  listMyReviewsQuerySchema,
  reportReviewBodySchema,
  reviewIdParamsSchema,
  updateReviewBodySchema,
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

const requireCustomerId = (req: Request, res: Response): string | null => {
  if (!req.userId) {
    res.status(401).json({ status: "UNAUTHORIZED" });
    return null;
  }
  return req.userId;
};

const failureStatusCodes: Record<CustomerReviewFailure, number> = {
  QUEUE_ENTRY_NOT_FOUND: 404,
  APPOINTMENT_NOT_FOUND: 404,
  REVIEW_NOT_FOUND: 404,
  INVALID_REVIEW_SERVICE: 400,
  INTERACTION_NOT_COMPLETED: 409,
  REVIEW_ALREADY_EXISTS: 409,
  CANNOT_REPORT_OWN_REVIEW: 409,
  REVIEW_ALREADY_REPORTED: 409,
};

const respondFailure = (res: Response, status: CustomerReviewFailure) =>
  res.status(failureStatusCodes[status]).json({ status });

export const createMyReviewRequest = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const body = parse(createReviewBodySchema, req.body, res);
  if (!body) return;

  const result = await createCustomerReview(userId, body);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(201).json({ data: result.data });
};

export const listMyReviewsRequest = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const query = parse(listMyReviewsQuerySchema, req.query, res);
  if (!query) return;

  const result = await listCustomerReviews(userId, query);
  return res.status(200).json({ data: result });
};

export const getMyReviewDetailRequest = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(reviewIdParamsSchema, req.params, res);
  if (!params) return;

  const review = await getCustomerReviewDetail(userId, params.reviewId);
  if (!review) return res.status(404).json({ status: "REVIEW_NOT_FOUND" });

  return res.status(200).json({ data: review });
};

export const updateMyReviewRequest = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(reviewIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(updateReviewBodySchema, req.body, res);
  if (!body) return;

  const result = await updateCustomerReview(userId, params.reviewId, body);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const deleteMyReviewRequest = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(reviewIdParamsSchema, req.params, res);
  if (!params) return;

  const result = await deleteCustomerReview(userId, params.reviewId);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const reportReviewRequest = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(reviewIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(reportReviewBodySchema, req.body, res);
  if (!body) return;

  const result = await reportReviewByCustomer(userId, params.reviewId, body);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(201).json({ data: result.data });
};
