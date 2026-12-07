import { Router } from "express";
import {
  createMyReviewRequest,
  deleteMyReviewRequest,
  getMyReviewDetailRequest,
  listMyReviewsRequest,
  reportReviewRequest,
  updateMyReviewRequest,
} from "../controllers/review_controller.js";
import {
  addBranchReviewResponseRequest,
  addBusinessReviewResponseRequest,
  getBranchReviewDetailRequest,
  getBusinessReviewDetailRequest,
  listBranchReviewsRequest,
  listBusinessReviewsForStaffRequest,
  removeBranchReviewResponseRequest,
  removeBusinessReviewResponseRequest,
  updateBranchReviewResponseRequest,
  updateBusinessReviewResponseRequest,
} from "../controllers/staff_review_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

// Customer review endpoints (/reviews/me must precede /reviews/:reviewId)
router.post("/reviews", authMiddleware, createMyReviewRequest);
router.get("/reviews/me", authMiddleware, listMyReviewsRequest);
router.get("/reviews/:reviewId", authMiddleware, getMyReviewDetailRequest);
router.patch("/reviews/:reviewId", authMiddleware, updateMyReviewRequest);
router.delete("/reviews/:reviewId", authMiddleware, deleteMyReviewRequest);
router.post("/reviews/:reviewId/report", authMiddleware, reportReviewRequest);

// Branch-scoped staff review management & responses
router.get(
  "/staff/branches/:branchId/reviews",
  authMiddleware,
  listBranchReviewsRequest,
);
router.get(
  "/staff/branches/:branchId/reviews/:reviewId",
  authMiddleware,
  getBranchReviewDetailRequest,
);
router.post(
  "/staff/branches/:branchId/reviews/:reviewId/response",
  authMiddleware,
  addBranchReviewResponseRequest,
);
router.put(
  "/staff/branches/:branchId/reviews/:reviewId/response",
  authMiddleware,
  updateBranchReviewResponseRequest,
);
router.patch(
  "/staff/branches/:branchId/reviews/:reviewId/response",
  authMiddleware,
  updateBranchReviewResponseRequest,
);
router.delete(
  "/staff/branches/:branchId/reviews/:reviewId/response",
  authMiddleware,
  removeBranchReviewResponseRequest,
);

// Business-scoped owner / authorized branch staff review management & responses
router.get(
  "/staff/businesses/:businessId/reviews",
  authMiddleware,
  listBusinessReviewsForStaffRequest,
);
router.get(
  "/staff/businesses/:businessId/reviews/:reviewId",
  authMiddleware,
  getBusinessReviewDetailRequest,
);
router.post(
  "/staff/businesses/:businessId/reviews/:reviewId/response",
  authMiddleware,
  addBusinessReviewResponseRequest,
);
router.put(
  "/staff/businesses/:businessId/reviews/:reviewId/response",
  authMiddleware,
  updateBusinessReviewResponseRequest,
);
router.patch(
  "/staff/businesses/:businessId/reviews/:reviewId/response",
  authMiddleware,
  updateBusinessReviewResponseRequest,
);
router.delete(
  "/staff/businesses/:businessId/reviews/:reviewId/response",
  authMiddleware,
  removeBusinessReviewResponseRequest,
);

export { router as reviewRoutes };
