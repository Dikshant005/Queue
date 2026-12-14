import "dotenv/config";

export const REQUIRED_TEST_DATABASE_NAME = "flowguard_test";
export const TEST_DATABASE_ENV_VAR = "FLOWGUARD_TEST_DATABASE_URL";

export type ValidatedTestDatabaseConfig = {
  testDatabaseUrl: string;
  databaseName: typeof REQUIRED_TEST_DATABASE_NAME;
};

export const validateTestDatabaseUrl = (
  rawUrl: string | undefined,
): ValidatedTestDatabaseConfig => {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    throw new Error(
      `${TEST_DATABASE_ENV_VAR} must be explicitly set to a PostgreSQL connection URL targeting "${REQUIRED_TEST_DATABASE_NAME}". Falling back to DATABASE_URL is forbidden.`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      `${TEST_DATABASE_ENV_VAR} is not a valid PostgreSQL connection URL.`,
    );
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    throw new Error(
      `${TEST_DATABASE_ENV_VAR} must use postgresql:// or postgres:// protocol.`,
    );
  }

  const databaseName = decodeURIComponent(
    parsed.pathname.replace(/^\/+/, ""),
  );
  if (databaseName !== REQUIRED_TEST_DATABASE_NAME) {
    throw new Error(
      `Refusing to execute database tests against "${databaseName || "<empty>"}". ${TEST_DATABASE_ENV_VAR} must target exact database "${REQUIRED_TEST_DATABASE_NAME}".`,
    );
  }

  return {
    testDatabaseUrl: trimmed,
    databaseName: REQUIRED_TEST_DATABASE_NAME,
  };
};

/**
 * Validates FLOWGUARD_TEST_DATABASE_URL (exact database `flowguard_test`) without
 * ever falling back to DATABASE_URL, and binds process.env.DATABASE_URL for
 * downstream dynamic Prisma/app imports.
 */
export const initTestDatabase = (
  env: Record<string, string | undefined> = process.env,
): string => {
  const { testDatabaseUrl } = validateTestDatabaseUrl(
    env[TEST_DATABASE_ENV_VAR],
  );
  env.DATABASE_URL = testDatabaseUrl;
  return testDatabaseUrl;
};
