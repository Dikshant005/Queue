import type { Request, Response } from "express";
import {
  getUserAccessContext,
} from "../services/access_context_service.js";
import {
  getCustomerById,
  refreshAuthSession,
  revokeAuthSession,
  sendLoginOtp as createLoginOtp,
  sendSignupOtp as createSignupOtp,
  verifyCustomerOtp,
  type OtpVerificationResult,
  type RefreshAuthSessionResult,
} from "../services/auth_service.js";
import type {
  RefreshSchemaType,
  SendLoginOtpSchemaType,
  SendSignupOtpSchemaType,
  VerifyOtpSchemaType,
} from "../validators/auth_validator.js";

type OtpFailureStatus = Exclude<
  OtpVerificationResult,
  { status: "AUTHENTICATED" }
>["status"];

const verificationStatusCode: Record<OtpFailureStatus, number> = {
  OTP_NOT_FOUND: 404,
  OTP_ALREADY_USED: 409,
  OTP_EXPIRED: 400,
  OTP_ATTEMPTS_EXCEEDED: 429,
  INVALID_OTP: 400,
  PHONE_ALREADY_REGISTERED: 409,
  CUSTOMER_NOT_FOUND: 404,
  ACCOUNT_INACTIVE: 403,
};

type RefreshFailureStatus = Exclude<
  RefreshAuthSessionResult,
  { status: "SESSION_REFRESHED" }
>["status"];

const refreshStatusCode: Record<RefreshFailureStatus, number> = {
  SESSION_NOT_FOUND: 401,
  SESSION_REVOKED: 401,
  REFRESH_TOKEN_REUSED: 401,
  SESSION_EXPIRED: 401,
  SESSION_ROTATION_CONFLICT: 409,
};

export const sendSignupOtp = async (
  req: Request<{}, unknown, SendSignupOtpSchemaType>,
  res: Response,
) => {
  const result = await createSignupOtp(req.body.fullName, req.body.phone);
  if (result.status === "PHONE_ALREADY_REGISTERED") {
    return res.status(409).json({ status: result.status });
  }
  if (result.status === "OTP_RESEND_COOLDOWN") {
    res.setHeader("Retry-After", String(result.retryAfterSeconds));
    return res.status(429).json({
      status: result.status,
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
  if (result.status === "SMS_QUOTA_EXHAUSTED") {
    return res.status(429).json({
      status: result.status,
      message: "Free SMS quota exhausted.",
    });
  }
  if (result.status === "SMS_DELIVERY_FAILED") {
    return res.status(503).json({ status: result.status });
  }

  return res.status(201).json({
    requestId: result.requestId,
    expiresAt: result.expiresAt,
  });
};

export const sendLoginOtp = async (
  req: Request<{}, unknown, SendLoginOtpSchemaType>,
  res: Response,
) => {
  const result = await createLoginOtp(req.body.phone);
  if (result.status === "CUSTOMER_NOT_FOUND") {
    return res.status(404).json({ status: result.status });
  }
  if (result.status === "ACCOUNT_INACTIVE") {
    return res.status(403).json({ status: result.status });
  }
  if (result.status === "OTP_RESEND_COOLDOWN") {
    res.setHeader("Retry-After", String(result.retryAfterSeconds));
    return res.status(429).json({
      status: result.status,
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
  if (result.status === "SMS_QUOTA_EXHAUSTED") {
    return res.status(429).json({
      status: result.status,
      message: "Free SMS quota exhausted.",
    });
  }
  if (result.status === "SMS_DELIVERY_FAILED") {
    return res.status(503).json({ status: result.status });
  }

  return res.status(201).json({
    requestId: result.requestId,
    expiresAt: result.expiresAt,
  });
};

export const verifyOtp = async (
  req: Request<{}, unknown, VerifyOtpSchemaType>,
  res: Response,
) => {
  const result = await verifyCustomerOtp(req.body.phone, req.body.otp);
  if (result.status !== "AUTHENTICATED") {
    return res
      .status(verificationStatusCode[result.status])
      .json({ status: result.status });
  }

  return res.status(200).json({
    status: "authenticated",
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    user: result.user,
  });
};

export const refresh = async (
  req: Request<{}, unknown, RefreshSchemaType>,
  res: Response,
) => {
  const result = await refreshAuthSession(req.body.refreshToken);
  if (result.status !== "SESSION_REFRESHED") {
    return res
      .status(refreshStatusCode[result.status])
      .json({ status: result.status });
  }

  return res.status(200).json({
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
  });
};

export const logout = async (
  req: Request<{}, unknown, RefreshSchemaType>,
  res: Response,
) => {
  const revoked = await revokeAuthSession(req.body.refreshToken);
  return res.status(200).json({
    status: revoked ? "SESSION_REVOKED" : "SESSION_ALREADY_INVALID",
  });
};

export const getMe = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const user = await getCustomerById(req.userId);
  if (!user) {
    return res.status(404).json({ status: "CUSTOMER_NOT_FOUND" });
  }

  return res.status(200).json(user);
};

export const getAccessContext = async (req: Request, res: Response) => {
  if (!req.userId) {
    return res.status(401).json({ status: "UNAUTHORIZED" });
  }

  const result = await getUserAccessContext(req.userId);
  if (result.status === "USER_NOT_FOUND") {
    return res.status(404).json({ status: "USER_NOT_FOUND" });
  }

  return res.status(200).json({ data: result.data });
};
