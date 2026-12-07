import * as z from "zod";

const pageSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(1_000_000).default(1),
);

const limitSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(50).default(20),
);

const optionalRatingFilterSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(5).optional(),
);

const optionalBooleanQuerySchema = z.preprocess((value) => {
  if (value === "" || value === undefined) return undefined;
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
  return value;
}, z.boolean().optional());

const tagsSchema = z
  .array(z.string().trim().min(1).max(50))
  .max(10)
  .superRefine((tags, context) => {
    const normalized = tags.map((tag) => tag.toLowerCase());
    if (new Set(normalized).size !== normalized.length) {
      context.addIssue({
        code: "custom",
        message: "Review tags must not contain duplicates.",
      });
    }
  });

export const reviewIdParamsSchema = z.object({
  reviewId: z.string().uuid(),
});

export const staffBranchReviewParamsSchema = z.object({
  branchId: z.string().uuid(),
  reviewId: z.string().uuid(),
});

export const staffBusinessReviewParamsSchema = z.object({
  businessId: z.string().uuid(),
  reviewId: z.string().uuid(),
});

export const createReviewBodySchema = z
  .object({
    queueEntryId: z.string().uuid().optional(),
    appointmentId: z.string().uuid().optional(),
    serviceId: z.string().uuid().optional(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(1).max(2000).optional(),
    tags: tagsSchema.optional(),
  })
  .strict()
  .superRefine((body, context) => {
    const hasQueueEntry = Boolean(body.queueEntryId);
    const hasAppointment = Boolean(body.appointmentId);
    if (hasQueueEntry === hasAppointment) {
      context.addIssue({
        code: "custom",
        message: "Exactly one of queueEntryId or appointmentId must be provided.",
      });
    }
  });

export const updateReviewBodySchema = z
  .object({
    rating: z.number().int().min(1).max(5).optional(),
    comment: z.string().trim().min(1).max(2000).nullable().optional(),
    tags: tagsSchema.optional(),
  })
  .strict()
  .superRefine((body, context) => {
    if (
      body.rating === undefined &&
      body.comment === undefined &&
      body.tags === undefined
    ) {
      context.addIssue({
        code: "custom",
        message: "At least one field (rating, comment, tags) must be provided.",
      });
    }
  });

export const listMyReviewsQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  rating: optionalRatingFilterSchema,
  businessId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
});

export const reportReviewBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(120),
    details: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export const listStaffReviewsQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
  rating: optionalRatingFilterSchema,
  hasResponse: optionalBooleanQuerySchema,
  moderationStatus: z.enum(["PUBLISHED", "FLAGGED"]).optional(),
  branchId: z.string().uuid().optional(),
});

export const upsertBusinessResponseBodySchema = z
  .object({
    text: z.string().trim().min(1).max(1500),
  })
  .strict();

export type CreateReviewBody = z.infer<typeof createReviewBodySchema>;
export type UpdateReviewBody = z.infer<typeof updateReviewBodySchema>;
export type ListMyReviewsQuery = z.infer<typeof listMyReviewsQuerySchema>;
export type ReportReviewBody = z.infer<typeof reportReviewBodySchema>;
export type ListStaffReviewsQuery = z.infer<typeof listStaffReviewsQuerySchema>;
export type UpsertBusinessResponseBody = z.infer<
  typeof upsertBusinessResponseBodySchema
>;
