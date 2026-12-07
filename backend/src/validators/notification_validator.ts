import * as z from "zod";
import { paginationQuerySchema } from "./discovery_validator.js";

const parseBooleanQuery = (value: unknown): unknown => {
  if (value === undefined || value === "") return undefined;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return value;
};

export const notificationIdParamsSchema = z.object({
  notificationId: z.string().uuid(),
});

export const deviceIdParamsSchema = z.object({
  deviceId: z.string().uuid(),
});

export const listNotificationsQuerySchema = z
  .object({
    page: paginationQuerySchema.shape.page,
    limit: paginationQuerySchema.shape.limit,
    unreadOnly: z.preprocess(parseBooleanQuery, z.boolean().optional()),
    category: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .pipe(z.enum(["QUEUE", "APPOINTMENT", "SYSTEM"]))
      .optional(),
  })
  .strict();

export const registerDeviceBodySchema = z
  .object({
    fcmToken: z.string().trim().min(10).max(4096),
    platform: z
      .string()
      .trim()
      .transform((value) => value.toLowerCase())
      .pipe(z.enum(["android", "ios", "web"])),
    deviceLabel: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const revokeDeviceTokenBodySchema = z
  .object({
    fcmToken: z.string().trim().min(10).max(4096),
  })
  .strict();

export const upsertNotificationPreferencesBodySchema = z
  .object({
    pushEnabled: z.boolean().optional(),
    queueEnabled: z.boolean().optional(),
    appointmentEnabled: z.boolean().optional(),
  })
  .strict();

export const patchNotificationPreferencesBodySchema =
  upsertNotificationPreferencesBodySchema.superRefine((value, context) => {
    if (
      value.pushEnabled === undefined &&
      value.queueEnabled === undefined &&
      value.appointmentEnabled === undefined
    ) {
      context.addIssue({
        code: "custom",
        message: "Provide at least one preference field to update.",
      });
    }
  });

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type RegisterDeviceBody = z.infer<typeof registerDeviceBodySchema>;
export type RevokeDeviceTokenBody = z.infer<typeof revokeDeviceTokenBodySchema>;
export type UpdateNotificationPreferencesBody = z.infer<
  typeof upsertNotificationPreferencesBodySchema
>;
