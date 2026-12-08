import "express-serve-static-core";
import type { PlatformAdminRole } from "../../generated/prisma/enums.js";

export type AuthenticatedPlatformAdmin = {
  id: string;
  userId: string;
  role: PlatformAdminRole;
};

declare module "express-serve-static-core" {
  interface Request {
    userId?: string;
    platformAdmin?: AuthenticatedPlatformAdmin;
    correlationId?: string;
  }
}
