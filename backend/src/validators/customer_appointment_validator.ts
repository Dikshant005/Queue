import * as z from "zod";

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

const isoDateTimeWithOffsetSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
        value,
      ) && !Number.isNaN(Date.parse(value)),
    "scheduledStart must be a valid ISO-8601 datetime with timezone offset or Z.",
  )
  .transform((value) => new Date(value));

const uniqueBranchServiceIdsSchema = z
  .array(z.string().uuid())
  .min(1)
  .max(20)
  .superRefine((ids, context) => {
    const normalized = ids.map((id) => id.toLowerCase());
    if (new Set(normalized).size !== normalized.length) {
      context.addIssue({
        code: "custom",
        message: "Selected services must not contain duplicates.",
      });
    }
  });

const normalizeBranchServiceIdsQuery = (value: unknown): unknown => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    return trimmed.includes(",")
      ? trimmed.split(",").map((part) => part.trim())
      : [trimmed];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) =>
      typeof item === "string" && item.includes(",")
        ? item.split(",").map((part) => part.trim())
        : typeof item === "string"
          ? [item.trim()]
          : [item],
    );
  }
  return value;
};

export const appointmentBranchParamsSchema = z.object({
  branchId: z.string().uuid(),
});

export const appointmentIdParamsSchema = z.object({
  appointmentId: z.string().uuid(),
});

export const availabilitySlotsQuerySchema = z.object({
  date: z
    .string()
    .trim()
    .refine(isValidCalendarDate, "date must be a valid YYYY-MM-DD calendar date."),
  branchServiceIds: z.preprocess(
    normalizeBranchServiceIdsQuery,
    uniqueBranchServiceIdsSchema,
  ),
});

export const bookAppointmentBodySchema = z
  .object({
    branchServiceIds: uniqueBranchServiceIdsSchema,
    scheduledStart: isoDateTimeWithOffsetSchema,
    idempotencyKey: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const cancelAppointmentBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
    notes: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export const rescheduleAppointmentBodySchema = z
  .object({
    scheduledStart: isoDateTimeWithOffsetSchema,
  })
  .strict();

export type AvailabilitySlotsQuery = z.infer<
  typeof availabilitySlotsQuerySchema
>;
export type BookAppointmentBody = z.infer<typeof bookAppointmentBodySchema>;
export type CancelAppointmentBody = z.infer<typeof cancelAppointmentBodySchema>;
export type RescheduleAppointmentBody = z.infer<
  typeof rescheduleAppointmentBodySchema
>;
