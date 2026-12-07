import { Router } from "express";
import {
  assignStaffServiceQualificationRequest,
  createBranchClosureRequest,
  createBranchOperatingHoursRequest,
  createStaffScheduleRequest,
  deleteBranchClosureRequest,
  deleteBranchOperatingHoursRequest,
  deleteStaffScheduleRequest,
  getBranchAppointmentConfigurationRequest,
  getBranchStaffAvailabilityRequest,
  listBranchClosuresRequest,
  listBranchOperatingHoursRequest,
  listBranchStaffRequest,
  removeStaffServiceQualificationRequest,
  replaceStaffWeekdaySchedulesRequest,
  replaceWeekdayOperatingHoursRequest,
  updateBranchAppointmentConfigurationRequest,
  updateBranchClosureRequest,
  updateBranchOperatingHoursRequest,
  updateBranchStaffStatusRequest,
  updateStaffScheduleRequest,
  upsertBranchAppointmentConfigurationRequest,
} from "../controllers/appointment_staff_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.get(
  "/staff/branches/:branchId/appointments/configuration",
  authMiddleware,
  getBranchAppointmentConfigurationRequest,
);
router.put(
  "/staff/branches/:branchId/appointments/configuration",
  authMiddleware,
  upsertBranchAppointmentConfigurationRequest,
);
router.patch(
  "/staff/branches/:branchId/appointments/configuration",
  authMiddleware,
  updateBranchAppointmentConfigurationRequest,
);

router.get(
  "/staff/branches/:branchId/appointments/operating-hours",
  authMiddleware,
  listBranchOperatingHoursRequest,
);
router.post(
  "/staff/branches/:branchId/appointments/operating-hours",
  authMiddleware,
  createBranchOperatingHoursRequest,
);
router.put(
  "/staff/branches/:branchId/appointments/operating-hours/weekdays/:dayOfWeek",
  authMiddleware,
  replaceWeekdayOperatingHoursRequest,
);
router.patch(
  "/staff/branches/:branchId/appointments/operating-hours/:operatingHoursId",
  authMiddleware,
  updateBranchOperatingHoursRequest,
);
router.delete(
  "/staff/branches/:branchId/appointments/operating-hours/:operatingHoursId",
  authMiddleware,
  deleteBranchOperatingHoursRequest,
);

router.get(
  "/staff/branches/:branchId/appointments/closures",
  authMiddleware,
  listBranchClosuresRequest,
);
router.post(
  "/staff/branches/:branchId/appointments/closures",
  authMiddleware,
  createBranchClosureRequest,
);
router.patch(
  "/staff/branches/:branchId/appointments/closures/:closureId",
  authMiddleware,
  updateBranchClosureRequest,
);
router.delete(
  "/staff/branches/:branchId/appointments/closures/:closureId",
  authMiddleware,
  deleteBranchClosureRequest,
);

router.get(
  "/staff/branches/:branchId/staff",
  authMiddleware,
  listBranchStaffRequest,
);
router.get(
  "/staff/branches/:branchId/staff/:staffId/availability",
  authMiddleware,
  getBranchStaffAvailabilityRequest,
);
router.patch(
  "/staff/branches/:branchId/staff/:staffId/status",
  authMiddleware,
  updateBranchStaffStatusRequest,
);

router.post(
  "/staff/branches/:branchId/staff/:staffId/schedules",
  authMiddleware,
  createStaffScheduleRequest,
);
router.put(
  "/staff/branches/:branchId/staff/:staffId/schedules/weekdays/:dayOfWeek",
  authMiddleware,
  replaceStaffWeekdaySchedulesRequest,
);
router.patch(
  "/staff/branches/:branchId/staff/:staffId/schedules/:scheduleId",
  authMiddleware,
  updateStaffScheduleRequest,
);
router.delete(
  "/staff/branches/:branchId/staff/:staffId/schedules/:scheduleId",
  authMiddleware,
  deleteStaffScheduleRequest,
);

router.post(
  "/staff/branches/:branchId/staff/:staffId/services",
  authMiddleware,
  assignStaffServiceQualificationRequest,
);
router.delete(
  "/staff/branches/:branchId/staff/:staffId/services/:branchServiceId",
  authMiddleware,
  removeStaffServiceQualificationRequest,
);

export { router as appointmentStaffRoutes };
