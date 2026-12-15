import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  initTestDatabase,
  REQUIRED_TEST_DATABASE_NAME,
  TEST_DATABASE_ENV_VAR,
  validateTestDatabaseUrl,
} from "./helpers/test_db.js";
import { validateRuntimeEnvironment } from "../src/config/env_config.js";

const backendRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

test("validateTestDatabaseUrl accepts exact flowguard_test database only", () => {
  const secretPass = "super_secret_pw_999";
  const result = validateTestDatabaseUrl(
    `postgresql://postgres:${secretPass}@localhost:5432/flowguard_test?schema=public`,
  );
  assert.equal(result.databaseName, REQUIRED_TEST_DATABASE_NAME);

  const rejectedUrls = [
    undefined,
    "",
    "   ",
    "not-a-url",
    `mysql://postgres:${secretPass}@localhost:5432/flowguard_test`,
    `postgresql://postgres:${secretPass}@localhost:5432/`,
    `postgresql://postgres:${secretPass}@localhost:5432/flowguard`,
    `postgresql://postgres:${secretPass}@localhost:5432/flowguard_prod`,
    `postgresql://postgres:${secretPass}@localhost:5432/other_test`,
    `postgresql://postgres:${secretPass}@localhost:5432/flowguard_test_clone`,
  ];

  for (const candidate of rejectedUrls) {
    assert.throws(
      () => validateTestDatabaseUrl(candidate),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message.includes(secretPass), false);
        assert.equal(err.message.includes("localhost"), false);
        return true;
      },
    );
  }
});

test("initTestDatabase refuses DATABASE_URL fallback and overrides DATABASE_URL only when validated", () => {
  const envWithoutTestUrl: Record<string, string | undefined> = {
    DATABASE_URL: "postgresql://postgres:pw@localhost:5432/flowguard",
  };
  assert.throws(
    () => initTestDatabase(envWithoutTestUrl),
    new RegExp(TEST_DATABASE_ENV_VAR),
  );
  assert.equal(
    envWithoutTestUrl.DATABASE_URL,
    "postgresql://postgres:pw@localhost:5432/flowguard",
  );

  const validEnv: Record<string, string | undefined> = {
    DATABASE_URL: "postgresql://postgres:pw@localhost:5432/flowguard",
    FLOWGUARD_TEST_DATABASE_URL:
      "postgresql://postgres:pw@localhost:5432/flowguard_test",
  };
  const resolved = initTestDatabase(validEnv);
  assert.equal(
    resolved,
    "postgresql://postgres:pw@localhost:5432/flowguard_test",
  );
  assert.equal(validEnv.DATABASE_URL, resolved);
});

test("DB-backed test files fail fast when FLOWGUARD_TEST_DATABASE_URL is missing or targets main flowguard", () => {
  const highRiskSuites = [
    "test/home_api.test.ts",
    "test/discovery_api.test.ts",
    "test/favorites_api.test.ts",
    "test/reviews_api.test.ts",
    "test/support_api.test.ts",
    "test/access_context_api.test.ts",
    "test/queue_token_lifecycle_api.test.ts",
  ];

  const tsxBin = path.join(
    backendRoot,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "tsx.cmd" : "tsx",
  );

  for (const suite of highRiskSuites) {
    // Case 1: missing FLOWGUARD_TEST_DATABASE_URL with main DATABASE_URL set -> must fail fast.
    const envMissing = { ...process.env };
    delete envMissing.FLOWGUARD_TEST_DATABASE_URL;
    envMissing.DATABASE_URL = "postgresql://u:p@localhost:5432/flowguard";

    const missingRun = spawnSync(tsxBin, [suite], {
      cwd: backendRoot,
      env: envMissing,
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    assert.notEqual(
      missingRun.status,
      0,
      `${suite} must fail when FLOWGUARD_TEST_DATABASE_URL is unset`,
    );
    assert.match(
      `${missingRun.stderr}\n${missingRun.stdout}`,
      /FLOWGUARD_TEST_DATABASE_URL/,
    );

    // Case 2: FLOWGUARD_TEST_DATABASE_URL pointing at main flowguard -> must refuse before connecting.
    const envWrongDb = {
      ...envMissing,
      FLOWGUARD_TEST_DATABASE_URL: "postgresql://u:p@localhost:5432/flowguard",
    };
    const wrongDbRun = spawnSync(tsxBin, [suite], {
      cwd: backendRoot,
      env: envWrongDb,
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    assert.notEqual(
      wrongDbRun.status,
      0,
      `${suite} must fail when FLOWGUARD_TEST_DATABASE_URL points to flowguard`,
    );
    assert.match(
      `${wrongDbRun.stderr}\n${wrongDbRun.stdout}`,
      /flowguard_test/,
    );
  }
});

test("prisma7.config.ts requires DIRECT_URL for migrations without DATABASE_URL fallback, while allowing generate", () => {
  const envWithoutDirect = {
    ...process.env,
    DATABASE_URL: "postgresql://u:p@pooler.example.com:5432/flowguard",
  };
  delete envWithoutDirect.DIRECT_URL;

  const missingDirect = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "-e",
      "process.argv=['node','prisma','migrate','deploy'];import('./prisma7.config.ts')",
    ],
    {
      cwd: backendRoot,
      env: envWithoutDirect,
      encoding: "utf8",
    },
  );
  assert.notEqual(missingDirect.status, 0);
  assert.match(`${missingDirect.stderr}\n${missingDirect.stdout}`, /DIRECT_URL/);

  const generateWithoutDirect = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "-e",
      "process.argv=['node','prisma','generate'];import('./prisma7.config.ts').then((m)=>console.log(JSON.stringify(m.default.datasource??null)))",
    ],
    {
      cwd: backendRoot,
      env: envWithoutDirect,
      encoding: "utf8",
    },
  );
  assert.equal(generateWithoutDirect.status, 0, generateWithoutDirect.stderr);

  const directUrl = "postgresql://u:p@direct.example.com:5432/flowguard_prod";
  const withDirect = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "-e",
      "process.argv=['node','prisma','migrate','deploy'];import('./prisma7.config.ts').then((m)=>console.log(m.default.datasource?.url??''))",
    ],
    {
      cwd: backendRoot,
      env: { ...envWithoutDirect, DIRECT_URL: directUrl },
      encoding: "utf8",
    },
  );
  assert.equal(withDirect.status, 0, withDirect.stderr);
  assert.match(withDirect.stdout, /direct\.example\.com/);
});

test("validateRuntimeEnvironment uses DATABASE_URL at runtime and validates optional DIRECT_URL protocol", () => {
  const validRuntimeEnv = {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://u:p@pooler.example.com:5432/flowguard_prod?sslmode=require",
    JWT_SECRET: "r4nd0m-jwt-s3cr3t-with-high-entropY-value-1234",
    OTP_SECRET: "an0th3r-otp-s3cr3t-with-high-entropY-value-5678",
    JWT_EXPIRES_IN: "15m",
    REFRESH_TOKEN_EXPIRES_IN: "30d",
    OTP_EXPIRY: "5",
    OTP_TEST_MODE: "false",
    OTP_PROVIDER: "textplate",
    TEXTPLATE_API_TOKEN: "live-token",
    TEXTPLATE_OTP_TEMPLATE_ID: "live-tpl",
    TEXTPLATE_TRIAL_MAX_SENDS: "100",
    CORS_ORIGINS: "https://dashboard.flowguard.example",
  };

  // Runtime succeeds with DATABASE_URL alone.
  assert.doesNotThrow(() => validateRuntimeEnvironment(validRuntimeEnv));

  // Optional DIRECT_URL must use postgres/postgresql protocol when set.
  assert.throws(
    () =>
      validateRuntimeEnvironment({
        ...validRuntimeEnv,
        DIRECT_URL: "http://not-postgres.example.com/db",
      }),
    /DIRECT_URL/,
  );
});
