import { Router } from "express";
import {
  bookAppointment,
  cancelMyAppointment,
  getBranchAppointmentSlots,
  getMyAppointmentDetail,
  getMyAppointmentHistory,
  getMyAppointments,
  rescheduleMyAppointment,
} from "../controllers/customer_appointment_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.get("/branches/:branchId/appointment-slots", getBranchAppointmentSlots);
router.post(
  "/branches/:branchId/appointments",
  authMiddleware,
  bookAppointment,
);
router.get("/appointments/me", authMiddleware, getMyAppointments);
router.get("/appointments/me/history", authMiddleware, getMyAppointmentHistory);
router.get("/appointments/:appointmentId", authMiddleware, getMyAppointmentDetail);
router.post(
  "/appointments/:appointmentId/cancel",
  authMiddleware,
  cancelMyAppointment,
);
router.post(
  "/appointments/:appointmentId/reschedule",
  authMiddleware,
  rescheduleMyAppointment,
);

export { router as customerAppointmentRoutes };
