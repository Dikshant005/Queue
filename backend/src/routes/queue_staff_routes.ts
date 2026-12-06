import { Router } from "express";
import {
  approveQueueEntryRequest,
  assignQueueEntryStaffRequest,
  callNextQueueEntryRequest,
  cancelStaffQueueEntryRequest,
  checkInAppointmentServiceRequest,
  completeQueueEntryServiceRequest,
  confirmQueueEntryPresenceRequest,
  declineQueueEntryRequest,
  getPendingQueueEntries,
  issueQueueEntryTokenRequest,
  reassignQueueEntryStaffRequest,
  skipQueueEntryRequest,
  startQueueEntryServiceRequest,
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
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/assign",
  authMiddleware,
  assignQueueEntryStaffRequest,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/reassign",
  authMiddleware,
  reassignQueueEntryStaffRequest,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/start-service",
  authMiddleware,
  startQueueEntryServiceRequest,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/complete",
  authMiddleware,
  completeQueueEntryServiceRequest,
);
router.post(
  "/staff/branches/:branchId/queue/entries/:entryId/cancel",
  authMiddleware,
  cancelStaffQueueEntryRequest,
);
router.post(
  "/staff/branches/:branchId/appointments/:appointmentId/services/:appointmentServiceId/check-in",
  authMiddleware,
  checkInAppointmentServiceRequest,
);

export { router as queueStaffRoutes };
