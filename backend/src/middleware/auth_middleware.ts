import type { RequestHandler } from "express";
import { errors as joseErrors } from "jose";
import { z } from "zod";
import { verifyAccessToken } from "../utils/jwt_utils.js";

export const authMiddleware: RequestHandler = async (req, res, next) => {
  const authorization = req.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(authorization);
  if (!match) {
    res.status(401).json({ status: "UNAUTHORIZED" });
    return;
  }

  try {
    const payload = await verifyAccessToken(match[1]);
    const userId = z.string().uuid().safeParse(payload.sub);
    if (!userId.success) {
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