import { Router, type RequestHandler } from "express";
import type { ZodType } from "zod";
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
  refreshSchema,
  sendLoginOtpSchema,
  sendSignupOtpSchema,
  verifyOtpSchema,
} from "../validators/auth_validator.js";

const router = Router();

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

router.post("/signup/otp/send", validateBody(sendSignupOtpSchema), sendSignupOtp);
router.post("/login/otp/send", validateBody(sendLoginOtpSchema), sendLoginOtp);
router.post("/otp/verify", validateBody(verifyOtpSchema), verifyOtp);
router.post("/refresh", validateBody(refreshSchema), refresh);
router.post("/logout", validateBody(refreshSchema), logout);
router.get("/me", authMiddleware, getMe);
router.get("/access-context", authMiddleware, getAccessContext);

export { router as authRoutes };
