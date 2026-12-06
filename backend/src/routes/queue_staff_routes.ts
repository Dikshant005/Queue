import { Router } from "express";
import {
  approveQueueEntryRequest,
  declineQueueEntryRequest,
  getPendingQueueEntries,
  issueQueueEntryTokenRequest,
} from "../controllers/queue_staff_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.get(
  "/staff/branches/:branchId/queue/entries",
  authMiddleware,
  getPendingQueueEntries,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/approve",
  authMiddleware,
  approveQueueEntryRequest,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/decline",
  authMiddleware,
  declineQueueEntryRequest,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/issue-token",
  authMiddleware,
  issueQueueEntryTokenRequest,
);

export { router as queueStaffRoutes };
