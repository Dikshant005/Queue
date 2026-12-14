import { Router, type Request, type Response } from "express";

export type HealthRouterDeps = {
  checkDatabaseReady: () => Promise<boolean>;
  isShuttingDown: () => boolean;
  readinessTimeoutMs?: number;
};

const withTimeout = async (
  promise: Promise<boolean>,
  timeoutMs: number,
): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
};

export const createHealthRouter = (deps: HealthRouterDeps) => {
  const router = Router();
  const readinessTimeoutMs = deps.readinessTimeoutMs ?? 3000;

  router.get("/health/live", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  const handleReadiness = async (
    _req: Request,
    res: Response,
    legacyShape: boolean,
  ) => {
    if (deps.isShuttingDown()) {
      if (legacyShape) {
        return res.status(503).json({
          status: "shutting_down",
          database: "disconnected",
        });
      }
      return res.status(503).json({
        status: "shutting_down",
        checks: { database: "disconnected" },
      });
    }

    let databaseReady = false;
    try {
      databaseReady = await withTimeout(
        deps.checkDatabaseReady(),
        readinessTimeoutMs,
      );
    } catch (error) {
      const safeReason = error instanceof Error ? error.name : "UnknownError";
      console.error(`Readiness database check failed (${safeReason}).`);
      databaseReady = false;
    }

    if (!databaseReady) {
      if (legacyShape) {
        return res.status(503).json({
          status: "degraded",
          database: "disconnected",
        });
      }
      return res.status(503).json({
        status: "degraded",
        checks: { database: "disconnected" },
      });
    }

    if (legacyShape) {
      return res.status(200).json({ status: "ok", database: "connected" });
    }
    return res.status(200).json({
      status: "ready",
      checks: { database: "connected" },
    });
  };

  router.get("/health/ready", (req, res) => handleReadiness(req, res, false));
  router.get("/", (req, res) => handleReadiness(req, res, true));

  return router;
};
