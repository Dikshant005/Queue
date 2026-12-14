import { createHash, randomBytes } from "node:crypto";
import "dotenv/config";
import { jwtVerify, SignJWT, type JWTPayload } from "jose";

export const generateAccessToken = async (userId: string): Promise<string> => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET environment variable is missing.");
  }

  const expiresIn = process.env.JWT_EXPIRES_IN;
  if (!expiresIn) {
    throw new Error("JWT_EXPIRES_IN environment variable is missing.");
  }

  const secret = new TextEncoder().encode(jwtSecret);
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secret);
};

export const verifyAccessToken = async (
  token: string,
): Promise<JWTPayload> => {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET environment variable is missing.");
  }

  const secret = new TextEncoder().encode(jwtSecret);
  const { payload } = await jwtVerify(token, secret, {
    algorithms: ["HS256"],
  });
  return payload;
};

const REFRESH_TOKEN_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const generateRefreshToken = (): string => {
  return randomBytes(32).toString("base64url");
};

export const generateSessionRefreshToken = (sessionId: string): string => {
  return `${sessionId}.${generateRefreshToken()}`;
};

export const parseRefreshTokenSessionId = (token: string): string | null => {
  const dotIndex = token.indexOf(".");
  if (dotIndex <= 0 || dotIndex >= token.length - 1) {
    return null;
  }

  const candidateSessionId = token.slice(0, dotIndex);
  return REFRESH_TOKEN_UUID_REGEX.test(candidateSessionId)
    ? candidateSessionId
    : null;
};

export const hashRefreshToken = (token: string): string => {
  return createHash("sha256").update(token).digest("hex");
};