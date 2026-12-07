import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  addCustomerSupportMessage,
  closeCustomerSupportTicket,
  createCustomerSupportTicket,
  getCustomerSupportTicketDetail,
  listCustomerSupportTickets,
  reopenCustomerSupportTicket,
  type SupportTicketFailure,
} from "../services/support_service.js";
import {
  addSupportMessageBodySchema,
  createSupportTicketBodySchema,
  listMySupportTicketsQuerySchema,
  ticketIdParamsSchema,
  ticketTransitionReasonBodySchema,
} from "../validators/support_validator.js";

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

const failureStatusCodes: Record<SupportTicketFailure, number> = {
  QUEUE_ENTRY_NOT_FOUND: 404,
  APPOINTMENT_NOT_FOUND: 404,
  REVIEW_NOT_FOUND: 404,
  TICKET_NOT_FOUND: 404,
  TICKET_NOT_OPEN_FOR_MESSAGES: 409,
  INVALID_TICKET_STATUS_TRANSITION: 409,
  REOPEN_WINDOW_EXPIRED: 409,
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD: 409,
};

const respondFailure = (res: Response, status: SupportTicketFailure) =>
  res.status(failureStatusCodes[status]).json({ status });

export const createSupportTicketRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const body = parse(createSupportTicketBodySchema, req.body, res);
  if (!body) return;

  const result = await createCustomerSupportTicket(userId, body);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(result.created ? 201 : 200).json({ data: result.data });
};

export const listMySupportTicketsRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const query = parse(listMySupportTicketsQuerySchema, req.query, res);
  if (!query) return;

  const result = await listCustomerSupportTickets(userId, query);
  return res.status(200).json({ data: result });
};

export const getMySupportTicketDetailRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(ticketIdParamsSchema, req.params, res);
  if (!params) return;

  const detail = await getCustomerSupportTicketDetail(userId, params.ticketId);
  if (!detail) return respondFailure(res, "TICKET_NOT_FOUND");

  return res.status(200).json({ data: detail });
};

export const addSupportMessageRequest = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(ticketIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(addSupportMessageBodySchema, req.body, res);
  if (!body) return;

  const result = await addCustomerSupportMessage(
    userId,
    params.ticketId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(result.created ? 201 : 200).json({ data: result.data });
};

export const closeSupportTicketRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(ticketIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(ticketTransitionReasonBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await closeCustomerSupportTicket(
    userId,
    params.ticketId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const reopenSupportTicketRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(ticketIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(ticketTransitionReasonBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await reopenCustomerSupportTicket(
    userId,
    params.ticketId,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};
