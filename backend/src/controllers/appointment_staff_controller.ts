import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { QueuePermission } from "../../generated/prisma/enums.js";
import {
  createBranchClosure,
  deleteBranchClosure,
  listBranchClosures,
  updateBranchClosure,
  type AppointmentConfigurationFailure,
} from "../services/appointment_configuration_service.js";
import {
  createBranchOperatingHours,
  deleteBranchOperatingHours,
  getBranchAppointmentConfiguration,
  listBranchOperatingHours,
  replaceWeekdayOperatingHours,
  updateBranchOperatingHours,
  upsertBranchAppointmentConfiguration,
} from "../services/appointment_configuration_service.js";
import { resolveBranchStaffAuthorization } from "../services/branch_staff_authorization_service.js";
import {
  assignStaffServiceQualification,
  createStaffSchedule,
  deleteStaffSchedule,
  getBranchStaffAvailability,
  listBranchStaff,
  removeStaffServiceQualification,
  replaceStaffWeekdaySchedules,
  updateBranchStaffStatus,
  updateStaffSchedule,
  type StaffAvailabilityFailure,
} from "../services/staff_availability_management_service.js";
import {
  assignStaffServiceBodySchema,
  branchStaffParamsSchema,
  closureParamsSchema,
  createBranchClosureBodySchema,
  createOperatingHoursBodySchema,
  createStaffScheduleBodySchema,
  operatingHoursParamsSchema,
  operatingHoursWeekdayParamsSchema,
  optionalAuditReasonBodySchema,
  replaceStaffWeekdaySchedulesBodySchema,
  replaceWeekdayOperatingHoursBodySchema,
  staffScheduleParamsSchema,
  staffScheduleWeekdayParamsSchema,
  staffServiceParamsSchema,
  updateAppointmentConfigBodySchema,
  updateBranchClosureBodySchema,
  updateBranchStaffStatusBodySchema,
  updateOperatingHoursBodySchema,
  updateStaffScheduleBodySchema,
  upsertAppointmentConfigBodySchema,
} from "../validators/appointment_staff_validator.js";
import {
  branchIdParamsSchema,
  paginationQuerySchema,
} from "../validators/discovery_validator.js";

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

type FailureStatus = AppointmentConfigurationFailure | StaffAvailabilityFailure;

const failureStatusCodes: Record<FailureStatus, number> = {
  BRANCH_NOT_FOUND: 404,
  INVALID_TIMEZONE: 400,
  INVALID_CONFIGURATION: 400,
  CONFIGURATION_CONFLICTS_WITH_APPOINTMENTS: 409,
  OPERATING_HOURS_NOT_FOUND: 404,
  OPERATING_HOURS_CONFLICT: 409,
  OPERATING_HOURS_OVERLAP: 409,
  OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS: 409,
  CLOSURE_NOT_FOUND: 404,
  CLOSURE_ALREADY_EXISTS: 409,
  CLOSURE_CONFLICTS_WITH_APPOINTMENTS: 409,
  STAFF_NOT_FOUND: 404,
  STAFF_INACTIVE: 409,
  STAFF_SCHEDULE_NOT_FOUND: 404,
  STAFF_SCHEDULE_OVERLAP: 409,
  STAFF_SCHEDULE_CONFLICTS_WITH_APPOINTMENTS: 409,
  BRANCH_SERVICE_NOT_FOUND: 404,
  STAFF_SERVICE_ALREADY_ASSIGNED: 409,
  STAFF_SERVICE_NOT_FOUND: 404,
  STAFF_QUALIFICATION_CONFLICTS_WITH_APPOINTMENTS: 409,
  STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS: 409,
  STAFF_HAS_ACTIVE_QUEUE_ENTRIES: 409,
};

const respondFailure = (res: Response, status: FailureStatus) =>
  res.status(failureStatusCodes[status]).json({ status });

const authorizeAppointmentAdmin = async <T extends { branchId: string }>(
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

export const getBranchAppointmentConfigurationRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchIdParamsSchema);
  if (!auth) return;

  const result = await getBranchAppointmentConfiguration(auth.branchId);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const upsertBranchAppointmentConfigurationRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchIdParamsSchema);
  if (!auth) return;

  const body = parse(upsertAppointmentConfigBodySchema, req.body, res);
  if (!body) return;

  const result = await upsertBranchAppointmentConfiguration(
    auth.branchId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(result.created ? 201 : 200).json({ data: result.data });
};

export const updateBranchAppointmentConfigurationRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchIdParamsSchema);
  if (!auth) return;

  const body = parse(updateAppointmentConfigBodySchema, req.body, res);
  if (!body) return;

  const result = await upsertBranchAppointmentConfiguration(
    auth.branchId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const listBranchOperatingHoursRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchIdParamsSchema);
  if (!auth) return;

  const result = await listBranchOperatingHours(auth.branchId);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const createBranchOperatingHoursRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchIdParamsSchema);
  if (!auth) return;

  const body = parse(createOperatingHoursBodySchema, req.body, res);
  if (!body) return;

  const result = await createBranchOperatingHours(
    auth.branchId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(201).json({ data: result.data });
};

export const updateBranchOperatingHoursRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(
    req,
    res,
    operatingHoursParamsSchema,
  );
  if (!auth) return;

  const body = parse(updateOperatingHoursBodySchema, req.body, res);
  if (!body) return;

  const result = await updateBranchOperatingHours(
    auth.branchId,
    auth.operatingHoursId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const deleteBranchOperatingHoursRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(
    req,
    res,
    operatingHoursParamsSchema,
  );
  if (!auth) return;

  const body = parse(optionalAuditReasonBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await deleteBranchOperatingHours(
    auth.branchId,
    auth.operatingHoursId,
    auth.actor,
    body.reason ?? null,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const replaceWeekdayOperatingHoursRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(
    req,
    res,
    operatingHoursWeekdayParamsSchema,
  );
  if (!auth) return;

  const body = parse(replaceWeekdayOperatingHoursBodySchema, req.body, res);
  if (!body) return;

  const result = await replaceWeekdayOperatingHours(
    auth.branchId,
    auth.dayOfWeek,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const listBranchClosuresRequest = async (req: Request, res: Response) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchIdParamsSchema);
  if (!auth) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const result = await listBranchClosures(auth.branchId, pagination);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const createBranchClosureRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchIdParamsSchema);
  if (!auth) return;

  const body = parse(createBranchClosureBodySchema, req.body, res);
  if (!body) return;

  const result = await createBranchClosure(auth.branchId, auth.actor, body);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(201).json({ data: result.data });
};

export const updateBranchClosureRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, closureParamsSchema);
  if (!auth) return;

  const body = parse(updateBranchClosureBodySchema, req.body, res);
  if (!body) return;

  const result = await updateBranchClosure(
    auth.branchId,
    auth.closureId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const deleteBranchClosureRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, closureParamsSchema);
  if (!auth) return;

  const body = parse(optionalAuditReasonBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await deleteBranchClosure(
    auth.branchId,
    auth.closureId,
    auth.actor,
    body.reason ?? null,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const listBranchStaffRequest = async (req: Request, res: Response) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchIdParamsSchema);
  if (!auth) return;

  const pagination = parse(paginationQuerySchema, req.query, res);
  if (!pagination) return;

  const result = await listBranchStaff(auth.branchId, pagination);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const getBranchStaffAvailabilityRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchStaffParamsSchema);
  if (!auth) return;

  const result = await getBranchStaffAvailability(auth.branchId, auth.staffId);
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const createStaffScheduleRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchStaffParamsSchema);
  if (!auth) return;

  const body = parse(createStaffScheduleBodySchema, req.body, res);
  if (!body) return;

  const result = await createStaffSchedule(
    auth.branchId,
    auth.staffId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(201).json({ data: result.data });
};

export const updateStaffScheduleRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, staffScheduleParamsSchema);
  if (!auth) return;

  const body = parse(updateStaffScheduleBodySchema, req.body, res);
  if (!body) return;

  const result = await updateStaffSchedule(
    auth.branchId,
    auth.staffId,
    auth.scheduleId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const deleteStaffScheduleRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, staffScheduleParamsSchema);
  if (!auth) return;

  const body = parse(optionalAuditReasonBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await deleteStaffSchedule(
    auth.branchId,
    auth.staffId,
    auth.scheduleId,
    auth.actor,
    body.reason ?? null,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const replaceStaffWeekdaySchedulesRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(
    req,
    res,
    staffScheduleWeekdayParamsSchema,
  );
  if (!auth) return;

  const body = parse(replaceStaffWeekdaySchedulesBodySchema, req.body, res);
  if (!body) return;

  const result = await replaceStaffWeekdaySchedules(
    auth.branchId,
    auth.staffId,
    auth.dayOfWeek,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const assignStaffServiceQualificationRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchStaffParamsSchema);
  if (!auth) return;

  const body = parse(assignStaffServiceBodySchema, req.body, res);
  if (!body) return;

  const result = await assignStaffServiceQualification(
    auth.branchId,
    auth.staffId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(201).json({ data: result.data });
};

export const removeStaffServiceQualificationRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, staffServiceParamsSchema);
  if (!auth) return;

  const body = parse(optionalAuditReasonBodySchema, req.body ?? {}, res);
  if (!body) return;

  const result = await removeStaffServiceQualification(
    auth.branchId,
    auth.staffId,
    auth.branchServiceId,
    auth.actor,
    body.reason ?? null,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};

export const updateBranchStaffStatusRequest = async (
  req: Request,
  res: Response,
) => {
  const auth = await authorizeAppointmentAdmin(req, res, branchStaffParamsSchema);
  if (!auth) return;

  const body = parse(updateBranchStaffStatusBodySchema, req.body, res);
  if (!body) return;

  const result = await updateBranchStaffStatus(
    auth.branchId,
    auth.staffId,
    auth.actor,
    body,
  );
  if (result.status !== "OK") return respondFailure(res, result.status);

  return res.status(200).json({ data: result.data });
};
