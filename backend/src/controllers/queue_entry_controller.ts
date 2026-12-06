import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  getCustomerQueueEntryDetail,
  listCustomerActiveQueueEntries,
  listCustomerQueueHistory,
} from "../services/customer_queue_query_service.js";
import { submitCustomerQueueEntry } from "../services/queue_entry_service.js";
import { cancelCustomerQueueEntry } from "../services/queue_cancellation_service.js";
import { paginationQuerySchema } from "../validators/discovery_validator.js";
import {
  cancelQueueEntryBodySchema,
  customerQueueEntryParamsSchema,
  queueEntryParamsSchema,
  submitQueueEntryBodySchema,
} from "../validators/queue_entry_validator.js";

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

const statusCodes = {
  BRANCH_NOT_FOUND: 404,
  QUEUE_NOT_CONFIGURED: 409,
  NO_ACTIVE_SESSION: 409,
  QUEUE_STOPPING_INCOMING: 409,
  TASK_REQUIRES_ONE_SERVICE: 400,
  BRANCH_SERVICE_NOT_FOUND: 404,
  QUEUE_SERVICE_UNAVAILABLE: 409,
  QUEUE_LANE_UNAVAILABLE: 409,
  QUEUE_LANE_PAUSED: 409,
  DUPLICATE_ACTIVE_ENTRY: 409,
  IDEMPOTENCY_KEY_CONFLICT: 409,
} as const;

export const submitQueueEntry = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const params = parse(queueEntryParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(submitQueueEntryBodySchema, req.body, res);
  if (!body) return;

  const result = await submitCustomerQueueEntry(
    req.userId,
    params.branchId,
    body,
  );
  if (result.status === "CREATED" || result.status === "REPLAYED") {
    return res
      .status(result.status === "CREATED" ? 201 : 200)
      .json({
        data: {
          id: result.entry.id,
          entryType: result.entry.entryType,
          status: result.entry.status,
          createdAt: result.entry.createdAt,
          services: result.entry.services.map((service) => ({
            branchServiceId: service.branchServiceId,
            name: service.serviceNameSnapshot,
            price: service.servicePriceSnapshot.toNumber(),
            durationMinutes: service.durationMinutesSnapshot,
            order: service.serviceOrder,
          })),
        },
      });
  }

  return res
    .status(statusCodes[result.status])
    .json({ status: result.status });
};

const cancelStatusCodes = {
  ENTRY_NOT_FOUND: 404,
  FORBIDDEN: 403,
  INVALID_STATE_TRANSITION: 409,
  CAPACITY_NOT_RESERVED: 409,
  NO_ISSUED_TOKEN: 409,
  QUEUE_SESSION_UNAVAILABLE: 409,
  SESSION_CLOSED: 409,
  LANE_NOT_FOUND: 404,
  LANE_UNAVAILABLE: 409,
  LANE_PAUSED: 409,
  NO_WAITING_TOKEN: 409,
  CAPACITY_LIMIT_REACHED: 409,
  ENTRY_NOT_CALLED: 409,
  RESPONSE_DEADLINE_EXPIRED: 409,
  CANCELLATION_REASON_REQUIRED: 400,
  QUEUE_RELATIONSHIP_INVALID: 409,
  STAFF_NOT_FOUND: 404,
  STAFF_INACTIVE: 409,
  STAFF_SERVICE_INELIGIBLE: 409,
  STAFF_ALREADY_ASSIGNED: 409,
  STAFF_NOT_ASSIGNED: 409,
  SAME_STAFF_REASSIGNMENT: 409,
  INSUFFICIENT_PERMISSION: 403,
} as const;

export const cancelQueueEntry = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const params = parse(customerQueueEntryParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(cancelQueueEntryBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await cancelCustomerQueueEntry(
    req.userId,
    params.entryId,
    body.reason ?? null,
  );
  if (result.status === "CANCELLED" || result.status === "ALREADY_CANCELLED") {
    return res.status(200).json({ data: result.data });
  }

  return res
    .status(cancelStatusCodes[result.status])
    .json({ status: result.status });
};

export const getMyActiveQueueEntries = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const data = await listCustomerActiveQueueEntries(req.userId);
  return res.status(200).json({ data });
};

export const getMyQueueEntry = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const params = parse(customerQueueEntryParamsSchema, req.params, res);
  if (!params) return;

  const entry = await getCustomerQueueEntryDetail(req.userId, params.entryId);
  if (!entry) {
    return res.status(404).json({ status: "ENTRY_NOT_FOUND" });
  }

  return res.status(200).json({ data: entry });
};

export const getMyQueueHistory = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const query = parse(paginationQuerySchema, req.query, res);
  if (!query) return;

  const history = await listCustomerQueueHistory(req.userId, query);
  return res.status(200).json({ data: history });
};
