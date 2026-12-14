import "dotenv/config";
import express, { type Request, type Response } from "express";
import cors, { type CorsOptions } from "cors";
import helmet from "helmet";
import morgan from "morgan";
import {
  parseAllowedCorsOrigins,
  parseTrustProxySetting,
} from "./config/env_config.js";
import { prisma } from "./lib/prisma.js";
import { apiErrorMiddleware } from "./middleware/api_error_middleware.js";
import { createHealthRouter } from "./routes/health_routes.js";
import { appointmentStaffRoutes } from "./routes/appointment_staff_routes.js";
import { adminBusinessRoutes } from "./routes/admin_business_routes.js";
import { authRoutes } from "./routes/auth_routes.js";
import { businessManagementRoutes } from "./routes/business_management_routes.js";
import { customerActivityRoutes } from "./routes/customer_activity_routes.js";
import { customerAppointmentRoutes } from "./routes/customer_appointment_routes.js";
import { customerHomeRoutes } from "./routes/customer_home_routes.js";
import { discoveryRoutes } from "./routes/discovery_routes.js";
import { favoritesRoutes } from "./routes/favorites_routes.js";
import { notificationRoutes } from "./routes/notification_routes.js";
import { queueEntryRoutes } from "./routes/queue_entry_routes.js";
import { queueStaffRoutes } from "./routes/queue_staff_routes.js";
import { reviewRoutes } from "./routes/review_routes.js";
import { staffAppointmentRoutes } from "./routes/staff_appointment_routes.js";
import { supportRoutes } from "./routes/support_routes.js";

export const createCorsOptions = (
  env: Record<string, string | undefined> = process.env,
): CorsOptions => {
  const allowedOrigins = new Set(parseAllowedCorsOrigins(env));

  return {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      callback(null, allowedOrigins.has(origin));
    },
    credentials: false,
  };
};

let shuttingDown = false;

export const setAppShuttingDown = (value: boolean): void => {
  shuttingDown = value;
};

export const isAppShuttingDown = (): boolean => shuttingDown;

const app = express();

app.set("trust proxy", parseTrustProxySetting(process.env.TRUST_PROXY));
app.use(helmet());
app.use(cors(createCorsOptions()));
app.use(express.json());
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1", customerHomeRoutes);
app.use("/api/v1", customerActivityRoutes);
app.use("/api/v1", customerAppointmentRoutes);
app.use("/api/v1", discoveryRoutes);
app.use("/api/v1", favoritesRoutes);
app.use("/api/v1", notificationRoutes);
app.use("/api/v1", reviewRoutes);
app.use("/api/v1", supportRoutes);
app.use("/api/v1", queueEntryRoutes);
app.use("/api/v1", queueStaffRoutes);
app.use("/api/v1", appointmentStaffRoutes);
app.use("/api/v1", staffAppointmentRoutes);
app.use("/api/v1", businessManagementRoutes);
app.use("/api/v1", adminBusinessRoutes);

app.use(
  createHealthRouter({
    isShuttingDown: isAppShuttingDown,
    checkDatabaseReady: async () => {
      await prisma.$queryRaw`SELECT 1`;
      return true;
    },
  }),
);

app.use((_req, res) => {
  res.status(404).json({ status: "NOT_FOUND" });
});
app.use(apiErrorMiddleware);

export { app };
