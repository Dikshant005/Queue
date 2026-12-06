import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { QueuePermission } from "../../generated/prisma/enums.js";
import { listPendingQueueEntries } from "../services/pending_queue_entries_service.js";
import { resolveBranchStaffAuthorization } from "../services/branch_staff_authorization_service.js";
import {
  approveQueueEntry,
  declineQueueEntry,
} from "../services/queue_entry_review_service.js";
import { issueQueueEntryToken } from "../services/queue_token_issuance_service.js";
import {
  branchIdParamsSchema,
  paginationQuerySchema,
} from "../validators/discovery_validator.js";
import {
  declineQueueEntryBodySchema,
  queueStaffEntryParamsSchema,
} from "../validators/queue_staff_validator.js";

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

export const getPendingQueueEntries = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const params = parse(branchIdParamsSchema, req.params, res);
  if (!params) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const authorization = await resolveBranchStaffAuthorization(
    req.userId,
    params.branchId,
  );
  if (authorization.status === "BRANCH_NOT_FOUND") {
    return res.status(404).json({ status: "BRANCH_NOT_FOUND" });
  }
  if (authorization.status === "STAFF_MEMBERSHIP_REQUIRED") {
    return res.status(403).json({ status: "STAFF_MEMBERSHIP_REQUIRED" });
  }
  if (!authorization.permissions.has(QueuePermission.REVIEW_REQUESTS)) {
    return res.status(403).json({ status: "INSUFFICIENT_PERMISSION" });
  }

  const result = await listPendingQueueEntries(params.branchId, pagination);
  return res.status(200).json({
    data: {
      items: result.items.map((entry) => ({
        id: entry.id,
        entryType: entry.entryType,
        status: entry.status,
        submittedAt: entry.createdAt,
        customer: {
          fullName: entry.customer.fullName,
          phone: entry.customer.phone,
        },
        services: entry.services.map((service) => ({
          branchServiceId: service.branchServiceId,
          name: service.serviceNameSnapshot,
          price: service.servicePriceSnapshot.toNumber(),
          durationMinutes: service.durationMinutesSnapshot,
          order: service.serviceOrder,
        })),
        lane: entry.lane,
        session: entry.sessionLane.session,
      })),
      pagination: result.pagination,
    },
  });
};

const reviewStatusCodes = {
  ENTRY_NOT_FOUND: 404,
  ENTRY_NOT_PENDING: 409,
  ENTRY_NOT_APPROVABLE: 409,
  QUEUE_SESSION_UNAVAILABLE: 409,
  QUEUE_LANE_UNAVAILABLE: 409,
  QUEUE_LANE_PAUSED: 409,
  QUEUE_SERVICE_UNAVAILABLE: 409,
  LANE_FULL: 409,
  ENTRY_NOT_WAITING: 409,
  CAPACITY_NOT_RESERVED: 409,
  FIFO_ORDER_VIOLATION: 409,
  TOKEN_PREFIX_NOT_CONFIGURED: 409,
  ENTRY_QUEUE_RELATIONSHIP_INVALID: 409,
} as const;

type EntryActionPermission =
  | typeof QueuePermission.APPROVE_REQUESTS
  | typeof QueuePermission.DECLINE_REQUESTS
  | typeof QueuePermission.ISSUE_TOKENS;

const authorizeEntryAction = async (
  req: Request,
  res: Response,
  permission: EntryActionPermission,
) => {
  if (!req.userId) {
    res.status(401).json({ status: "UNAUTHORIZED" });
    return null;
  }

  const params = parse(queueStaffEntryParamsSchema, req.params, res);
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
  if (!authorization.permissions.has(permission)) {
    res.status(403).json({ status: "INSUFFICIENT_PERMISSION" });
    return null;
  }

  return {
    ...params,
    actor: {
      userId: req.userId,
      branchStaffId: authorization.branchStaffId,
    },
  };
};

export const approveQueueEntryRequest = async (
  req: Request,
  res: Response,
) => {
  const authorized = await authorizeEntryAction(
    req,
    res,
    QueuePermission.APPROVE_REQUESTS,
  );
  if (!authorized) return;

  const result = await approveQueueEntry(
    authorized.branchId,
    authorized.entryId,
    authorized.actor,
  );
  if (result.status === "APPROVED") {
    return res.status(200).json({
      data: {
        id: result.entryId,
        status: "WAITING",
        capacityReserved: true,
        reservedCount: result.reservedCount,
      },
    });
  }
  return res
    .status(reviewStatusCodes[result.status])
    .json({ status: result.status });
};

export const declineQueueEntryRequest = async (
  req: Request,
  res: Response,
) => {
  const authorized = await authorizeEntryAction(
    req,
    res,
    QueuePermission.DECLINE_REQUESTS,
  );
  if (!authorized) return;

  const body = parse(
    declineQueueEntryBodySchema,
    req.body ?? {},
    res,
  );
  if (!body) return;

  const result = await declineQueueEntry(
    authorized.branchId,
    authorized.entryId,
    authorized.actor,
    body.reason ?? null,
  );
  if (result.status === "DECLINED") {
    return res.status(200).json({
      data: {
        id: result.entryId,
        status: "DECLINED",
        reason: result.reason,
      },
    });
  }
  return res
    .status(reviewStatusCodes[result.status])
    .json({ status: result.status });
};

export const issueQueueEntryTokenRequest = async (
  req: Request,
  res: Response,
) => {
  const authorized = await authorizeEntryAction(
    req,
    res,
    QueuePermission.ISSUE_TOKENS,
  );
  if (!authorized) return;

  const result = await issueQueueEntryToken(
    authorized.branchId,
    authorized.entryId,
    authorized.actor,
  );
  if (result.status === "ISSUED" || result.status === "ALREADY_ISSUED") {
    return res.status(200).json({ data: result.data });
  }
  return res
    .status(reviewStatusCodes[result.status])
    .json({ status: result.status });
};
