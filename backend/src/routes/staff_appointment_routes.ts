import { Router } from "express";
import {
  cancelBranchAppointmentRequest,
  completeBranchAppointmentRequest,
  getBranchAppointmentDetailRequest,
  listBranchAppointmentsRequest,
  markBranchAppointmentNoShowRequest,
} from "../controllers/staff_appointment_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.get(
  "/staff/branches/:branchId/appointments",
  authMiddleware,
  listBranchAppointmentsRequest,
);
router.get(
  "/staff/branches/:branchId/appointments/:appointmentId",
  authMiddleware,
  getBranchAppointmentDetailRequest,
);
router.post(
  "/staff/branches/:branchId/appointments/:appointmentId/cancel",
  authMiddleware,
  cancelBranchAppointmentRequest,
);
router.post(
  "/staff/branches/:branchId/appointments/:appointmentId/complete",
  authMiddleware,
  completeBranchAppointmentRequest,
);
router.post(
  "/staff/branches/:branchId/appointments/:appointmentId/no-show",
  authMiddleware,
  markBranchAppointmentNoShowRequest,
);

export { router as staffAppointmentRoutes };
