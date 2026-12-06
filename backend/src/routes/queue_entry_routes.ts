import { Router } from "express";
import {
  cancelQueueEntry,
  submitQueueEntry,
} from "../controllers/queue_entry_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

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
