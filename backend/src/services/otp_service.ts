import crypto from "crypto";
import "dotenv/config";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../../generated/prisma/client.js";

export const MAX_OTP_ATTEMPTS = 5;

type OtpRequestClient = Pick<Prisma.TransactionClient, "otpRequest">;

export const generateOtp = (): string => {
  const otp = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
  return otp;
}

export const hashOtp = (otp: string): string => {
    const secret = process.env.OTP_SECRET;
    if (!secret) {
    throw new Error("OTP_SECRET environment variable is missing.");
    }
  const hash = crypto.createHmac("sha256", secret).update(otp).digest('hex');
  return hash;
}

export const verifyOtpHash = (otp: string, storedHash: string): boolean => {
  const expectedHash = hashOtp(otp);
  const expectedBuffer = Buffer.from(expectedHash, "utf8");
  const storedBuffer = Buffer.from(storedHash, "utf8");
  if (expectedBuffer.length !== storedBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuffer, storedBuffer);
};

export const otpExpiry = (): Date => {
  const expiryMinutes = getOtpExpiryMinutes();
  const expiryDate = new Date();
  expiryDate.setTime(expiryDate.getTime() + expiryMinutes * 60 * 1000);
  return expiryDate;
}

export const getOtpExpiryMinutes = (): number => {
  const expiryTime = process.env.OTP_EXPIRY;
  if (!expiryTime) {
    throw new Error("OTP_EXPIRY environment variable is missing.");
  }
  const expiryMinutes = Number(expiryTime);
  if(isNaN(expiryMinutes)) {
    throw new Error("OTP_EXPIRY must be a valid integer.");
  }
  if(!Number.isInteger(expiryMinutes) || expiryMinutes <= 0) {
    throw new Error("OTP_EXPIRY must be a positive integer.");
  }
  return expiryMinutes;
}

export const isOtpExpired = (expiresAt: Date): boolean => {
  return expiresAt.getTime() <= new Date().getTime();
}

export const lockOtpRequestsForPhone = async (
  transaction: Prisma.TransactionClient,
  phone: string,
): Promise<void> => {
  await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${phone}, 0))::text`;
};

export const storeOtpRequest = async (
  phone: string,
  otp: string,
  purpose: "signup" | "login",
  fullName: string | null,
  client: OtpRequestClient = prisma,
) => {
  const latest = await client.otpRequest.findFirst({
    where: { phone },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { createdAt: true },
  });
  const now = new Date();
  const createdAt =
    latest && latest.createdAt >= now
      ? new Date(latest.createdAt.getTime() + 1)
      : now;

  const request = await client.otpRequest.create({
    data: {
      phone,
      purpose,
      fullName,
      otpHash: hashOtp(otp),
      expiresAt: otpExpiry(),
      createdAt,
    },
    select: {
      id: true,
      expiresAt: true,
    },
  });

  return request;
};

export const updateOtpDeliveryStatus = async (
  id: string,
  deliveryStatus: "sent" | "failed",
  client: OtpRequestClient = prisma,
): Promise<void> => {
  const result = await client.otpRequest.updateMany({
    where: { id, deliveryStatus: "pending" },
    data: { deliveryStatus },
  });
  if (result.count !== 1) {
    throw new Error("OTP delivery status could not be updated.");
  }
};

export const getLatestOtpRequest = async (
  phone: string,
  client: OtpRequestClient = prisma,
) => {
  return client.otpRequest.findFirst({
    where: { phone },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
};

export const getLatestSentOtpRequest = async (
  phone: string,
  client: OtpRequestClient = prisma,
) => {
  return client.otpRequest.findFirst({
    where: { phone, deliveryStatus: "sent" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
};

export const getLatestActiveOtpForCooldown = async (
  phone: string,
  client: OtpRequestClient = prisma,
) => {
  return client.otpRequest.findFirst({
    where: { phone, deliveryStatus: { in: ["pending", "sent"] } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
};

export const incrementOtpAttempts = async (
  id: string,
  client: OtpRequestClient = prisma,
) => {
  return client.otpRequest.update({
    where: { id },
    data: {
      attempts: { increment: 1 },
    },
  });
};

export const markOtpAsVerified = async (
  id: string,
  client: OtpRequestClient = prisma,
) => {
  return client.otpRequest.update({
    where: { id },
    data: {
      isVerified: true,
    },
  });
};

export const isOtpAlreadyVerified = async (
  id: string,
  client: OtpRequestClient = prisma,
): Promise<boolean> => {
  const request = await client.otpRequest.findUnique({
    where: { id },
    select: { isVerified: true },
  });

  return request?.isVerified ?? false;
};

export const hasExceededOtpAttempts = (attempts: number): boolean => {
  return attempts >= MAX_OTP_ATTEMPTS;
};