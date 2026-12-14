import type { Server } from "node:http";

export type GracefulShutdownDeps = {
  server: Pick<Server, "close"> & {
    closeIdleConnections?: () => void;
    closeAllConnections?: () => void;
  };
  shutdownTimeoutMs: number;
  setShuttingDown: (value: boolean) => void;
  stopWorkers: () => Promise<void>;
  disconnectDatabase: () => Promise<void>;
  exit?: (code: number) => void;
  logger?: {
    info: (message: string) => void;
    error: (message: string) => void;
  };
};

const safeErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : "Unknown error";
};

export const createGracefulShutdown = (deps: GracefulShutdownDeps) => {
  let shutdownPromise: Promise<void> | null = null;
  const log = deps.logger ?? {
    info: (msg) => console.info(msg),
    error: (msg) => console.error(msg),
  };

  return (signal: string): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    shutdownPromise = (async () => {
      let hadError = false;
      deps.setShuttingDown(true);
      log.info(`${signal} received. Shutting down gracefully...`);

      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };

        const timer = setTimeout(() => {
          log.error(
            `HTTP server drain exceeded ${deps.shutdownTimeoutMs}ms; closing remaining connections.`,
          );
          deps.server.closeAllConnections?.();
          finish();
        }, deps.shutdownTimeoutMs);

        deps.server.closeIdleConnections?.();
        deps.server.close((error) => {
          if (error) {
            hadError = true;
            log.error(`HTTP server close failed: ${safeErrorMessage(error)}`);
          }
          finish();
        });
      });

      try {
        await deps.stopWorkers();
      } catch (error) {
        hadError = true;
        log.error(`Worker shutdown failed: ${safeErrorMessage(error)}`);
      }

      try {
        await deps.disconnectDatabase();
      } catch (error) {
        hadError = true;
        log.error(`Database disconnect failed: ${safeErrorMessage(error)}`);
      }

      deps.exit?.(hadError ? 1 : 0);
    })();

    return shutdownPromise;
  };
};
