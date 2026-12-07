import * as z from "zod";
import { paginationQuerySchema } from "./discovery_validator.js";

export const SUPPORT_CATEGORIES = [
  "QUEUE_ISSUE",
  "APPOINTMENT_ISSUE",
  "REVIEW_DISPUTE",
  "ACCOUNT_ISSUE",
  "PAYMENT_OR_BILLING",
  "GENERAL_INQUIRY",
  "OTHER",
] as const;

export const SUPPORT_TICKET_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_FOR_CUSTOMER",
  "RESOLVED",
  "CLOSED",
] as const;

export const ticketIdParamsSchema = z.object({
  ticketId: z.string().uuid(),
});

export const createSupportTicketBodySchema = z
  .object({
    subject: z.string().trim().min(3).max(160),
    description: z.string().trim().min(10).max(4000),
    category: z.enum(SUPPORT_CATEGORIES),
    queueEntryId: z.string().uuid().optional(),
    appointmentId: z.string().uuid().optional(),
    reviewId: z.string().uuid().optional(),
    idempotencyKey: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .superRefine((body, context) => {
    const relatedCount = [
      body.queueEntryId,
      body.appointmentId,
      body.reviewId,
    ].filter(Boolean).length;
    if (relatedCount > 1) {
      context.addIssue({
        code: "custom",
        message:
          "Provide at most one related entity (queueEntryId, appointmentId, or reviewId).",
      });
    }
  });

export const listMySupportTicketsQuerySchema = z.object({
  page: paginationQuerySchema.shape.page,
  limit: paginationQuerySchema.shape.limit,
  status: z.enum(SUPPORT_TICKET_STATUSES).optional(),
  category: z.enum(SUPPORT_CATEGORIES).optional(),
});

export const addSupportMessageBodySchema = z
  .object({
    message: z.string().trim().min(1).max(4000),
    idempotencyKey: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const ticketTransitionReasonBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export type CreateSupportTicketBody = z.infer<
  typeof createSupportTicketBodySchema
>;
export type ListMySupportTicketsQuery = z.infer<
  typeof listMySupportTicketsQuerySchema
>;
export type AddSupportMessageBody = z.infer<typeof addSupportMessageBodySchema>;
export type TicketTransitionReasonBody = z.infer<
  typeof ticketTransitionReasonBodySchema
>;
