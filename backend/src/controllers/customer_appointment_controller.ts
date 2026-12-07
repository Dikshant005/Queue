import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { getAvailableAppointmentSlots } from "../services/appointment_scheduling_service.js";
import {
  getCustomerAppointmentDetail,
  listCustomerAppointmentHistory,
  listCustomerAppointments,
} from "../services/customer_appointment_query_service.js";
import {
  bookCustomerAppointment,
  cancelCustomerAppointment,
  rescheduleCustomerAppointment,
} from "../services/customer_appointment_service.js";
import {
  appointmentBranchParamsSchema,
  appointmentIdParamsSchema,
  availabilitySlotsQuerySchema,
  bookAppointmentBodySchema,
  cancelAppointmentBodySchema,
  rescheduleAppointmentBodySchema,
} from "../validators/customer_appointment_validator.js";
import { paginationQuerySchema } from "../validators/discovery_validator.js";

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

const statusCodes = {
  BRANCH_NOT_FOUND: 404,
  BRANCH_SERVICE_NOT_FOUND: 404,
  APPOINTMENT_NOT_FOUND: 404,
  APPOINTMENTS_NOT_ENABLED: 409,
  APPOINTMENT_SERVICE_UNAVAILABLE: 409,
  OUTSIDE_BOOKING_WINDOW: 409,
  BOOKING_CUTOFF_PASSED: 409,
  OUTSIDE_OPERATING_HOURS: 409,
  INVALID_SLOT_ALIGNMENT: 409,
  SLOT_UNAVAILABLE: 409,
  IDEMPOTENCY_KEY_CONFLICT: 409,
  APPOINTMENT_ALREADY_CHECKED_IN: 409,
  INVALID_APPOINTMENT_STATUS: 409,
  CANCELLATION_CUTOFF_PASSED: 409,
  RESCHEDULING_CUTOFF_PASSED: 409,
} as const;

export const getBranchAppointmentSlots = async (
  req: Request,
  res: Response,
) => {
  const params = parse(appointmentBranchParamsSchema, req.params, res);
  if (!params) return;

  const query = parse(availabilitySlotsQuerySchema, req.query, res);
  if (!query) return;

  const result = await getAvailableAppointmentSlots(
    params.branchId,
    query.date,
    query.branchServiceIds,
  );
  if (result.status !== "OK") {
    return res.status(statusCodes[result.status]).json({ status: result.status });
  }

  return res.status(200).json({ data: result.data });
};

export const bookAppointment = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(appointmentBranchParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(bookAppointmentBodySchema, req.body, res);
  if (!body) return;

  const headerIdempotency = req.get("idempotency-key");
  let idempotencyKey = body.idempotencyKey;
  if (headerIdempotency !== undefined) {
    const trimmedHeader = headerIdempotency.trim();
    if (!trimmedHeader || trimmedHeader.length > 200) {
      return res.status(400).json({
        status: "VALIDATION_ERROR",
        errors: [
          {
            path: ["idempotency-key"],
            message: "Idempotency-Key header must be 1 to 200 characters.",
          },
        ],
      });
    }
    if (idempotencyKey && idempotencyKey !== trimmedHeader) {
      return res.status(400).json({
        status: "VALIDATION_ERROR",
        errors: [
          {
            path: ["idempotencyKey"],
            message: "Body idempotencyKey does not match Idempotency-Key header.",
          },
        ],
      });
    }
    idempotencyKey = idempotencyKey ?? trimmedHeader;
  }

  const result = await bookCustomerAppointment(userId, params.branchId, {
    branchServiceIds: body.branchServiceIds,
    scheduledStart: body.scheduledStart,
    ...(idempotencyKey ? { idempotencyKey } : {}),
  });

  if (result.status === "CREATED" || result.status === "REPLAYED") {
    return res
      .status(result.status === "CREATED" ? 201 : 200)
      .json({ data: result.data });
  }

  return res.status(statusCodes[result.status]).json({ status: result.status });
};

export const getMyAppointments = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const data = await listCustomerAppointments(userId, pagination);
  return res.status(200).json({ data });
};

export const getMyAppointmentHistory = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const data = await listCustomerAppointmentHistory(userId, pagination);
  return res.status(200).json({ data });
};

export const getMyAppointmentDetail = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(appointmentIdParamsSchema, req.params, res);
  if (!params) return;

  const appointment = await getCustomerAppointmentDetail(
    userId,
    params.appointmentId,
  );
  if (!appointment) {
    return res.status(404).json({ status: "APPOINTMENT_NOT_FOUND" });
  }

  return res.status(200).json({ data: appointment });
};

export const cancelMyAppointment = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(appointmentIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(cancelAppointmentBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await cancelCustomerAppointment(
    userId,
    params.appointmentId,
    body,
  );
  if (result.status === "CANCELLED" || result.status === "ALREADY_CANCELLED") {
    return res.status(200).json({ data: result.data });
  }

  return res.status(statusCodes[result.status]).json({ status: result.status });
};

export const rescheduleMyAppointment = async (req: Request, res: Response) => {
  const userId = requireCustomerId(req, res);
  if (!userId) return;

  const params = parse(appointmentIdParamsSchema, req.params, res);
  if (!params) return;

  const body = parse(rescheduleAppointmentBodySchema, req.body, res);
  if (!body) return;

  const result = await rescheduleCustomerAppointment(
    userId,
    params.appointmentId,
    body,
  );
  if (result.status === "RESCHEDULED") {
    return res.status(200).json({ data: result.data });
  }

  return res.status(statusCodes[result.status]).json({ status: result.status });
};
