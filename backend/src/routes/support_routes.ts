import { Router } from "express";
import {
  addSupportMessageRequest,
  closeSupportTicketRequest,
  createSupportTicketRequest,
  getMySupportTicketDetailRequest,
  listMySupportTicketsRequest,
  reopenSupportTicketRequest,
} from "../controllers/support_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.post("/support/tickets", authMiddleware, createSupportTicketRequest);
router.get("/support/tickets", authMiddleware, listMySupportTicketsRequest);
router.get(
  "/support/tickets/:ticketId",
  authMiddleware,
  getMySupportTicketDetailRequest,
);
router.post(
  "/support/tickets/:ticketId/messages",
  authMiddleware,
  addSupportMessageRequest,
);
router.post(
  "/support/tickets/:ticketId/close",
  authMiddleware,
  closeSupportTicketRequest,
);
router.post(
  "/support/tickets/:ticketId/reopen",
  authMiddleware,
  reopenSupportTicketRequest,
);

export { router as supportRoutes };
