import "dotenv/config";
import { app, setAppShuttingDown } from "./app.js";
import {
  readServerLifecycleConfig,
  validateRuntimeEnvironment,
} from "./config/env_config.js";
import { createGracefulShutdown } from "./lib/graceful_shutdown.js";
import { disconnectDatabase } from "./lib/prisma.js";
import {
  startDefaultNoShowWorker,
  stopDefaultNoShowWorker,
} from "./workers/no_show_worker.js";
import {
  startDefaultNotificationWorker,
  stopDefaultNotificationWorker,
} from "./workers/notification_worker.js";

validateRuntimeEnvironment();

const { port, shutdownTimeoutMs } = readServerLifecycleConfig();

const server = app.listen(port, () => {
  console.log(`FlowGuard backend listening on port ${port}`);
  startDefaultNoShowWorker();
  startDefaultNotificationWorker();
});

const shutdown = createGracefulShutdown({
  server,
  shutdownTimeoutMs,
  setShuttingDown: setAppShuttingDown,
  stopWorkers: async () => {
    await Promise.all([
      stopDefaultNoShowWorker(),
      stopDefaultNotificationWorker(),
    ]);
  },
  disconnectDatabase,
  exit: (code) => process.exit(code),
});

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});
process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});

export { app };
