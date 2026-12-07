import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { QueuePermission } from "../../generated/prisma/enums.js";
import { resolveBranchStaffAuthorization } from "../services/branch_staff_authorization_service.js";
import {
  cancelBranchAppointmentByStaff,
  completeBranchAppointmentByStaff,
  getBranchAppointmentDetail,
  listBranchAppointments,
  markBranchAppointmentNoShowByStaff,
  type StaffAppointmentFailure,
} from "../services/staff_appointment_service.js";
import { branchIdParamsSchema } from "../validators/discovery_validator.js";
import {
  listBranchAppointmentsQuerySchema,
  staffAppointmentParamsSchema,
  staffAppointmentTransitionBodySchema,
  staffCancelAppointmentBodySchema,
} from "../validators/staff_appointment_validator.js";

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

const failureStatusCodes: Record<StaffAppointmentFailure, number> = {
  BRANCH_NOT_FOUND: 404,
  APPOINTMENT_NOT_FOUND: 404,
  INVALID_APPOINTMENT_STATUS: 409,
  APPOINTMENT_ALREADY_CHECKED_IN: 409,
  APPOINTMENT_NO_SHOW_TOO_EARLY: 409,
};

const authorizeAppointmentManager = async <T extends { branchId: string }>(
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
  if (!authorization.permissions.has(QueuePermission.MANAGE_APPOINTMENTS)) {
    res.status(403).json({ status: "INSUFFICIENT_PERMISSION" });
    return null;
  }

  return {
    ...params,
    actor: {
      userId: req.userId,
      branchStaffId: authorization.branchStaffId,
      isOwner: authorization.isOwner,
      roles: authorization.roles,
    },
  };
};

export const listBranchAppointmentsRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentManager(req, res, branchIdParamsSchema);
  if (!auth) return;

  const query = parse(listBranchAppointmentsQuerySchema, req.query, res);
  if (!query) return;

  const result = await listBranchAppointments(auth.branchId, query);
  if (result.status !== "OK") {
    return res
      .status(failureStatusCodes[result.status])
      .json({ status: result.status });
  }
  return res.status(200).json({ data: result.data });
};

export const getBranchAppointmentDetailRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentManager(
    req,
    res,
    staffAppointmentParamsSchema,
  );
  if (!auth) return;

  const result = await getBranchAppointmentDetail(
    auth.branchId,
    auth.appointmentId,
  );
  if (result.status !== "OK") {
    return res
      .status(failureStatusCodes[result.status])
      .json({ status: result.status });
  }
  return res.status(200).json({ data: result.data });
};

export const cancelBranchAppointmentRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentManager(
    req,
    res,
    staffAppointmentParamsSchema,
  );
  if (!auth) return;

  const body = parse(staffCancelAppointmentBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await cancelBranchAppointmentByStaff(
    auth.branchId,
    auth.appointmentId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") {
    return res
      .status(failureStatusCodes[result.status])
      .json({ status: result.status });
  }
  return res.status(200).json({ data: result.data });
};

export const completeBranchAppointmentRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentManager(
    req,
    res,
    staffAppointmentParamsSchema,
  );
  if (!auth) return;

  const body = parse(staffAppointmentTransitionBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await completeBranchAppointmentByStaff(
    auth.branchId,
    auth.appointmentId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") {
    return res
      .status(failureStatusCodes[result.status])
      .json({ status: result.status });
  }
  return res.status(200).json({ data: result.data });
};

export const markBranchAppointmentNoShowRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentManager(
    req,
    res,
    staffAppointmentParamsSchema,
  );
  if (!auth) return;

  const body = parse(staffAppointmentTransitionBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await markBranchAppointmentNoShowByStaff(
    auth.branchId,
    auth.appointmentId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") {
    return res
      .status(failureStatusCodes[result.status])
      .json({ status: result.status });
  }
  return res.status(200).json({ data: result.data });
};
