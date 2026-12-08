import { Router } from "express";
import {
  approveBusinessVerificationRequest,
  getAdminBusinessDetailRequest,
  getAdminBusinessVerificationDetailRequest,
  listAdminVerificationQueueRequest,
  listPlatformAdminAuditEventsRequest,
  reinstateBusinessByAdminRequest,
  rejectBusinessVerificationRequest,
  suspendBusinessByAdminRequest,
} from "../controllers/admin_business_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";
import { superAdminMiddleware } from "../middleware/super_admin_middleware.js";

const router = Router();

router.use("/admin", authMiddleware, superAdminMiddleware);

router.get(
  "/admin/businesses/verifications",
  listAdminVerificationQueueRequest,
);
router.get(
  "/admin/businesses/:businessId/verification",
  getAdminBusinessVerificationDetailRequest,
);
router.get(
  "/admin/businesses/:businessId",
  getAdminBusinessDetailRequest,
);
router.post(
  "/admin/businesses/:businessId/verification/approve",
  approveBusinessVerificationRequest,
);
router.post(
  "/admin/businesses/:businessId/verification/reject",
  rejectBusinessVerificationRequest,
);
router.post(
  "/admin/businesses/:businessId/suspend",
  suspendBusinessByAdminRequest,
);
router.post(
  "/admin/businesses/:businessId/reinstate",
  reinstateBusinessByAdminRequest,
);
router.get("/admin/audit-events", listPlatformAdminAuditEventsRequest);

export { router as adminBusinessRoutes };
