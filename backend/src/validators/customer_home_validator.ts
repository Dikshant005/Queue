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

const optionalRadius = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().finite().positive().max(500).default(10),
);

const optionalPage = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(1_000_000).default(1),
);

const optionalLimit = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.coerce.number().int().min(1).max(50).default(20),
);

const paginationFields = {
  radiusKm: optionalRadius,
  page: optionalPage,
  limit: optionalLimit,
};

export const homeQuerySchema = z
  .object({
    latitude: optionalCoordinate(-90, 90),
    longitude: optionalCoordinate(-180, 180),
    ...paginationFields,
  })
  .superRefine((query, context) => {
    if ((query.latitude === undefined) !== (query.longitude === undefined)) {
      context.addIssue({
        code: "custom",
        message: "Latitude and longitude must be provided together.",
      });
    }
  });

export const nearbyBusinessesQuerySchema = z.object({
  latitude: requiredCoordinate(-90, 90),
  longitude: requiredCoordinate(-180, 180),
  ...paginationFields,
});

export type HomeQuery = z.infer<typeof homeQuerySchema>;
export type NearbyBusinessesQuery = z.infer<
  typeof nearbyBusinessesQuerySchema
>;
