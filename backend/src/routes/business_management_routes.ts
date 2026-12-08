import { Router } from "express";
import {
  acceptBranchStaffInvitationRequest,
  addBranchStaffMemberRequest,
  assignServiceToBranchRequest,
  createBranchRequest,
  createBranchStaffInvitationRequest,
  createBusinessServiceRequest,
  getBusinessVerificationStatusRequest,
  getManagedBranchDetailsRequest,
  getOwnedBusinessDetailsRequest,
  listBranchStaffInvitationsRequest,
  listBusinessServicesRequest,
  listManagedBranchesRequest,
  listManagedBranchServicesRequest,
  listManagedBranchStaffRequest,
  listOwnedBusinessesRequest,
  registerBusinessRequest,
  removeManagedBranchStaffRequest,
  revokeBranchStaffInvitationRequest,
  submitBusinessForVerificationRequest,
  updateBusinessServiceRequest,
  updateManagedBranchRequest,
  updateManagedBranchServiceRequest,
  updateManagedBranchStaffRequest,
  updateManagedBranchStatusRequest,
  updateOwnedBusinessCategoriesRequest,
  updateOwnedBusinessProfileRequest,
  updateOwnedBusinessStatusRequest,
} from "../controllers/business_management_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

// Business onboarding, profile & verification
router.post("/business/businesses", authMiddleware, registerBusinessRequest);
router.get("/business/businesses", authMiddleware, listOwnedBusinessesRequest);
router.get(
  "/business/businesses/:businessId",
  authMiddleware,
  getOwnedBusinessDetailsRequest,
);
router.patch(
  "/business/businesses/:businessId",
  authMiddleware,
  updateOwnedBusinessProfileRequest,
);
router.put(
  "/business/businesses/:businessId/categories",
  authMiddleware,
  updateOwnedBusinessCategoriesRequest,
);
router.patch(
  "/business/businesses/:businessId/status",
  authMiddleware,
  updateOwnedBusinessStatusRequest,
);
router.get(
  "/business/businesses/:businessId/verification",
  authMiddleware,
  getBusinessVerificationStatusRequest,
);
router.post(
  "/business/businesses/:businessId/verification/submit",
  authMiddleware,
  submitBusinessForVerificationRequest,
);

// Branch management
router.post(
  "/business/businesses/:businessId/branches",
  authMiddleware,
  createBranchRequest,
);
router.get(
  "/business/businesses/:businessId/branches",
  authMiddleware,
  listManagedBranchesRequest,
);
router.get(
  "/business/businesses/:businessId/branches/:branchId",
  authMiddleware,
  getManagedBranchDetailsRequest,
);
router.patch(
  "/business/businesses/:businessId/branches/:branchId",
  authMiddleware,
  updateManagedBranchRequest,
);
router.patch(
  "/business/businesses/:businessId/branches/:branchId/status",
  authMiddleware,
  updateManagedBranchStatusRequest,
);

// Canonical business services & branch-service assignments
router.get(
  "/business/businesses/:businessId/services",
  authMiddleware,
  listBusinessServicesRequest,
);
router.post(
  "/business/businesses/:businessId/services",
  authMiddleware,
  createBusinessServiceRequest,
);
router.patch(
  "/business/businesses/:businessId/services/:serviceId",
  authMiddleware,
  updateBusinessServiceRequest,
);
router.get(
  "/business/businesses/:businessId/branches/:branchId/services",
  authMiddleware,
  listManagedBranchServicesRequest,
);
router.post(
  "/business/businesses/:businessId/branches/:branchId/services",
  authMiddleware,
  assignServiceToBranchRequest,
);
router.patch(
  "/business/businesses/:businessId/branches/:branchId/services/:branchServiceId",
  authMiddleware,
  updateManagedBranchServiceRequest,
);

// Branch staff memberships & invitations
router.get(
  "/business/businesses/:businessId/branches/:branchId/staff",
  authMiddleware,
  listManagedBranchStaffRequest,
);
router.post(
  "/business/businesses/:businessId/branches/:branchId/staff",
  authMiddleware,
  addBranchStaffMemberRequest,
);
router.patch(
  "/business/businesses/:businessId/branches/:branchId/staff/:staffId",
  authMiddleware,
  updateManagedBranchStaffRequest,
);
router.delete(
  "/business/businesses/:businessId/branches/:branchId/staff/:staffId",
  authMiddleware,
  removeManagedBranchStaffRequest,
);
router.get(
  "/business/businesses/:businessId/branches/:branchId/invitations",
  authMiddleware,
  listBranchStaffInvitationsRequest,
);
router.post(
  "/business/businesses/:businessId/branches/:branchId/invitations",
  authMiddleware,
  createBranchStaffInvitationRequest,
);
router.delete(
  "/business/businesses/:businessId/branches/:branchId/invitations/:invitationId",
  authMiddleware,
  revokeBranchStaffInvitationRequest,
);
router.post(
  "/business/staff-invitations/accept",
  authMiddleware,
  acceptBranchStaffInvitationRequest,
);

export { router as businessManagementRoutes };
