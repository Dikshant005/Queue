import * as z from "zod";
import { paginationQuerySchema } from "./discovery_validator.js";

const isValidCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
};

const calendarDateSchema = z
  .string()
  .trim()
  .refine(
    isValidCalendarDate,
    "Date must be a valid YYYY-MM-DD calendar date.",
  );

export const ACTIVITY_STATUS_VALUES = [
  "PENDING_APPROVAL",
  "WAITING",
  "CALLED",
  "READY_FOR_SERVICE",
  "IN_SERVICE",
  "DECLINED",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
] as const;

export type ActivityStatusFilter = (typeof ACTIVITY_STATUS_VALUES)[number];

const ACTIVITY_ID_PATTERN =
  /^(queue|appointment):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export const activityIdParamsSchema = z.object({
  activityId: z
    .string()
    .trim()
    .regex(
      ACTIVITY_ID_PATTERN,
      "activityId must match queue:<uuid> or appointment:<uuid>.",
    )
    .transform((value) => {
      const match = ACTIVITY_ID_PATTERN.exec(value)!;
      const prefix = match[1].toLowerCase();
      const entityId = match[2].toLowerCase();
      return {
        raw: `${prefix}:${entityId}`,
        activityType: (prefix === "queue" ? "QUEUE" : "APPOINTMENT") as
          | "QUEUE"
          | "APPOINTMENT",
        entityId,
      };
    }),
});

export const listCustomerActivityQuerySchema = z
  .object({
    page: paginationQuerySchema.shape.page,
    limit: paginationQuerySchema.shape.limit,
    type: z.enum(["QUEUE", "APPOINTMENT"]).optional(),
    status: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .pipe(z.enum(ACTIVITY_STATUS_VALUES))
      .optional(),
    fromDate: calendarDateSchema.optional(),
    toDate: calendarDateSchema.optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (query.fromDate && query.toDate && query.fromDate > query.toDate) {
      context.addIssue({
        code: "custom",
        message: "fromDate must be on or before toDate.",
        path: ["toDate"],
      });
    }
  });

export type ParsedActivityId = z.infer<
  typeof activityIdParamsSchema
>["activityId"];
export type ListCustomerActivityQuery = z.infer<
  typeof listCustomerActivityQuerySchema
>;
