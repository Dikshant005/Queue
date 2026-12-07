import type { Request, Response } from "express";
import type { ZodType } from "zod";
import {
  getCustomerNotificationPreferences,
  getCustomerUnreadNotificationCount,
  listCustomerNotifications,
  markAllCustomerNotificationsRead,
  markCustomerNotificationRead,
  registerCustomerDeviceToken,
  revokeCustomerDeviceById,
  revokeCustomerDeviceByToken,
  upsertCustomerNotificationPreferences,
} from "../services/notification_service.js";
import {
  deviceIdParamsSchema,
  listNotificationsQuerySchema,
  notificationIdParamsSchema,
  patchNotificationPreferencesBodySchema,
  registerDeviceBodySchema,
  revokeDeviceTokenBodySchema,
  upsertNotificationPreferencesBodySchema,
} from "../validators/notification_validator.js";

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

export const getMyNotifications = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const query = parse(listNotificationsQuerySchema, req.query, res);
  if (!query) return;

  const data = await listCustomerNotifications(req.userId, query);
  return res.status(200).json({ data });
};

export const getMyUnreadNotificationCount = async (
  req: Request,
  res: Response,
) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const data = await getCustomerUnreadNotificationCount(req.userId);
  return res.status(200).json({ data });
};

export const markNotificationReadRequest = async (
  req: Request,
  res: Response,
) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const params = parse(notificationIdParamsSchema, req.params, res);
  if (!params) return;

  const updated = await markCustomerNotificationRead(
    req.userId,
    params.notificationId,
  );
  if (!updated) {
    return res.status(404).json({ status: "NOTIFICATION_NOT_FOUND" });
  }

  return res.status(200).json({ data: updated });
};

export const markAllNotificationsReadRequest = async (
  req: Request,
  res: Response,
) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const data = await markAllCustomerNotificationsRead(req.userId);
  return res.status(200).json({ data });
};

export const registerMyDeviceToken = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const body = parse(registerDeviceBodySchema, req.body, res);
  if (!body) return;

  const data = await registerCustomerDeviceToken(req.userId, body);
  return res.status(201).json({ data });
};

export const revokeMyDeviceById = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const params = parse(deviceIdParamsSchema, req.params, res);
  if (!params) return;

  const revoked = await revokeCustomerDeviceById(req.userId, params.deviceId);
  if (!revoked) {
    return res.status(404).json({ status: "DEVICE_NOT_FOUND" });
  }

  return res.status(200).json({ data: revoked });
};

export const revokeMyDeviceByToken = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const body = parse(revokeDeviceTokenBodySchema, req.body, res);
  if (!body) return;

  const revoked = await revokeCustomerDeviceByToken(req.userId, body.fcmToken);
  if (!revoked) {
    return res.status(404).json({ status: "DEVICE_NOT_FOUND" });
  }

  return res.status(200).json({ data: revoked });
};

export const getMyNotificationPreferences = async (
  req: Request,
  res: Response,
) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const data = await getCustomerNotificationPreferences(req.userId);
  return res.status(200).json({ data });
};

export const upsertMyNotificationPreferences = async (
  req: Request,
  res: Response,
) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const body = parse(upsertNotificationPreferencesBodySchema, req.body ?? {}, res);
  if (!body) return;

  const data = await upsertCustomerNotificationPreferences(req.userId, body);
  return res.status(200).json({ data });
};

export const patchMyNotificationPreferences = async (
  req: Request,
  res: Response,
) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const body = parse(patchNotificationPreferencesBodySchema, req.body, res);
  if (!body) return;

  const data = await upsertCustomerNotificationPreferences(req.userId, body);
  return res.status(200).json({ data });
};
