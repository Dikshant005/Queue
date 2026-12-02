import * as z from "zod";

const optionalCoordinate = (minimum: number, maximum: number) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.coerce.number().finite().min(minimum).max(maximum).optional(),
  );

const requiredCoordinate = (minimum: number, maximum: number) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.coerce.number().finite().min(minimum).max(maximum),
  );

const pageSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(1_000_000).default(1),
);

const limitSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(50).default(20),
);

const radiusSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().finite().positive().max(500).default(10),
);

export const paginationQuerySchema = z.object({
  page: pageSchema,
  limit: limitSchema,
});

export const searchQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(100),
    categoryId: z.string().uuid().optional(),
    latitude: optionalCoordinate(-90, 90),
    longitude: optionalCoordinate(-180, 180),
    radiusKm: radiusSchema,
    page: pageSchema,
    limit: limitSchema,
  })
  .superRefine((query, context) => {
    if ((query.latitude === undefined) !== (query.longitude === undefined)) {
      context.addIssue({
        code: "custom",
        message: "Latitude and longitude must be provided together.",
      });
    }
  });

export const categoryIdParamsSchema = z.object({
  categoryId: z.string().uuid(),
});

export const businessIdParamsSchema = z.object({
  businessId: z.string().uuid(),
});

export const branchIdParamsSchema = z.object({
  branchId: z.string().uuid(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type SearchQuery = z.infer<typeof searchQuerySchema>;
