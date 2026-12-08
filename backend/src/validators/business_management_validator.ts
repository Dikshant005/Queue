import * as z from "zod";
import {
  QueuePermission,
  QueueStaffRole,
} from "../../generated/prisma/enums.js";
import { isDevelopmentOtpTestPhone } from "../utils/development_otp.js";

const trimmedOptionalNullableText = (maxLength: number) =>
  z.preprocess(
    (value) => (value === "" ? null : value),
    z.string().trim().max(maxLength).nullable().optional(),
  );

const branchPhoneSchema = z.preprocess(
  (value) => (value === "" ? null : value),
  z
    .string()
    .trim()
    .min(6, "Phone must be at least 6 characters.")
    .max(25, "Phone must be at most 25 characters.")
    .regex(/^[+0-9()\s-]+$/, "Invalid phone format.")
    .nullable()
    .optional(),
);

const invitationPhoneSchema = z
  .string()
  .trim()
  .refine(
    (phone) =>
      /^[6-9]\d{9}$/.test(phone) ||
      /^\+[1-9]\d{6,14}$/.test(phone) ||
      isDevelopmentOtpTestPhone(phone),
    { message: "Invalid phone number format." },
  );

const lookupUserPhoneSchema = z.string().trim().min(6).max(120);

const latitudeSchema = z.number().finite().min(-90).max(90);
const longitudeSchema = z.number().finite().min(-180).max(180);

const twoDecimalPriceSchema = z
  .number()
  .finite()
  .min(0, "Price cannot be negative.")
  .max(10_000_000, "Price exceeds supported maximum.")
  .refine(
    (val) => Math.abs(val * 100 - Math.round(val * 100)) < 1e-6,
    "Price must have at most 2 decimal places.",
  );

const durationMinutesSchema = z.number().int().min(1).max(1440);

const uniqueUuidArray = (maxItems: number) =>
  z
    .array(z.string().uuid())
    .max(maxItems)
    .superRefine((ids, context) => {
      const seen = new Set<string>();
      for (const id of ids) {
        const key = id.toLowerCase();
        if (seen.has(key)) {
          context.addIssue({
            code: "custom",
            message: "Duplicate identifiers are not allowed.",
          });
          return;
        }
        seen.add(key);
      }
    });

const staffRoleEnum = z.enum([
  QueueStaffRole.BRANCH_MANAGER,
  QueueStaffRole.QUEUE_OPERATOR,
  QueueStaffRole.SERVICE_STAFF,
]);

const uniqueStaffRolesSchema = z
  .array(staffRoleEnum)
  .max(3)
  .superRefine((roles, context) => {
    if (new Set(roles).size !== roles.length) {
      context.addIssue({
        code: "custom",
        message: "Duplicate roles are not allowed.",
      });
    }
  });

const allPermissionsList = Object.values(QueuePermission) as [
  QueuePermission,
  ...QueuePermission[],
];

export const staffPermissionOverrideItemSchema = z
  .object({
    permission: z.enum(allPermissionsList),
    granted: z.boolean(),
  })
  .strict()
  .superRefine((item, context) => {
    if (item.permission === QueuePermission.MANAGE_CAPACITY) {
      context.addIssue({
        code: "custom",
        path: ["permission"],
        message:
          "MANAGE_CAPACITY cannot be overridden via staff permissions; it is derived from ownership or BRANCH_MANAGER.",
      });
    }
  });

const uniquePermissionOverridesSchema = z
  .array(staffPermissionOverrideItemSchema)
  .max(20)
  .superRefine((items, context) => {
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.permission)) {
        context.addIssue({
          code: "custom",
          message: `Duplicate override for permission ${item.permission}.`,
        });
        return;
      }
      seen.add(item.permission);
    }
  });

const businessRoleSchema = z
  .enum(["owner", "manager", "operator", "staff"])
  .default("staff");

export const businessParamsSchema = z.object({
  businessId: z.string().uuid(),
});

export const businessBranchParamsSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
});

export const businessServiceParamsSchema = z.object({
  businessId: z.string().uuid(),
  serviceId: z.string().uuid(),
});

export const businessBranchServiceParamsSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  branchServiceId: z.string().uuid(),
});

export const businessBranchStaffParamsSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  staffId: z.string().uuid(),
});

export const businessBranchInvitationParamsSchema = z.object({
  businessId: z.string().uuid(),
  branchId: z.string().uuid(),
  invitationId: z.string().uuid(),
});

export const registerBusinessBodySchema = z
  .object({
    name: z.string().trim().min(2, "Business name is required.").max(120),
    description: trimmedOptionalNullableText(1000),
    logo: trimmedOptionalNullableText(500),
    categoryIds: uniqueUuidArray(10).optional(),
    idempotencyKey: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const updateBusinessProfileBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: trimmedOptionalNullableText(1000),
    logo: trimmedOptionalNullableText(500),
  })
  .strict()
  .refine(
    (data) =>
      data.name !== undefined ||
      data.description !== undefined ||
      data.logo !== undefined,
    { message: "At least one business field must be provided." },
  );

export const updateBusinessCategoriesBodySchema = z
  .object({
    categoryIds: uniqueUuidArray(10),
  })
  .strict();

export const updateBusinessStatusBodySchema = z
  .object({
    status: z.enum(["active", "inactive"]),
    reason: trimmedOptionalNullableText(300),
  })
  .strict();

export const createBranchBodySchema = z
  .object({
    name: z.string().trim().min(2, "Branch name is required.").max(120),
    address: z.string().trim().min(3, "Branch address is required.").max(300),
    city: trimmedOptionalNullableText(120),
    latitude: latitudeSchema,
    longitude: longitudeSchema,
    phone: branchPhoneSchema,
  })
  .strict();

export const updateBranchBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    address: z.string().trim().min(3).max(300).optional(),
    city: trimmedOptionalNullableText(120),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    phone: branchPhoneSchema,
  })
  .strict()
  .refine(
    (data) =>
      data.name !== undefined ||
      data.address !== undefined ||
      data.city !== undefined ||
      data.latitude !== undefined ||
      data.longitude !== undefined ||
      data.phone !== undefined,
    { message: "At least one branch field must be provided." },
  );

export const updateBranchStatusBodySchema = z
  .object({
    isActive: z.boolean(),
    reason: trimmedOptionalNullableText(300),
  })
  .strict();

export const createServiceBodySchema = z
  .object({
    name: z.string().trim().min(2, "Service name is required.").max(120),
    description: trimmedOptionalNullableText(1000),
  })
  .strict();

export const updateServiceBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: trimmedOptionalNullableText(1000),
  })
  .strict()
  .refine(
    (data) => data.name !== undefined || data.description !== undefined,
    { message: "At least one service field must be provided." },
  );

export const assignBranchServiceBodySchema = z
  .object({
    serviceId: z.string().uuid(),
    price: twoDecimalPriceSchema,
    durationMinutes: durationMinutesSchema,
    queueEnabled: z.boolean().default(true),
    appointmentEnabled: z.boolean().default(true),
    isActive: z.boolean().default(true),
  })
  .strict();

export const updateBranchServiceBodySchema = z
  .object({
    price: twoDecimalPriceSchema.optional(),
    durationMinutes: durationMinutesSchema.optional(),
    queueEnabled: z.boolean().optional(),
    appointmentEnabled: z.boolean().optional(),
    isActive: z.boolean().optional(),
    reason: trimmedOptionalNullableText(300),
  })
  .strict()
  .refine(
    (data) =>
      data.price !== undefined ||
      data.durationMinutes !== undefined ||
      data.queueEnabled !== undefined ||
      data.appointmentEnabled !== undefined ||
      data.isActive !== undefined,
    { message: "At least one branch service field must be provided." },
  );

export const addBranchStaffBodySchema = z
  .object({
    userId: z.string().uuid().optional(),
    phone: lookupUserPhoneSchema.optional(),
    businessRole: businessRoleSchema.optional(),
    roles: uniqueStaffRolesSchema.default([]),
    permissionOverrides: uniquePermissionOverridesSchema.default([]),
    reason: trimmedOptionalNullableText(300),
  })
  .strict()
  .superRefine((data, context) => {
    if ((data.userId === undefined) === (data.phone === undefined)) {
      context.addIssue({
        code: "custom",
        message: "Provide exactly one of userId or phone.",
      });
    }
    if (data.businessRole === "owner") {
      context.addIssue({
        code: "custom",
        path: ["businessRole"],
        message: "Owner role cannot be granted via branch staff membership.",
      });
    }
  });

export const updateBranchStaffBodySchema = z
  .object({
    businessRole: z.enum(["manager", "operator", "staff"]).optional(),
    roles: uniqueStaffRolesSchema.optional(),
    permissionOverrides: uniquePermissionOverridesSchema.optional(),
    status: z.enum(["active", "inactive"]).optional(),
    reason: trimmedOptionalNullableText(300),
  })
  .strict()
  .refine(
    (data) =>
      data.businessRole !== undefined ||
      data.roles !== undefined ||
      data.permissionOverrides !== undefined ||
      data.status !== undefined,
    { message: "At least one staff membership field must be provided." },
  );

export const removeBranchStaffBodySchema = z
  .object({
    reason: trimmedOptionalNullableText(300),
  })
  .strict()
  .optional();

export const createStaffInvitationBodySchema = z
  .object({
    invitedPhone: invitationPhoneSchema,
    businessRole: z.enum(["manager", "operator", "staff"]).default("staff"),
    roles: uniqueStaffRolesSchema.default([]),
    permissionOverrides: uniquePermissionOverridesSchema.default([]),
    expiresInHours: z.number().int().min(1).max(168).default(72),
    reason: trimmedOptionalNullableText(300),
  })
  .strict();

export const acceptStaffInvitationBodySchema = z
  .object({
    token: z.string().trim().min(16).max(512),
  })
  .strict();

export type RegisterBusinessBody = z.infer<typeof registerBusinessBodySchema>;
export type UpdateBusinessProfileBody = z.infer<
  typeof updateBusinessProfileBodySchema
>;
export type UpdateBusinessCategoriesBody = z.infer<
  typeof updateBusinessCategoriesBodySchema
>;
export type CreateBranchBody = z.infer<typeof createBranchBodySchema>;
export type UpdateBranchBody = z.infer<typeof updateBranchBodySchema>;
export type UpdateBranchStatusBody = z.infer<
  typeof updateBranchStatusBodySchema
>;
export type CreateServiceBody = z.infer<typeof createServiceBodySchema>;
export type UpdateServiceBody = z.infer<typeof updateServiceBodySchema>;
export type AssignBranchServiceBody = z.infer<
  typeof assignBranchServiceBodySchema
>;
export type UpdateBranchServiceBody = z.infer<
  typeof updateBranchServiceBodySchema
>;
export type AddBranchStaffBody = z.infer<typeof addBranchStaffBodySchema>;
export type UpdateBranchStaffBody = z.infer<typeof updateBranchStaffBodySchema>;
export type CreateStaffInvitationBody = z.infer<
  typeof createStaffInvitationBodySchema
>;
export type AcceptStaffInvitationBody = z.infer<
  typeof acceptStaffInvitationBodySchema
>;
