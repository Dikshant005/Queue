import "dotenv/config";
import { app } from "./app.js";
const port = Number(process.env.PORT ?? 3000);

const server = app.listen(port, () => {
  console.log(`FlowGuard backend listening on http://localhost:${port}`);
});

const shutdown = (signal: string) => {
  console.log(`\n${signal} received. Shutting down gracefully...`);
  server.close(() => process.exit(0));
};

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

export { app };
