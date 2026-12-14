import { Router, type RequestHandler } from "express";
import type { ZodType } from "zod";
import {
  readAuthRateLimitConfig,
  type AuthRateLimitConfig,
} from "../config/env_config.js";
import {
  getAccessContext,
  getMe,
  logout,
  refresh,
  sendLoginOtp,
  sendSignupOtp,
  verifyOtp,
} from "../controllers/auth_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";
import {
  createRateLimitMiddleware,
  ipKeyGenerator,
  phoneKeyGenerator,
} from "../middleware/rate_limit_middleware.js";
import {
  refreshSchema,
  sendLoginOtpSchema,
  sendSignupOtpSchema,
  verifyOtpSchema,
} from "../validators/auth_validator.js";

const validateBody = (schema: ZodType): RequestHandler => {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ errors: parsed.error.issues });
      return;
    }

    req.body = parsed.data;
    next();
  };
};

export const createAuthRoutes = (
  rateLimitConfig: AuthRateLimitConfig = readAuthRateLimitConfig(),
  now?: () => number,
) => {
  const router = Router();

  const signupIpLimiter = createRateLimitMiddleware({
    name: "auth:signup:ip",
    windowMs: rateLimitConfig.windowMs,
    maxRequests: rateLimitConfig.signupIpMax,
    keyGenerator: ipKeyGenerator,
    now,
  });
  const signupPhoneLimiter = createRateLimitMiddleware({
    name: "auth:signup:phone",
    windowMs: rateLimitConfig.windowMs,
    maxRequests: rateLimitConfig.signupPhoneMax,
    keyGenerator: phoneKeyGenerator,
    now,
  });
  const loginIpLimiter = createRateLimitMiddleware({
    name: "auth:login:ip",
    windowMs: rateLimitConfig.windowMs,
    maxRequests: rateLimitConfig.loginIpMax,
    keyGenerator: ipKeyGenerator,
    now,
  });
  const loginPhoneLimiter = createRateLimitMiddleware({
    name: "auth:login:phone",
    windowMs: rateLimitConfig.windowMs,
    maxRequests: rateLimitConfig.loginPhoneMax,
    keyGenerator: phoneKeyGenerator,
    now,
  });
  const verifyIpLimiter = createRateLimitMiddleware({
    name: "auth:verify:ip",
    windowMs: rateLimitConfig.windowMs,
    maxRequests: rateLimitConfig.verifyIpMax,
    keyGenerator: ipKeyGenerator,
    now,
  });
  const verifyPhoneLimiter = createRateLimitMiddleware({
    name: "auth:verify:phone",
    windowMs: rateLimitConfig.windowMs,
    maxRequests: rateLimitConfig.verifyPhoneMax,
    keyGenerator: phoneKeyGenerator,
    now,
  });
  const refreshIpLimiter = createRateLimitMiddleware({
    name: "auth:refresh:ip",
    windowMs: rateLimitConfig.windowMs,
    maxRequests: rateLimitConfig.refreshIpMax,
    keyGenerator: ipKeyGenerator,
    now,
  });

  router.post(
    "/signup/otp/send",
    signupIpLimiter,
    validateBody(sendSignupOtpSchema),
    signupPhoneLimiter,
    sendSignupOtp,
  );
  router.post(
    "/login/otp/send",
    loginIpLimiter,
    validateBody(sendLoginOtpSchema),
    loginPhoneLimiter,
    sendLoginOtp,
  );
  router.post(
    "/otp/verify",
    verifyIpLimiter,
    validateBody(verifyOtpSchema),
    verifyPhoneLimiter,
    verifyOtp,
  );
  router.post(
    "/refresh",
    refreshIpLimiter,
    validateBody(refreshSchema),
    refresh,
  );
  router.post("/logout", validateBody(refreshSchema), logout);
  router.get("/me", authMiddleware, getMe);
  router.get("/access-context", authMiddleware, getAccessContext);

  return router;
};

export const authRoutes = createAuthRoutes();
