// Prisma 7 CLI configuration for client generation and database migrations.
// CLI commands target DIRECT_URL (direct non-pooled PostgreSQL connection), while
// backend runtime (src/lib/prisma.ts) continues using DATABASE_URL (pooled).
import "dotenv/config";
import { defineConfig } from "prisma/config";

const isPrismaGenerateCommand = (argv: readonly string[]): boolean =>
  argv.slice(2).includes("generate");

export const resolvePrismaDirectUrl = (
  env: Record<string, string | undefined> = process.env,
  argv: readonly string[] = process.argv,
): string | undefined => {
  const directUrl = env["DIRECT_URL"]?.trim();
  if (!directUrl) {
    if (isPrismaGenerateCommand(argv)) {
      return undefined;
    }
    throw new Error(
      "DIRECT_URL environment variable is required for Prisma CLI database commands (never falls back to DATABASE_URL).",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(directUrl);
  } catch {
    throw new Error("DIRECT_URL environment variable must be a valid URL.");
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error("DIRECT_URL must use postgresql:// or postgres:// protocol.");
  }

  return directUrl;
};

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: resolvePrismaDirectUrl(),
  },
});
