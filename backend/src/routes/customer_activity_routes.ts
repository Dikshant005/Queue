import { Router } from "express";
import {
  getMyActivity,
  getMyActivityDetail,
} from "../controllers/customer_activity_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.get("/activity", authMiddleware, getMyActivity);
router.get("/activity/:activityId", authMiddleware, getMyActivityDetail);

export { router as customerActivityRoutes };
