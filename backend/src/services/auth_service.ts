import { randomUUID, timingSafeEqual } from "crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { getOtpResendCooldownMs } from "../config/env_config.js";
import { prisma } from "../lib/prisma.js";
import {
  generateAccessToken,
  generateSessionRefreshToken,
  hashRefreshToken,
  parseRefreshTokenSessionId,
} from "../utils/jwt_utils.js";
import {
  generateOtp,
  getLatestActiveOtpForCooldown,
  getLatestSentOtpRequest,
  hasExceededOtpAttempts,
  isOtpExpired,
  lockOtpRequestsForPhone,
  MAX_OTP_ATTEMPTS,
  storeOtpRequest,
  updateOtpDeliveryStatus,
  verifyOtpHash,
} from "./otp_service.js";
import {
  getTextplateConfiguration,
  refundTextplateTrialSend,
  reserveTextplateTrialSend,
  sendTextplateSms,
} from "./textplate_sms_provider.js";
import { getDevelopmentOtpTestCode } from "../utils/development_otp.js";

type AuthSessionClient = Pick<Prisma.TransactionClient, "authSession">;

const hashesEqual = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
};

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
  const sessionId = randomUUID();
  const refreshToken = generateSessionRefreshToken(sessionId);

  await client.authSession.create({
    data: {
      id: sessionId,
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
  | { status: "REFRESH_TOKEN_REUSED" }
  | { status: "SESSION_EXPIRED" }
  | { status: "SESSION_ROTATION_CONFLICT" }
  | {
      status: "SESSION_REFRESHED";
      refreshToken: string;
      accessToken: string;
      expiresAt: Date;
    };

export type RefreshSessionRecord = {
  id: string;
  userId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  user?: { status: string } | null;
};

export type RefreshSessionStore = {
  findById: (id: string) => Promise<RefreshSessionRecord | null>;
  findByTokenHash: (hash: string) => Promise<RefreshSessionRecord | null>;
  revokeById: (id: string, revokedAt: Date) => Promise<void>;
  rotate: (params: {
    id: string;
    expectedHash: string;
    nextHash: string;
    rotatedAt: Date;
    nextExpiresAt: Date;
  }) => Promise<number>;
};

export type RefreshAuthSessionDeps = {
  runTransaction: <T>(
    fn: (store: RefreshSessionStore) => Promise<T>,
  ) => Promise<T>;
  generateAccessToken: (userId: string) => Promise<string>;
  generateSessionRefreshToken: (sessionId: string) => string;
  now: () => Date;
};

const defaultRunRefreshTransaction = <T>(
  fn: (store: RefreshSessionStore) => Promise<T>,
): Promise<T> => {
  return prisma.$transaction((transaction) => {
    const store: RefreshSessionStore = {
      findById: (id) =>
        transaction.authSession.findUnique({
          where: { id },
          select: {
            id: true,
            userId: true,
            refreshTokenHash: true,
            expiresAt: true,
            revokedAt: true,
            user: { select: { status: true } },
          },
        }),
      findByTokenHash: (refreshTokenHash) =>
        transaction.authSession.findFirst({
          where: { refreshTokenHash },
          select: {
            id: true,
            userId: true,
            refreshTokenHash: true,
            expiresAt: true,
            revokedAt: true,
            user: { select: { status: true } },
          },
        }),
      revokeById: async (id, revokedAt) => {
        await transaction.authSession.updateMany({
          where: { id, revokedAt: null },
          data: { revokedAt },
        });
      },
      rotate: async ({
        id,
        expectedHash,
        nextHash,
        rotatedAt,
        nextExpiresAt,
      }) => {
        const update = await transaction.authSession.updateMany({
          where: {
            id,
            refreshTokenHash: expectedHash,
            revokedAt: null,
            expiresAt: { gt: rotatedAt },
          },
          data: {
            refreshTokenHash: nextHash,
            expiresAt: nextExpiresAt,
          },
        });
        return update.count;
      },
    };

    return fn(store);
  });
};

export const refreshAuthSession = async (
  refreshToken: string,
  deps: Partial<RefreshAuthSessionDeps> = {},
): Promise<RefreshAuthSessionResult> => {
  const currentTokenHash = hashRefreshToken(refreshToken);
  const parsedSessionId = parseRefreshTokenSessionId(refreshToken);
  const runTransaction = deps.runTransaction ?? defaultRunRefreshTransaction;
  const createAccessToken = deps.generateAccessToken ?? generateAccessToken;
  const createNextRefreshToken =
    deps.generateSessionRefreshToken ?? generateSessionRefreshToken;
  const nowFn = deps.now ?? (() => new Date());

  return runTransaction(async (store) => {
    const session = parsedSessionId
      ? await store.findById(parsedSessionId)
      : await store.findByTokenHash(currentTokenHash);

    if (!session) {
      return { status: "SESSION_NOT_FOUND" };
    }

    if (session.user && session.user.status !== "active") {
      if (!session.revokedAt) {
        await store.revokeById(session.id, nowFn());
      }
      return { status: "SESSION_REVOKED" };
    }

    if (session.revokedAt) {
      return { status: "SESSION_REVOKED" };
    }

    if (!hashesEqual(session.refreshTokenHash, currentTokenHash)) {
      // Previously rotated or tampered refresh token presented for an active session: revoke only this compromised session.
      await store.revokeById(session.id, nowFn());
      return { status: "REFRESH_TOKEN_REUSED" };
    }

    const checkedAt = nowFn();
    if (session.expiresAt <= checkedAt) {
      return { status: "SESSION_EXPIRED" };
    }

    const nextRefreshToken = createNextRefreshToken(session.id);
    const nextRefreshTokenHash = hashRefreshToken(nextRefreshToken);
    const accessToken = await createAccessToken(session.userId);
    const rotatedAt = nowFn();
    if (session.expiresAt <= rotatedAt) {
      return { status: "SESSION_EXPIRED" };
    }

    const nextExpiresAt = refreshExpiry(rotatedAt);
    const updatedCount = await store.rotate({
      id: session.id,
      expectedHash: currentTokenHash,
      nextHash: nextRefreshTokenHash,
      rotatedAt,
      nextExpiresAt,
    });

    if (updatedCount !== 1) {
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
  client: AuthSessionClient = prisma,
): Promise<boolean> => {
  const result = await client.authSession.updateMany({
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
  | { status: "OTP_RESEND_COOLDOWN"; retryAfterSeconds: number }
  | { status: "SMS_QUOTA_EXHAUSTED" }
  | { status: "SMS_DELIVERY_FAILED" };

export type DeliverOtpDeps = {
  getTextplateConfiguration: typeof getTextplateConfiguration;
  reserveTextplateTrialSend: typeof reserveTextplateTrialSend;
  refundTextplateTrialSend: typeof refundTextplateTrialSend;
  sendTextplateSms: (phone: string, otp: string) => Promise<void>;
  updateOtpDeliveryStatus: (
    id: string,
    deliveryStatus: "sent" | "failed",
  ) => Promise<void>;
};

const markOtpDeliveryFailedSafely = async (
  updateStatus: DeliverOtpDeps["updateOtpDeliveryStatus"],
  requestId: string,
): Promise<void> => {
  try {
    await updateStatus(requestId, "failed");
  } catch {
    // Do not mask upstream delivery or configuration failure.
  }
};

export const deliverOtpRequest = async (
  phone: string,
  otp: string,
  request: OtpRequestStoredResult,
  isTestOtp: boolean,
  deps: Partial<DeliverOtpDeps> = {},
): Promise<
  | OtpRequestStoredResult
  | { status: "SMS_QUOTA_EXHAUSTED" }
  | { status: "SMS_DELIVERY_FAILED" }
> => {
  const getConfig =
    deps.getTextplateConfiguration ?? getTextplateConfiguration;
  const reserveQuota =
    deps.reserveTextplateTrialSend ?? reserveTextplateTrialSend;
  const refundQuota = deps.refundTextplateTrialSend ?? refundTextplateTrialSend;
  const sendSms = deps.sendTextplateSms ?? sendTextplateSms;
  const updateStatus = deps.updateOtpDeliveryStatus ?? updateOtpDeliveryStatus;

  if (isTestOtp) {
    await updateStatus(request.requestId, "sent");
    return request;
  }

  try {
    getConfig();
  } catch {
    await markOtpDeliveryFailedSafely(updateStatus, request.requestId);
    return { status: "SMS_DELIVERY_FAILED" };
  }

  let reserved = false;
  try {
    reserved = await reserveQuota();
  } catch {
    await markOtpDeliveryFailedSafely(updateStatus, request.requestId);
    return { status: "SMS_DELIVERY_FAILED" };
  }

  if (!reserved) {
    await markOtpDeliveryFailedSafely(updateStatus, request.requestId);
    return { status: "SMS_QUOTA_EXHAUSTED" };
  }

  try {
    await sendSms(phone, otp);
  } catch {
    try {
      await refundQuota();
    } catch {
      // Preserve delivery failure handling even if refund update fails.
    }
    await markOtpDeliveryFailedSafely(updateStatus, request.requestId);
    return { status: "SMS_DELIVERY_FAILED" };
  }

  await updateStatus(request.requestId, "sent");
  return request;
};

export type OtpServiceTx = {
  lockOtpRequestsForPhone: (phone: string) => Promise<void>;
  getLatestSentOtpRequest: (
    phone: string,
  ) => ReturnType<typeof getLatestSentOtpRequest>;
  getLatestActiveOtpForCooldown?: (
    phone: string,
  ) => ReturnType<typeof getLatestActiveOtpForCooldown>;
  storeOtpRequest: (
    phone: string,
    otp: string,
    purpose: "signup" | "login",
    fullName: string | null,
  ) => ReturnType<typeof storeOtpRequest>;
  findUserByPhone: (
    phone: string,
  ) => Promise<{ id: string; fullName: string; phone: string; status: string } | null>;
  createUser: (data: {
    fullName: string;
    phone: string;
  }) => Promise<AuthenticatedCustomer>;
  incrementOtpAttempts: (params: {
    id: string;
    phone: string;
    attemptedAt: Date;
  }) => Promise<number>;
  consumeOtpRequest: (params: {
    id: string;
    phone: string;
    verifiedAt: Date;
  }) => Promise<number>;
  createAuthSession: (userId: string) => Promise<string>;
};

export type OtpAuthDeps = {
  runTransaction: <T>(fn: (tx: OtpServiceTx) => Promise<T>) => Promise<T>;
  deliverOtpRequest: typeof deliverOtpRequest;
  generateAccessToken: typeof generateAccessToken;
  getOtpResendCooldownMs: () => number;
  now: () => Date;
};

const defaultRunOtpTransaction = <T>(
  fn: (tx: OtpServiceTx) => Promise<T>,
): Promise<T> => {
  return prisma.$transaction((transaction) => {
    const tx: OtpServiceTx = {
      lockOtpRequestsForPhone: (phone) =>
        lockOtpRequestsForPhone(transaction, phone),
      getLatestSentOtpRequest: (phone) =>
        getLatestSentOtpRequest(phone, transaction),
      getLatestActiveOtpForCooldown: (phone) =>
        getLatestActiveOtpForCooldown(phone, transaction),
      storeOtpRequest: (phone, otp, purpose, fullName) =>
        storeOtpRequest(phone, otp, purpose, fullName, transaction),
      findUserByPhone: (phone) =>
        transaction.user.findUnique({
          where: { phone },
          select: { id: true, fullName: true, phone: true, status: true },
        }),
      createUser: (data) =>
        transaction.user.create({
          data,
          select: { id: true, fullName: true, phone: true },
        }),
      incrementOtpAttempts: async ({ id, phone, attemptedAt }) => {
        const result = await transaction.otpRequest.updateMany({
          where: {
            id,
            phone,
            isVerified: false,
            attempts: { lt: MAX_OTP_ATTEMPTS },
            expiresAt: { gt: attemptedAt },
          },
          data: { attempts: { increment: 1 } },
        });
        return result.count;
      },
      consumeOtpRequest: async ({ id, phone, verifiedAt }) => {
        const result = await transaction.otpRequest.updateMany({
          where: {
            id,
            phone,
            isVerified: false,
            attempts: { lt: MAX_OTP_ATTEMPTS },
            expiresAt: { gt: verifiedAt },
          },
          data: { isVerified: true },
        });
        return result.count;
      },
      createAuthSession: (userId) =>
        createAuthSessionWithClient(transaction, userId),
    };

    return fn(tx);
  });
};

const checkOtpResendCooldown = async (
  latestSent: Awaited<ReturnType<typeof getLatestSentOtpRequest>>,
  cooldownMs: number,
  now: Date,
): Promise<{ status: "OTP_RESEND_COOLDOWN"; retryAfterSeconds: number } | null> => {
  if (cooldownMs <= 0) {
    return null;
  }

  if (!latestSent || latestSent.isVerified || latestSent.expiresAt <= now) {
    return null;
  }

  const elapsedMs = now.getTime() - latestSent.createdAt.getTime();
  if (elapsedMs < cooldownMs) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((cooldownMs - elapsedMs) / 1000),
    );
    return {
      status: "OTP_RESEND_COOLDOWN",
      retryAfterSeconds,
    };
  }

  return null;
};

export const sendSignupOtp = async (
  fullName: string,
  phone: string,
  deps: Partial<OtpAuthDeps> = {},
): Promise<SendSignupOtpResult> => {
  const runTransaction = deps.runTransaction ?? defaultRunOtpTransaction;
  const deliverOtp = deps.deliverOtpRequest ?? deliverOtpRequest;
  const resolveCooldownMs = deps.getOtpResendCooldownMs ?? getOtpResendCooldownMs;
  const nowFn = deps.now ?? (() => new Date());

  const request = await runTransaction(async (tx) => {
    await tx.lockOtpRequestsForPhone(phone);

    const user = await tx.findUserByPhone(phone);
    if (user) {
      return { status: "PHONE_ALREADY_REGISTERED" as const };
    }

    const latestForCooldown = await (
      tx.getLatestActiveOtpForCooldown ?? tx.getLatestSentOtpRequest
    )(phone);
    const cooldown = await checkOtpResendCooldown(
      latestForCooldown,
      resolveCooldownMs(),
      nowFn(),
    );
    if (cooldown) {
      return cooldown;
    }

    const testOtp = getDevelopmentOtpTestCode(phone);
    const otp = testOtp ?? generateOtp();
    const storedRequest = await tx.storeOtpRequest(
      phone,
      otp,
      "signup",
      fullName,
    );
    return {
      status: "OTP_SENT" as const,
      otp,
      isTestOtp: testOtp !== null,
      requestId: storedRequest.id,
      expiresAt: storedRequest.expiresAt,
    };
  });
  if (request.status !== "OTP_SENT") {
    return request;
  }

  return deliverOtp(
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
  | { status: "ACCOUNT_INACTIVE" }
  | { status: "OTP_RESEND_COOLDOWN"; retryAfterSeconds: number }
  | { status: "SMS_QUOTA_EXHAUSTED" }
  | { status: "SMS_DELIVERY_FAILED" };

export const sendLoginOtp = async (
  phone: string,
  deps: Partial<OtpAuthDeps> = {},
): Promise<SendLoginOtpResult> => {
  const runTransaction = deps.runTransaction ?? defaultRunOtpTransaction;
  const deliverOtp = deps.deliverOtpRequest ?? deliverOtpRequest;
  const resolveCooldownMs = deps.getOtpResendCooldownMs ?? getOtpResendCooldownMs;
  const nowFn = deps.now ?? (() => new Date());

  const request = await runTransaction(async (tx) => {
    await tx.lockOtpRequestsForPhone(phone);

    const user = await tx.findUserByPhone(phone);
    if (!user) {
      return { status: "CUSTOMER_NOT_FOUND" as const };
    }
    if (user.status !== "active") {
      return { status: "ACCOUNT_INACTIVE" as const };
    }

    const latestForCooldown = await (
      tx.getLatestActiveOtpForCooldown ?? tx.getLatestSentOtpRequest
    )(phone);
    const cooldown = await checkOtpResendCooldown(
      latestForCooldown,
      resolveCooldownMs(),
      nowFn(),
    );
    if (cooldown) {
      return cooldown;
    }

    const testOtp = getDevelopmentOtpTestCode(phone);
    const otp = testOtp ?? generateOtp();
    const storedRequest = await tx.storeOtpRequest(
      phone,
      otp,
      "login",
      null,
    );
    return {
      status: "OTP_SENT" as const,
      otp,
      isTestOtp: testOtp !== null,
      requestId: storedRequest.id,
      expiresAt: storedRequest.expiresAt,
    };
  });
  if (request.status !== "OTP_SENT") {
    return request;
  }

  return deliverOtp(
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
  | { status: "ACCOUNT_INACTIVE" }
  | {
      status: "AUTHENTICATED";
      accessToken: string;
      refreshToken: string;
      user: AuthenticatedCustomer;
    };

export const verifyCustomerOtp = async (
  phone: string,
  otp: string,
  deps: Partial<OtpAuthDeps> = {},
): Promise<OtpVerificationResult> => {
  const runTransaction = deps.runTransaction ?? defaultRunOtpTransaction;
  const createAccessToken = deps.generateAccessToken ?? generateAccessToken;
  const nowFn = deps.now ?? (() => new Date());

  return runTransaction(async (tx) => {
    await tx.lockOtpRequestsForPhone(phone);

    const request = await tx.getLatestSentOtpRequest(phone);
    if (!request) {
      return { status: "OTP_NOT_FOUND" };
    }

    if (request.isVerified) {
      return { status: "OTP_ALREADY_USED" };
    }

    if (request.expiresAt <= nowFn()) {
      return { status: "OTP_EXPIRED" };
    }

    if (hasExceededOtpAttempts(request.attempts)) {
      return { status: "OTP_ATTEMPTS_EXCEEDED" };
    }

    if (!verifyOtpHash(otp, request.otpHash)) {
      const attemptedAt = nowFn();
      if (request.expiresAt <= attemptedAt) {
        return { status: "OTP_EXPIRED" };
      }

      const attemptUpdateCount = await tx.incrementOtpAttempts({
        id: request.id,
        phone,
        attemptedAt,
      });

      if (attemptUpdateCount !== 1) {
        return { status: "OTP_ALREADY_USED" };
      }

      return { status: "INVALID_OTP" };
    }

    let signupFullName: string | null = null;
    let loginUser: (AuthenticatedCustomer & { status: string }) | null = null;
    if (request.purpose === "signup") {
      signupFullName = request.fullName;
      if (!signupFullName) {
        throw new Error("Signup OTP request is missing its full name.");
      }

      const existingUser = await tx.findUserByPhone(phone);
      if (existingUser) {
        return { status: "PHONE_ALREADY_REGISTERED" };
      }
    } else if (request.purpose === "login") {
      loginUser = await tx.findUserByPhone(phone);
      if (!loginUser) {
        return { status: "CUSTOMER_NOT_FOUND" };
      }
      if (loginUser.status !== "active") {
        return { status: "ACCOUNT_INACTIVE" };
      }
    } else {
      throw new Error(`Unsupported OTP purpose: ${request.purpose}`);
    }

    const verifiedAt = nowFn();
    if (request.expiresAt <= verifiedAt) {
      return { status: "OTP_EXPIRED" };
    }

    const consumeCount = await tx.consumeOtpRequest({
      id: request.id,
      phone,
      verifiedAt,
    });
    if (consumeCount !== 1) {
      return { status: "OTP_ALREADY_USED" };
    }

    let user: AuthenticatedCustomer;
    if (request.purpose === "signup") {
      if (signupFullName === null) {
        throw new Error("Signup OTP request is missing its full name.");
      }

      user = await tx.createUser({
        fullName: signupFullName,
        phone,
      });
    } else {
      if (!loginUser) {
        throw new Error("Login OTP customer was not found during verification.");
      }
      user = {
        id: loginUser.id,
        fullName: loginUser.fullName,
        phone: loginUser.phone,
      };
    }

    const refreshToken = await tx.createAuthSession(user.id);
    const accessToken = await createAccessToken(user.id);

    return {
      status: "AUTHENTICATED",
      accessToken,
      refreshToken,
      user,
    };
  });
};