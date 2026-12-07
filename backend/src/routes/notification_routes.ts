import { Router } from "express";
import {
  getMyNotificationPreferences,
  getMyNotifications,
  getMyUnreadNotificationCount,
  markAllNotificationsReadRequest,
  markNotificationReadRequest,
  patchMyNotificationPreferences,
  registerMyDeviceToken,
  revokeMyDeviceById,
  revokeMyDeviceByToken,
  upsertMyNotificationPreferences,
} from "../controllers/notification_controller.js";
import { authMiddleware } from "../middleware/auth_middleware.js";

const router = Router();

router.get("/notifications", authMiddleware, getMyNotifications);
router.get(
  "/notifications/unread-count",
  authMiddleware,
  getMyUnreadNotificationCount,
);
router.patch(
  "/notifications/read-all",
  authMiddleware,
  markAllNotificationsReadRequest,
);
router.patch(
  "/notifications/:notificationId/read",
  authMiddleware,
  markNotificationReadRequest,
);

router.get(
  "/notifications/preferences",
  authMiddleware,
  getMyNotificationPreferences,
);
router.put(
  "/notifications/preferences",
  authMiddleware,
  upsertMyNotificationPreferences,
);
router.patch(
  "/notifications/preferences",
  authMiddleware,
  patchMyNotificationPreferences,
);

router.post("/notifications/devices", authMiddleware, registerMyDeviceToken);
router.post(
  "/notifications/devices/revoke",
  authMiddleware,
  revokeMyDeviceByToken,
);
router.delete(
  "/notifications/devices/:deviceId",
  authMiddleware,
  revokeMyDeviceById,
);

export { router as notificationRoutes };
