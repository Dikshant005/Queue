import { Router } from "express";
import {
  addFavorite,
  checkFavorite,
  deleteFavorite,
  getFavorites,
} from "../controllers/favorites_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.post("/favorites", authMiddleware, addFavorite);
router.get("/favorites", authMiddleware, getFavorites);
router.get("/favorites/check", authMiddleware, checkFavorite);
router.delete("/favorites/:favoriteId", authMiddleware, deleteFavorite);

export { router as favoritesRoutes };
