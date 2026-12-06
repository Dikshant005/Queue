import { Router } from "express";
import {
  approveQueueEntryRequest,
  callNextQueueEntryRequest,
  confirmQueueEntryPresenceRequest,
  declineQueueEntryRequest,
  getPendingQueueEntries,
  issueQueueEntryTokenRequest,
  skipQueueEntryRequest,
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
router.post(
  "/staff/branches/:branchId/queue/lanes/:laneId/call-next",
  authMiddleware,
  callNextQueueEntryRequest,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/skip",
  authMiddleware,
  skipQueueEntryRequest,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/confirm-presence",
  authMiddleware,
  confirmQueueEntryPresenceRequest,
);

export { router as queueStaffRoutes };
