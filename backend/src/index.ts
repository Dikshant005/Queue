import "dotenv/config";
import { app } from "./app.js";
import { validateRuntimeEnvironment } from "./config/env_config.js";
import { prisma } from "./lib/prisma.js";
import {
  startDefaultNoShowWorker,
  stopDefaultNoShowWorker,
} from "./workers/no_show_worker.js";
import {
  startDefaultNotificationWorker,
  stopDefaultNotificationWorker,
} from "./workers/notification_worker.js";

validateRuntimeEnvironment();

const port = Number(process.env.PORT ?? 3000);

const server = app.listen(port, () => {
  console.log(`FlowGuard backend listening on http://localhost:${port}`);
  startDefaultNoShowWorker();
  startDefaultNotificationWorker();
});

let shuttingDown = false;
const shutdown = (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received. Shutting down gracefully...`);
  server.close(async () => {
    try {
      await Promise.all([
        stopDefaultNoShowWorker(),
        stopDefaultNotificationWorker(),
      ]);
    } finally {
      await prisma.$disconnect();
      process.exit(0);
    }
  });
};

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

export { app };
