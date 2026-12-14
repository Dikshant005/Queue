import type { RequestHandler } from "express";
import { errors as joseErrors } from "jose";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { verifyAccessToken } from "../utils/jwt_utils.js";

export type AuthMiddlewareDeps = {
  verifyAccessToken: typeof verifyAccessToken;
  findUserStatus: (userId: string) => Promise<{ status: string } | null>;
};

const defaultFindUserStatus = (
  userId: string,
): Promise<{ status: string } | null> => {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { status: true },
  });
};

export const createAuthMiddleware = (
  deps: Partial<AuthMiddlewareDeps> = {},
): RequestHandler => {
  const verifyToken = deps.verifyAccessToken ?? verifyAccessToken;
  const findUserStatus = deps.findUserStatus ?? defaultFindUserStatus;

  return async (req, res, next) => {
    const authorization = req.get("authorization") ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(authorization);
    if (!match) {
      res.status(401).json({ status: "UNAUTHORIZED" });
      return;
    }

    try {
      const payload = await verifyToken(match[1]);
      const userId = z.string().uuid().safeParse(payload.sub);
      if (!userId.success) {
        res.status(401).json({ status: "UNAUTHORIZED" });
        return;
      }

      // Enforce active account status against DB so deactivated users cannot keep using pre-issued JWTs.
      const user = await findUserStatus(userId.data);
      if (!user || user.status !== "active") {
        res.status(401).json({ status: "UNAUTHORIZED" });
        return;
      }

      req.userId = userId.data;
      next();
    } catch (error) {
      if (error instanceof joseErrors.JOSEError) {
        res.status(401).json({ status: "UNAUTHORIZED" });
        return;
      }
      throw error;
    }
  };
};

export const authMiddleware: RequestHandler = createAuthMiddleware();