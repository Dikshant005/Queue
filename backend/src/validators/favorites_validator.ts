import * as z from "zod";

const pageSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(1_000_000).default(1),
);

const limitSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(50).default(20),
);

export const addFavoriteBodySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("business"), targetId: z.string().uuid() }),
  z.object({ type: z.literal("service"), targetId: z.string().uuid() }),
]);

export const listFavoritesQuerySchema = z.object({
  type: z.enum(["business", "service"]).optional(),
  page: pageSchema,
  limit: limitSchema,
});

export const checkFavoriteQuerySchema = z.object({
  type: z.enum(["business", "service"]),
  targetId: z.string().uuid(),
});

export const favoriteIdParamsSchema = z.object({
  favoriteId: z.string().uuid(),
});

export type AddFavoriteBody = z.infer<typeof addFavoriteBodySchema>;
export type ListFavoritesQuery = z.infer<typeof listFavoritesQuerySchema>;
export type CheckFavoriteQuery = z.infer<typeof checkFavoriteQuerySchema>;
