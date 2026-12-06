import { Router } from "express";
import { submitQueueEntry } from "../controllers/queue_entry_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.post(
  "/branches/:branchId/queue/entries",
  authMiddleware,
  submitQueueEntry,
);

export { router as queueEntryRoutes };
