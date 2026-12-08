import * as z from "zod";
import {
  BusinessVerificationStatus,
  PlatformAdminAuditAction,
} from "../../generated/prisma/enums.js";

const pageSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(1_000_000).default(1),
);

const limitSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(50).default(20),
);

const parseSubmittedDateBound = (raw: string, bound: "start" | "end"): Date | null => {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = bound === "start" ? "T00:00:00.000Z" : "T23:59:59.999Z";
    const dt = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      trimmed,
    )
  ) {
    const dt = new Date(trimmed);
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  return null;
};

const dateBoundSchema = (bound: "start" | "end") =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .transform((val, ctx) => {
        const parsed = parseSubmittedDateBound(val, bound);
        if (!parsed) {
          ctx.addIssue({
            code: "custom",
            message: "Invalid date format; expected YYYY-MM-DD or ISO-8601 datetime.",
          });
          return z.NEVER;
        }
        return parsed;
      })
      .optional(),
  );

export const adminBusinessIdParamsSchema = z.object({
  businessId: z.string().uuid(),
});

export const adminVerificationQueueQuerySchema = z
  .object({
    status: z
      .enum([
        BusinessVerificationStatus.DRAFT,
        BusinessVerificationStatus.PENDING_REVIEW,
        BusinessVerificationStatus.APPROVED,
        BusinessVerificationStatus.REJECTED,
        BusinessVerificationStatus.SUSPENDED,
      ])
      .default(BusinessVerificationStatus.PENDING_REVIEW),
    categoryId: z.string().uuid().optional(),
    submittedFrom: dateBoundSchema("start"),
    submittedTo: dateBoundSchema("end"),
    page: pageSchema,
    limit: limitSchema,
  })
  .strict()
  .superRefine((query, ctx) => {
    if (
      query.submittedFrom &&
      query.submittedTo &&
      query.submittedFrom > query.submittedTo
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["submittedFrom"],
        message: "submittedFrom must be on or before submittedTo.",
      });
    }
  });

export const approveVerificationBodySchema = z
  .object({
    note: z.string().trim().min(1).max(500).optional(),
    activateBusiness: z.boolean().default(false),
  })
  .strict()
  .default({ activateBusiness: false });

export const rejectVerificationBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, "A meaningful rejection reason (at least 5 characters) is required.")
      .max(1000),
  })
  .strict();

export const suspendBusinessBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, "An explicit suspension reason (at least 5 characters) is required.")
      .max(1000),
  })
  .strict();

export const reinstateBusinessBodySchema = z
  .object({
    note: z.string().trim().min(1).max(1000).optional(),
  })
  .strict()
  .default({});

export const adminAuditEventsQuerySchema = z
  .object({
    businessId: z.string().uuid().optional(),
    actorAdminId: z.string().uuid().optional(),
    action: z
      .enum([
        PlatformAdminAuditAction.ADMIN_PROVISIONED,
        PlatformAdminAuditAction.ADMIN_REVOKED,
        PlatformAdminAuditAction.VERIFICATION_APPROVED,
        PlatformAdminAuditAction.VERIFICATION_REJECTED,
        PlatformAdminAuditAction.BUSINESS_SUSPENDED,
        PlatformAdminAuditAction.BUSINESS_REINSTATED,
      ])
      .optional(),
    page: pageSchema,
    limit: limitSchema,
  })
  .strict();

export type AdminVerificationQueueQuery = z.infer<
  typeof adminVerificationQueueQuerySchema
>;
export type ApproveVerificationBody = z.infer<
  typeof approveVerificationBodySchema
>;
export type RejectVerificationBody = z.infer<
  typeof rejectVerificationBodySchema
>;
export type SuspendBusinessBody = z.infer<typeof suspendBusinessBodySchema>;
export type ReinstateBusinessBody = z.infer<
  typeof reinstateBusinessBodySchema
>;
export type AdminAuditEventsQuery = z.infer<typeof adminAuditEventsQuerySchema>;
