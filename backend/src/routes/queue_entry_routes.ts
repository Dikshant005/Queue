import { Router } from "express";
import {
  cancelQueueEntry,
  getMyActiveQueueEntries,
  getMyQueueEntry,
  getMyQueueHistory,
  submitQueueEntry,
} from "../controllers/queue_entry_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.get("/queues/me/active", authMiddleware, getMyActiveQueueEntries);
router.get("/queues/me/history", authMiddleware, getMyQueueHistory);
router.get("/queue/entries/:entryId", authMiddleware, getMyQueueEntry);
router.post(
  "/branches/:branchId/queue/entries",
  authMiddleware,
  submitQueueEntry,
);
router.post(
  "/queue/entries/:entryId/cancel",
  authMiddleware,
  cancelQueueEntry,
);

export { router as queueEntryRoutes };
