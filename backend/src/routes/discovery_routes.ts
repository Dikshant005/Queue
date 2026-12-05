import { Router } from "express";
import {
  getBranch,
  getBranchQueue,
  getBranchServices,
  getBusiness,
  getBusinessBranches,
  getBusinessReviews,
  getCategoryBusinesses,
  search,
} from "../controllers/discovery_controller.js";

const router = Router();

router.get("/search", search);
router.get("/categories/:categoryId/businesses", getCategoryBusinesses);
router.get("/businesses/:businessId/branches", getBusinessBranches);
router.get("/businesses/:businessId/reviews", getBusinessReviews);
router.get("/businesses/:businessId", getBusiness);
router.get("/branches/:branchId/queue", getBranchQueue);
router.get("/branches/:branchId/services", getBranchServices);
router.get("/branches/:branchId", getBranch);

export { router as discoveryRoutes };
