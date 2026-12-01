import * as z from "zod";

const phoneSchema = z.string().regex(/^[6-9]\d{9}$/, {
  message: "Invalid phone number format",
});

export const sendSignupOtpSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required").max(100),
  phone: phoneSchema,
});

export const sendLoginOtpSchema = z.object({
  phone: phoneSchema,
});

export const verifyOtpSchema = z.object({
  phone: phoneSchema,
  otp: z.string().regex(/^\d{6}$/, {
    message: "OTP must be 6 digits",
  }),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(1).max(512),
});

export type SendSignupOtpSchemaType = z.infer<typeof sendSignupOtpSchema>;
export type SendLoginOtpSchemaType = z.infer<typeof sendLoginOtpSchema>;
export type VerifyOtpSchemaType = z.infer<typeof verifyOtpSchema>;
export type RefreshSchemaType = z.infer<typeof refreshSchema>;
