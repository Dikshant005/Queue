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

export const staffAppointmentParamsSchema = z.object({
  branchId: z.string().uuid(),
  appointmentId: z.string().uuid(),
});

export const listBranchAppointmentsQuerySchema = z
  .object({
    page: paginationQuerySchema.shape.page,
    limit: paginationQuerySchema.shape.limit,
    date: calendarDateSchema.optional(),
    fromDate: calendarDateSchema.optional(),
    toDate: calendarDateSchema.optional(),
    status: z.enum(["confirmed", "completed", "cancelled", "no_show"]).optional(),
    staffId: z.string().uuid().optional(),
    branchServiceId: z.string().uuid().optional(),
    serviceId: z.string().uuid().optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (query.date && (query.fromDate || query.toDate)) {
      context.addIssue({
        code: "custom",
        message: "date cannot be combined with fromDate or toDate.",
        path: ["date"],
      });
    }
    if (query.fromDate && query.toDate && query.fromDate > query.toDate) {
      context.addIssue({
        code: "custom",
        message: "fromDate must be on or before toDate.",
        path: ["toDate"],
      });
    }
  });

export const staffCancelAppointmentBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500),
    notes: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export const staffAppointmentTransitionBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
    notes: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export type ListBranchAppointmentsQuery = z.infer<
  typeof listBranchAppointmentsQuerySchema
>;
export type StaffCancelAppointmentBody = z.infer<
  typeof staffCancelAppointmentBodySchema
>;
export type StaffAppointmentTransitionBody = z.infer<
  typeof staffAppointmentTransitionBodySchema
>;
