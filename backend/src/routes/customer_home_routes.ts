import { Router } from "express";
import {
  getActiveQueue,
  getCategories,
  getHome,
  getNearbyBusinesses,
  getUpcomingAppointment,
} from "../controllers/customer_home_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.get("/home", authMiddleware, getHome);
router.get("/categories", authMiddleware, getCategories);
// Requires latitude and longitude; radiusKm, page, and limit are optional.
// ex-> http://localhost:3000/api/v1/businesses/nearby?latitude=29.968&longitude=77.5552
router.get("/businesses/nearby", authMiddleware, getNearbyBusinesses);
router.get("/queues/me/active", authMiddleware, getActiveQueue);
router.get("/appointments/me/upcoming",authMiddleware,getUpcomingAppointment,);

export { router as customerHomeRoutes };
