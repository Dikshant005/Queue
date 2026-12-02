import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
} from "../utils/jwt_utils.js";
import {
  generateOtp,
  getLatestOtpRequest,
  hasExceededOtpAttempts,
  isOtpExpired,
  lockOtpRequestsForPhone,
  MAX_OTP_ATTEMPTS,
  storeOtpRequest,
  updateOtpDeliveryStatus,
  verifyOtpHash,
} from "./otp_service.js";
import {
  reserveTextplateTrialSend,
  sendTextplateSms,
} from "./textplate_sms_provider.js";
import { getDevelopmentOtpTestCode } from "../utils/development_otp.js";

type AuthSessionClient = Pick<Prisma.TransactionClient, "authSession">;

const refreshExpiry = (from: Date = new Date()): Date => {
  const configuredLifetime = process.env.REFRESH_TOKEN_EXPIRES_IN;
  if (!configuredLifetime) {
    throw new Error("REFRESH_TOKEN_EXPIRES_IN environment variable is missing.");
  }

  const match = /^([1-9]\d*)d$/.exec(configuredLifetime);
  if (!match) {
    throw new Error("REFRESH_TOKEN_EXPIRES_IN must be a positive number of days.");
  }

  const days = Number(match[1]);
  const expiresAt = new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
  if (!Number.isFinite(expiresAt.getTime())) {
    throw new Error("REFRESH_TOKEN_EXPIRES_IN is outside the supported range.");
  }

  return expiresAt;
};

const createAuthSessionWithClient = async (
  client: AuthSessionClient,
  userId: string,
): Promise<string> => {
  const refreshToken = generateRefreshToken();

  await client.authSession.create({
    data: {
      userId,
      refreshTokenHash: hashRefreshToken(refreshToken),
      expiresAt: refreshExpiry(),
    },
    select: { id: true },
  });

  return refreshToken;
};

export const createAuthSession = async (userId: string): Promise<string> => {
  return createAuthSessionWithClient(prisma, userId);
};

export type RefreshAuthSessionResult =
  | { status: "SESSION_NOT_FOUND" }
  | { status: "SESSION_REVOKED" }
  | { status: "SESSION_EXPIRED" }
  | { status: "SESSION_ROTATION_CONFLICT" }
  | {
      status: "SESSION_REFRESHED";
      refreshToken: string;
      accessToken: string;
      expiresAt: Date;
    };

export const refreshAuthSession = async (
  refreshToken: string,
): Promise<RefreshAuthSessionResult> => {
  const currentTokenHash = hashRefreshToken(refreshToken);

  return prisma.$transaction(async (transaction) => {
    const session = await transaction.authSession.findFirst({
      where: { refreshTokenHash: currentTokenHash },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
      },
    });

    if (!session) {
      return { status: "SESSION_NOT_FOUND" };
    }

    if (session.revokedAt) {
      return { status: "SESSION_REVOKED" };
    }

    const checkedAt = new Date();
    if (session.expiresAt <= checkedAt) {
      return { status: "SESSION_EXPIRED" };
    }

    const nextRefreshToken = generateRefreshToken();
    const nextRefreshTokenHash = hashRefreshToken(nextRefreshToken);
    const accessToken = await generateAccessToken(session.userId);
    const rotatedAt = new Date();
    if (session.expiresAt <= rotatedAt) {
      return { status: "SESSION_EXPIRED" };
    }

    const nextExpiresAt = refreshExpiry(rotatedAt);
    const update = await transaction.authSession.updateMany({
      where: {
        id: session.id,
        refreshTokenHash: currentTokenHash,
        revokedAt: null,
        expiresAt: { gt: rotatedAt },
      },
      data: {
        refreshTokenHash: nextRefreshTokenHash,
        expiresAt: nextExpiresAt,
      },
    });

    if (update.count !== 1) {
      return { status: "SESSION_ROTATION_CONFLICT" };
    }

    return {
      status: "SESSION_REFRESHED",
      refreshToken: nextRefreshToken,
      accessToken,
      expiresAt: nextExpiresAt,
    };
  });
};

export const revokeAuthSession = async (
  refreshToken: string,
): Promise<boolean> => {
  const result = await prisma.authSession.updateMany({
    where: {
      refreshTokenHash: hashRefreshToken(refreshToken),
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });

  return result.count > 0;
};

export const getCustomerById = async (id: string) => {
  return prisma.user.findUnique({
    where: { id },
    select: { id: true, fullName: true, phone: true, createdAt: true },
  });
};

type OtpRequestStoredResult = {
  status: "OTP_SENT";
  requestId: string;
  expiresAt: Date;
};

export type SendSignupOtpResult =
  | OtpRequestStoredResult
  | { status: "PHONE_ALREADY_REGISTERED" }
  | { status: "SMS_QUOTA_EXHAUSTED" }
  | { status: "SMS_DELIVERY_FAILED" };

const deliverOtpRequest = async (
  phone: string,
  otp: string,
  request: OtpRequestStoredResult,
  isTestOtp: boolean,
): Promise<
  | OtpRequestStoredResult
  | { status: "SMS_QUOTA_EXHAUSTED" }
  | { status: "SMS_DELIVERY_FAILED" }
> => {
  if (isTestOtp) {
    await updateOtpDeliveryStatus(request.requestId, "sent");
    return request;
  }

  const reserved = await reserveTextplateTrialSend();
  if (!reserved) {
    await updateOtpDeliveryStatus(request.requestId, "failed");
    return { status: "SMS_QUOTA_EXHAUSTED" };
  }

  try {
    await sendTextplateSms(phone, otp);
  } catch {
    await updateOtpDeliveryStatus(request.requestId, "failed");
    return { status: "SMS_DELIVERY_FAILED" };
  }

  await updateOtpDeliveryStatus(request.requestId, "sent");
  return request;
};

export const sendSignupOtp = async (
  fullName: string,
  phone: string,
): Promise<SendSignupOtpResult> => {
  const request = await prisma.$transaction(async (transaction) => {
    await lockOtpRequestsForPhone(transaction, phone);

    const user = await transaction.user.findUnique({
      where: { phone },
      select: { id: true },
    });
    if (user) {
      return { status: "PHONE_ALREADY_REGISTERED" as const };
    }

    const testOtp = getDevelopmentOtpTestCode(phone);
    const otp = testOtp ?? generateOtp();
    const storedRequest = await storeOtpRequest(
      phone,
      otp,
      "signup",
      fullName,
      transaction,
    );
    return {
      status: "OTP_SENT" as const,
      otp,
      isTestOtp: testOtp !== null,
      requestId: storedRequest.id,
      expiresAt: storedRequest.expiresAt,
    };
  });
  if (request.status === "PHONE_ALREADY_REGISTERED") {
    return request;
  }

  return deliverOtpRequest(
    phone,
    request.otp,
    {
      status: "OTP_SENT",
      requestId: request.requestId,
      expiresAt: request.expiresAt,
    },
    request.isTestOtp,
  );
};

export type SendLoginOtpResult =
  | OtpRequestStoredResult
  | { status: "CUSTOMER_NOT_FOUND" }
  | { status: "SMS_QUOTA_EXHAUSTED" }
  | { status: "SMS_DELIVERY_FAILED" };

export const sendLoginOtp = async (
  phone: string,
): Promise<SendLoginOtpResult> => {
  const request = await prisma.$transaction(async (transaction) => {
    await lockOtpRequestsForPhone(transaction, phone);

    const user = await transaction.user.findUnique({
      where: { phone },
      select: { id: true },
    });
    if (!user) {
      return { status: "CUSTOMER_NOT_FOUND" as const };
    }

    const testOtp = getDevelopmentOtpTestCode(phone);
    const otp = testOtp ?? generateOtp();
    const storedRequest = await storeOtpRequest(
      phone,
      otp,
      "login",
      null,
      transaction,
    );
    return {
      status: "OTP_SENT" as const,
      otp,
      isTestOtp: testOtp !== null,
      requestId: storedRequest.id,
      expiresAt: storedRequest.expiresAt,
    };
  });
  if (request.status === "CUSTOMER_NOT_FOUND") {
    return request;
  }

  return deliverOtpRequest(
    phone,
    request.otp,
    {
      status: "OTP_SENT",
      requestId: request.requestId,
      expiresAt: request.expiresAt,
    },
    request.isTestOtp,
  );
};

export type AuthenticatedCustomer = {
  id: string;
  fullName: string;
  phone: string;
};

export type OtpVerificationResult =
  | { status: "OTP_NOT_FOUND" }
  | { status: "OTP_ALREADY_USED" }
  | { status: "OTP_EXPIRED" }
  | { status: "OTP_ATTEMPTS_EXCEEDED" }
  | { status: "INVALID_OTP" }
  | { status: "PHONE_ALREADY_REGISTERED" }
  | { status: "CUSTOMER_NOT_FOUND" }
  | {
      status: "AUTHENTICATED";
      accessToken: string;
      refreshToken: string;
      user: AuthenticatedCustomer;
    };

export const verifyCustomerOtp = async (
  phone: string,
  otp: string,
): Promise<OtpVerificationResult> => {
  return prisma.$transaction(async (transaction) => {
    await lockOtpRequestsForPhone(transaction, phone);

    const request = await getLatestOtpRequest(phone, transaction);
    if (!request) {
      return { status: "OTP_NOT_FOUND" };
    }

    if (request.deliveryStatus !== "sent") {
      return { status: "OTP_NOT_FOUND" };
    }

    if (request.isVerified) {
      return { status: "OTP_ALREADY_USED" };
    }

    if (isOtpExpired(request.expiresAt)) {
      return { status: "OTP_EXPIRED" };
    }

    if (hasExceededOtpAttempts(request.attempts)) {
      return { status: "OTP_ATTEMPTS_EXCEEDED" };
    }

    if (!verifyOtpHash(otp, request.otpHash)) {
      const attemptedAt = new Date();
      if (request.expiresAt <= attemptedAt) {
        return { status: "OTP_EXPIRED" };
      }

      const attemptUpdate = await transaction.otpRequest.updateMany({
        where: {
          id: request.id,
          phone,
          isVerified: false,
          attempts: { lt: MAX_OTP_ATTEMPTS },
          expiresAt: { gt: attemptedAt },
        },
        data: { attempts: { increment: 1 } },
      });

      if (attemptUpdate.count !== 1) {
        return { status: "OTP_ALREADY_USED" };
      }

      return { status: "INVALID_OTP" };
    }

    let signupFullName: string | null = null;
    let loginUser: AuthenticatedCustomer | null = null;
    if (request.purpose === "signup") {
      signupFullName = request.fullName;
      if (!signupFullName) {
        throw new Error("Signup OTP request is missing its full name.");
      }

      const existingUser = await transaction.user.findUnique({
        where: { phone },
        select: { id: true },
      });
      if (existingUser) {
        return { status: "PHONE_ALREADY_REGISTERED" };
      }
    } else if (request.purpose === "login") {
      loginUser = await transaction.user.findUnique({
        where: { phone },
        select: { id: true, fullName: true, phone: true },
      });
      if (!loginUser) {
        return { status: "CUSTOMER_NOT_FOUND" };
      }
    } else {
      throw new Error(`Unsupported OTP purpose: ${request.purpose}`);
    }

    const verifiedAt = new Date();
    if (request.expiresAt <= verifiedAt) {
      return { status: "OTP_EXPIRED" };
    }

    const consume = await transaction.otpRequest.updateMany({
      where: {
        id: request.id,
        phone,
        isVerified: false,
        attempts: { lt: MAX_OTP_ATTEMPTS },
        expiresAt: { gt: verifiedAt },
      },
      data: { isVerified: true },
    });
    if (consume.count !== 1) {
      return { status: "OTP_ALREADY_USED" };
    }

    let user: AuthenticatedCustomer;
    if (request.purpose === "signup") {
      if (signupFullName === null) {
        throw new Error("Signup OTP request is missing its full name.");
      }

      user = await transaction.user.create({
        data: {
          fullName: signupFullName,
          phone,
        },
        select: { id: true, fullName: true, phone: true },
      });
    } else {
      if (!loginUser) {
        throw new Error("Login OTP customer was not found during verification.");
      }
      user = loginUser;
    }

    const refreshToken = await createAuthSessionWithClient(
      transaction,
      user.id,
    );
    const accessToken = await generateAccessToken(user.id);

    return {
      status: "AUTHENTICATED",
      accessToken,
      refreshToken,
      user,
    };
  });
};