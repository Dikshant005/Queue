import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import cors from "cors";
import express from "express";
import { createCorsOptions } from "../src/app.js";
import {
  parseAllowedCorsOrigins,
  parseTrustProxySetting,
  validateRuntimeEnvironment,
  type AuthRateLimitConfig,
} from "../src/config/env_config.js";
import { createGracefulShutdown } from "../src/lib/graceful_shutdown.js";
import { apiErrorMiddleware } from "../src/middleware/api_error_middleware.js";
import { createAuthMiddleware } from "../src/middleware/auth_middleware.js";
import {
  createRateLimitMiddleware,
  ipKeyGenerator,
  normalizePhoneForRateLimit,
  phoneKeyGenerator,
} from "../src/middleware/rate_limit_middleware.js";
import { createSuperAdminMiddleware } from "../src/middleware/super_admin_middleware.js";
import { createAuthRoutes } from "../src/routes/auth_routes.js";
import { createHealthRouter } from "../src/routes/health_routes.js";
import {
  deliverOtpRequest,
  refreshAuthSession,
  revokeAuthSession,
  sendLoginOtp,
  sendSignupOtp,
  verifyCustomerOtp,
  type RefreshSessionRecord,
} from "../src/services/auth_service.js";
import { PlatformAdminRole } from "../generated/prisma/enums.js";
import { hashOtp, verifyOtpHash } from "../src/services/otp_service.js";
import { sendTextplateSms } from "../src/services/textplate_sms_provider.js";
import {
  generateAccessToken,
  generateSessionRefreshToken,
  hashRefreshToken,
  parseRefreshTokenSessionId,
} from "../src/utils/jwt_utils.js";

const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const TEST_SESSION_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_SESSION_ID = "33333333-3333-4333-8333-333333333333";

const withServer = async (
  app: express.Express,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
};

test("Task 1: rate limit keys normalize phones, hash identifiers, and reset after window expiry", () => {
  assert.equal(normalizePhoneForRateLimit("+91 98765-43210"), "9876543210");
  assert.equal(normalizePhoneForRateLimit("09876543210"), "9876543210");

  const keyA = phoneKeyGenerator({
    body: { phone: "+91 9876543210" },
  } as express.Request);
  const keyB = phoneKeyGenerator({
    body: { phone: "9876543210" },
  } as express.Request);

  assert.ok(keyA);
  assert.equal(keyA, keyB);
  assert.equal(keyA?.includes("9876543210"), false);

  let currentTime = 1_000_000;
  const limiter = createRateLimitMiddleware({
    name: "unit:test",
    windowMs: 60_000,
    maxRequests: 2,
    keyGenerator: phoneKeyGenerator,
    now: () => currentTime,
  });

  const invoke = (phone: string) => {
    let statusCode: number | undefined;
    let payload: unknown;
    const headers: Record<string, string> = {};
    let nextCalled = false;

    const req = { body: { phone } } as express.Request;
    const res = {
      setHeader(name: string, value: string) {
        headers[name] = value;
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(body: unknown) {
        payload = body;
        return this;
      },
    } as unknown as express.Response;

    limiter(req, res, () => {
      nextCalled = true;
    });

    return { nextCalled, statusCode, payload, headers };
  };

  assert.equal(invoke("9876543210").nextCalled, true);
  assert.equal(invoke("+919876543210").nextCalled, true);

  const blocked = invoke("9876543210");
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers["Retry-After"], "60");
  assert.deepEqual(blocked.payload, {
    status: "RATE_LIMIT_EXCEEDED",
    message: "Too many requests. Please try again later.",
    retryAfterSeconds: 60,
  });

  // Independent phone still passes.
  assert.equal(invoke("9876543211").nextCalled, true);

  // Advancing past window resets counter.
  currentTime += 60_001;
  assert.equal(invoke("9876543210").nextCalled, true);
});

test("Task 1: auth routes enforce trust proxy and IP-based limits safely", async () => {
  const config: AuthRateLimitConfig = {
    windowMs: 60_000,
    signupIpMax: 2,
    signupPhoneMax: 1,
    loginIpMax: 2,
    loginPhoneMax: 1,
    verifyIpMax: 2,
    verifyPhoneMax: 1,
    refreshIpMax: 2,
  };

  // Untrusted proxy must ignore spoofed X-Forwarded-For headers.
  const untrustedApp = express();
  untrustedApp.set("trust proxy", parseTrustProxySetting("false"));
  untrustedApp.use(express.json());
  untrustedApp.use("/api/v1/auth", createAuthRoutes(config));

  await withServer(untrustedApp, async (baseUrl) => {
    const r1 = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.1",
      },
      body: JSON.stringify({}), // triggers validation 400 after IP limiter
    });
    const r2 = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.2",
      },
      body: JSON.stringify({}),
    });
    const r3 = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.3",
      },
      body: JSON.stringify({}),
    });

    assert.equal(r1.status, 400);
    assert.equal(r2.status, 400);
    assert.equal(r3.status, 429);
    const body3 = (await r3.json()) as { status: string };
    assert.equal(body3.status, "RATE_LIMIT_EXCEEDED");
  });

  // Trusted 1-hop proxy separates client IPs from X-Forwarded-For.
  const trustedApp = express();
  trustedApp.set("trust proxy", parseTrustProxySetting("1"));
  trustedApp.use(express.json());
  trustedApp.use("/api/v1/auth", createAuthRoutes(config));

  await withServer(trustedApp, async (baseUrl) => {
    for (let i = 0; i < 2; i++) {
      const ok = await fetch(`${baseUrl}/api/v1/auth/otp/verify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "198.51.100.10",
        },
        body: JSON.stringify({}),
      });
      assert.equal(ok.status, 400);
    }

    const sameClientBlocked = await fetch(`${baseUrl}/api/v1/auth/otp/verify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "198.51.100.10",
      },
      body: JSON.stringify({}),
    });
    assert.equal(sameClientBlocked.status, 429);

    const differentClientAllowed = await fetch(
      `${baseUrl}/api/v1/auth/otp/verify`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "198.51.100.11",
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(differentClientAllowed.status, 400);
  });

  assert.equal(ipKeyGenerator({ ip: "198.51.100.10" } as express.Request), "ip:198.51.100.10");
});

test("Task 2: authMiddleware rejects inactive and suspended users even with a valid JWT", async () => {
  const prevSecret = process.env.JWT_SECRET;
  const prevExpires = process.env.JWT_EXPIRES_IN;
  process.env.JWT_SECRET = "unit-test-jwt-secret-with-at-least-32-bytes";
  process.env.JWT_EXPIRES_IN = "15m";

  try {
    const token = await generateAccessToken(TEST_USER_ID);
    let userStatus: string | null = "active";

    const app = express();
    app.get(
      "/protected",
      createAuthMiddleware({
        findUserStatus: async () =>
          userStatus === null ? null : { status: userStatus },
      }),
      (req, res) => {
        res.status(200).json({ userId: req.userId });
      },
    );

    await withServer(app, async (baseUrl) => {
      const activeResp = await fetch(`${baseUrl}/protected`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(activeResp.status, 200);

      userStatus = "suspended";
      const suspendedResp = await fetch(`${baseUrl}/protected`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(suspendedResp.status, 401);
      assert.deepEqual(await suspendedResp.json(), { status: "UNAUTHORIZED" });

      userStatus = "inactive";
      const inactiveResp = await fetch(`${baseUrl}/protected`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(inactiveResp.status, 401);

      userStatus = null;
      const missingResp = await fetch(`${baseUrl}/protected`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(missingResp.status, 401);
    });
  } finally {
    process.env.JWT_SECRET = prevSecret;
    process.env.JWT_EXPIRES_IN = prevExpires;
  }
});

test("Task 3: refresh token rotation detects replay, revokes only compromised session, and rejects inactive users", async () => {
  const prevRefresh = process.env.REFRESH_TOKEN_EXPIRES_IN;
  process.env.REFRESH_TOKEN_EXPIRES_IN = "30d";

  try {
    const token1 = generateSessionRefreshToken(TEST_SESSION_ID);
    const otherToken = generateSessionRefreshToken(OTHER_SESSION_ID);
    assert.equal(parseRefreshTokenSessionId(token1), TEST_SESSION_ID);
    assert.equal(parseRefreshTokenSessionId("legacy-without-uuid-prefix"), null);

    const sessions = new Map<string, RefreshSessionRecord>([
      [
        TEST_SESSION_ID,
        {
          id: TEST_SESSION_ID,
          userId: TEST_USER_ID,
          refreshTokenHash: hashRefreshToken(token1),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          revokedAt: null,
          user: { status: "active" },
        },
      ],
      [
        OTHER_SESSION_ID,
        {
          id: OTHER_SESSION_ID,
          userId: TEST_USER_ID,
          refreshTokenHash: hashRefreshToken(otherToken),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          revokedAt: null,
          user: { status: "active" },
        },
      ],
    ]);

    const runMockTx: Parameters<typeof refreshAuthSession>[1] = {
      generateAccessToken: async () => "mock-access-token",
      runTransaction: async (fn) =>
        fn({
          findById: async (id) => {
            const s = sessions.get(id);
            return s ? { ...s } : null;
          },
          findByTokenHash: async (hash) => {
            for (const s of sessions.values()) {
              if (s.refreshTokenHash === hash) return { ...s };
            }
            return null;
          },
          revokeById: async (id, revokedAt) => {
            const s = sessions.get(id);
            if (s && !s.revokedAt) {
              s.revokedAt = revokedAt;
            }
          },
          rotate: async ({ id, expectedHash, nextHash, rotatedAt, nextExpiresAt }) => {
            const s = sessions.get(id);
            if (
              !s ||
              s.revokedAt ||
              s.refreshTokenHash !== expectedHash ||
              s.expiresAt <= rotatedAt
            ) {
              return 0;
            }
            s.refreshTokenHash = nextHash;
            s.expiresAt = nextExpiresAt;
            return 1;
          },
        }),
    };

    // Normal rotation
    const rotated = await refreshAuthSession(token1, runMockTx);
    assert.equal(rotated.status, "SESSION_REFRESHED");
    if (rotated.status !== "SESSION_REFRESHED") {
      throw new Error("Expected SESSION_REFRESHED");
    }
    assert.equal(parseRefreshTokenSessionId(rotated.refreshToken), TEST_SESSION_ID);

    // Replay old rotated token1 -> detected and compromised session revoked, unrelated session preserved.
    const replay = await refreshAuthSession(token1, runMockTx);
    assert.equal(replay.status, "REFRESH_TOKEN_REUSED");
    assert.ok(sessions.get(TEST_SESSION_ID)?.revokedAt instanceof Date);
    assert.equal(sessions.get(OTHER_SESSION_ID)?.revokedAt, null);

    // Presenting rotated token2 after session revocation now returns SESSION_REVOKED.
    const postRevoke = await refreshAuthSession(rotated.refreshToken, runMockTx);
    assert.equal(postRevoke.status, "SESSION_REVOKED");

    // Suspended user on unrelated session gets SESSION_REVOKED and session is revoked.
    const otherSession = sessions.get(OTHER_SESSION_ID)!;
    otherSession.user = { status: "suspended" };
    const inactiveRefresh = await refreshAuthSession(otherToken, runMockTx);
    assert.equal(inactiveRefresh.status, "SESSION_REVOKED");
    assert.ok(otherSession.revokedAt instanceof Date);
  } finally {
    process.env.REFRESH_TOKEN_EXPIRES_IN = prevRefresh;
  }
});

test("Task 4: OTP constant-time verification, quota refund, config check, cooldown, and failed resend preservation", async () => {
  const prevOtpSecret = process.env.OTP_SECRET;
  const prevOtpExpiry = process.env.OTP_EXPIRY;
  process.env.OTP_SECRET = "unit-test-otp-secret-with-at-least-32-bytes";
  process.env.OTP_EXPIRY = "5";

  try {
    const hashed = hashOtp("123456");
    assert.equal(verifyOtpHash("123456", hashed), true);
    assert.equal(verifyOtpHash("654321", hashed), false);
    assert.equal(verifyOtpHash("123456", "short"), false);

    // Config validated BEFORE quota reservation; failure marks OTP request as "failed".
    let reservedCalls = 0;
    let refundedCalls = 0;
    const deliveryStatuses: Array<"sent" | "failed"> = [];

    const missingConfigResult = await deliverOtpRequest(
      "9876543210",
      "123456",
      {
        status: "OTP_SENT",
        requestId: "req-1",
        expiresAt: new Date(Date.now() + 300_000),
      },
      false,
      {
        getTextplateConfiguration: () => {
          throw new Error("Missing TEXTPLATE_API_TOKEN");
        },
        reserveTextplateTrialSend: async () => {
          reservedCalls++;
          return true;
        },
        refundTextplateTrialSend: async () => {
          refundedCalls++;
        },
        updateOtpDeliveryStatus: async (_id, status) => {
          deliveryStatuses.push(status);
        },
      },
    );
    assert.deepEqual(missingConfigResult, { status: "SMS_DELIVERY_FAILED" });
    assert.equal(reservedCalls, 0);
    assert.deepEqual(deliveryStatuses, ["failed"]);

    // Provider send error refunds reserved quota and marks OTP request as "failed".
    deliveryStatuses.length = 0;
    const deliveryErrorResult = await deliverOtpRequest(
      "9876543210",
      "123456",
      {
        status: "OTP_SENT",
        requestId: "req-2",
        expiresAt: new Date(Date.now() + 300_000),
      },
      false,
      {
        getTextplateConfiguration: () => ({
          apiToken: "token",
          templateId: "template",
        }),
        reserveTextplateTrialSend: async () => {
          reservedCalls++;
          return true;
        },
        refundTextplateTrialSend: async () => {
          refundedCalls++;
        },
        sendTextplateSms: async () => {
          throw new Error("Upstream timeout");
        },
        updateOtpDeliveryStatus: async (_id, status) => {
          deliveryStatuses.push(status);
        },
      },
    );
    assert.deepEqual(deliveryErrorResult, { status: "SMS_DELIVERY_FAILED" });
    assert.equal(reservedCalls, 1);
    assert.equal(refundedCalls, 1);
    assert.deepEqual(deliveryStatuses, ["failed"]);

    // sendTextplateSms rejects HTTP 500 response safely.
    process.env.OTP_PROVIDER = "textplate";
    process.env.TEXTPLATE_API_TOKEN = "token";
    process.env.TEXTPLATE_OTP_TEMPLATE_ID = "tpl";
    await assert.rejects(
      () =>
        sendTextplateSms("9876543210", "123456", async () => {
          return new Response(null, { status: 502 });
        }),
      /HTTP 502/,
    );

    // Cooldown & inactive user checks in sendLoginOtp / sendSignupOtp & latest-sent verification
    const now = new Date("2026-01-01T00:00:10.000Z");
    const sentCreatedAt = new Date("2026-01-01T00:00:00.000Z");
    const sentExpiresAt = new Date("2026-01-01T00:05:00.000Z");
    const validSentOtpHash = hashOtp("654321");

    const buildTx = (userStatus: string | null) => ({
      lockOtpRequestsForPhone: async () => {},
      getLatestSentOtpRequest: async () => ({
        id: "otp-sent-1",
        phone: "9876543210",
        otpHash: validSentOtpHash,
        purpose: "login",
        fullName: null,
        deliveryStatus: "sent",
        attempts: 0,
        isVerified: false,
        expiresAt: sentExpiresAt,
        createdAt: sentCreatedAt,
      }),
      storeOtpRequest: async () => ({
        id: "otp-2",
        expiresAt: sentExpiresAt,
      }),
      findUserByPhone: async () =>
        userStatus === null
          ? null
          : {
              id: TEST_USER_ID,
              fullName: "Test User",
              phone: "9876543210",
              status: userStatus,
            },
      createUser: async ({ fullName, phone }: { fullName: string; phone: string }) => ({
        id: TEST_USER_ID,
        fullName,
        phone,
      }),
      incrementOtpAttempts: async () => 1,
      consumeOtpRequest: async () => 1,
      createAuthSession: async () => `${TEST_SESSION_ID}.secret`,
    });

    const cooldownLogin = await sendLoginOtp("9876543210", {
      runTransaction: (fn) => fn(buildTx("active")),
      getOtpResendCooldownMs: () => 30_000,
      now: () => now,
    });
    assert.deepEqual(cooldownLogin, {
      status: "OTP_RESEND_COOLDOWN",
      retryAfterSeconds: 20,
    });

    const cooldownSignup = await sendSignupOtp("New User", "9876543210", {
      runTransaction: (fn) => fn(buildTx(null)),
      getOtpResendCooldownMs: () => 30_000,
      now: () => now,
    });
    assert.deepEqual(cooldownSignup, {
      status: "OTP_RESEND_COOLDOWN",
      retryAfterSeconds: 20,
    });

    const inactiveLogin = await sendLoginOtp("9876543210", {
      runTransaction: (fn) => fn(buildTx("suspended")),
      getOtpResendCooldownMs: () => 30_000,
      now: () => now,
    });
    assert.deepEqual(inactiveLogin, { status: "ACCOUNT_INACTIVE" });

    // Inactive user cannot verify OTP.
    const inactiveVerify = await verifyCustomerOtp("9876543210", "654321", {
      runTransaction: (fn) => fn(buildTx("suspended")),
      now: () => now,
    });
    assert.deepEqual(inactiveVerify, { status: "ACCOUNT_INACTIVE" });

    // Active user verifies against earlier "sent" OTP even if a subsequent resend failed.
    process.env.JWT_SECRET = "unit-test-jwt-secret-with-at-least-32-bytes";
    process.env.JWT_EXPIRES_IN = "15m";
    const activeVerify = await verifyCustomerOtp("9876543210", "654321", {
      runTransaction: (fn) => fn(buildTx("active")),
      generateAccessToken: async () => "jwt-token",
      now: () => now,
    });
    assert.equal(activeVerify.status, "AUTHENTICATED");
  } finally {
    process.env.OTP_SECRET = prevOtpSecret;
    process.env.OTP_EXPIRY = prevOtpExpiry;
    delete process.env.OTP_PROVIDER;
    delete process.env.TEXTPLATE_API_TOKEN;
    delete process.env.TEXTPLATE_OTP_TEMPLATE_ID;
    delete process.env.JWT_SECRET;
    delete process.env.JWT_EXPIRES_IN;
  }
});

test("Task 5: CORS allowlist, malformed JSON handling, and startup environment validation", async () => {
  assert.throws(
    () =>
      parseAllowedCorsOrigins({
        NODE_ENV: "production",
        CORS_ORIGINS: "*",
      }),
    /wildcard/,
  );

  assert.throws(
    () =>
      validateRuntimeEnvironment({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://user:pass@db.example.com:5432/flowguard",
        JWT_SECRET: "short",
        OTP_SECRET: "another-secret-at-least-32-characters-long",
        JWT_EXPIRES_IN: "15m",
        REFRESH_TOKEN_EXPIRES_IN: "30d",
        OTP_EXPIRY: "5",
        OTP_PROVIDER: "textplate",
        TEXTPLATE_API_TOKEN: "token",
        TEXTPLATE_OTP_TEMPLATE_ID: "tpl",
        TEXTPLATE_TRIAL_MAX_SENDS: "20",
        CORS_ORIGINS: "https://dashboard.flowguard.example",
      }),
    /JWT_SECRET/,
  );

  assert.throws(
    () =>
      validateRuntimeEnvironment({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://user:pass@db.example.com:5432/flowguard",
        JWT_SECRET: "jwt-secret-with-at-least-32-characters-here",
        OTP_SECRET: "otp-secret-with-at-least-32-characters-here",
        JWT_EXPIRES_IN: "15m",
        REFRESH_TOKEN_EXPIRES_IN: "30d",
        OTP_EXPIRY: "5",
        OTP_TEST_MODE: "true",
        OTP_PROVIDER: "textplate",
        TEXTPLATE_API_TOKEN: "token",
        TEXTPLATE_OTP_TEMPLATE_ID: "tpl",
        TEXTPLATE_TRIAL_MAX_SENDS: "20",
        CORS_ORIGINS: "https://dashboard.flowguard.example",
      }),
    /OTP_TEST_MODE/,
  );

  assert.doesNotThrow(() =>
    validateRuntimeEnvironment({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@db.example.com:5432/flowguard",
      JWT_SECRET: "jwt-secret-with-at-least-32-characters-here",
      OTP_SECRET: "otp-secret-with-at-least-32-characters-here",
      JWT_EXPIRES_IN: "15m",
      REFRESH_TOKEN_EXPIRES_IN: "30d",
      OTP_EXPIRY: "5",
      OTP_TEST_MODE: "false",
      OTP_PROVIDER: "textplate",
      TEXTPLATE_API_TOKEN: "token",
      TEXTPLATE_OTP_TEMPLATE_ID: "tpl",
      TEXTPLATE_TRIAL_MAX_SENDS: "20",
      CORS_ORIGINS: "https://dashboard.flowguard.example",
      TRUST_PROXY: "1",
    }),
  );

  const corsOptions = createCorsOptions({
    NODE_ENV: "production",
    CORS_ORIGINS: "https://dashboard.flowguard.example",
  });
  assert.equal(corsOptions.credentials, false);

  const testApp = express();
  testApp.use(cors(corsOptions));
  testApp.use(express.json());
  testApp.post("/echo", (req, res) => {
    res.status(200).json({ ok: true, body: req.body });
  });
  testApp.use(apiErrorMiddleware);

  await withServer(testApp, async (baseUrl) => {
    const allowedOriginResp = await fetch(`${baseUrl}/echo`, {
      method: "POST",
      headers: {
        Origin: "https://dashboard.flowguard.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ hello: "world" }),
    });
    assert.equal(
      allowedOriginResp.headers.get("access-control-allow-origin"),
      "https://dashboard.flowguard.example",
    );
    assert.equal(
      allowedOriginResp.headers.get("access-control-allow-credentials"),
      null,
    );

    const blockedOriginResp = await fetch(`${baseUrl}/echo`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ hello: "world" }),
    });
    assert.equal(
      blockedOriginResp.headers.get("access-control-allow-origin"),
      null,
    );

    const badJsonResp = await fetch(`${baseUrl}/echo`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: "{bad-json",
    });
    assert.equal(badJsonResp.status, 400);
    assert.deepEqual(await badJsonResp.json(), { status: "INVALID_JSON" });
  });
});

test("Task 1 (Concurrency & Isolation): simultaneous refresh race returns 409 conflict without revoking session, and logout/failures preserve other sessions", async () => {
  const prevRefresh = process.env.REFRESH_TOKEN_EXPIRES_IN;
  process.env.REFRESH_TOKEN_EXPIRES_IN = "30d";

  try {
    const tokenA1 = generateSessionRefreshToken(TEST_SESSION_ID);
    const tokenB1 = generateSessionRefreshToken(OTHER_SESSION_ID);
    const sessions = new Map<string, RefreshSessionRecord>([
      [
        TEST_SESSION_ID,
        {
          id: TEST_SESSION_ID,
          userId: TEST_USER_ID,
          refreshTokenHash: hashRefreshToken(tokenA1),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          revokedAt: null,
          user: { status: "active" },
        },
      ],
      [
        OTHER_SESSION_ID,
        {
          id: OTHER_SESSION_ID,
          userId: TEST_USER_ID,
          refreshTokenHash: hashRefreshToken(tokenB1),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          revokedAt: null,
          user: { status: "active" },
        },
      ],
    ]);

    // Synchronize two concurrent callers so both complete findById before either calls rotate() (PostgreSQL READ COMMITTED race).
    let arrivedAtReadBarrier = 0;
    let releaseReadBarrier: (() => void) | undefined;
    const readBarrier = new Promise<void>((resolve) => {
      releaseReadBarrier = resolve;
    });

    const concurrentDeps: Parameters<typeof refreshAuthSession>[1] = {
      generateAccessToken: async () => "mock-access",
      runTransaction: async (fn) =>
        fn({
          findById: async (id) => {
            const snapshot = sessions.get(id);
            arrivedAtReadBarrier++;
            if (arrivedAtReadBarrier === 2) {
              releaseReadBarrier?.();
            } else {
              await readBarrier;
            }
            return snapshot ? { ...snapshot } : null;
          },
          findByTokenHash: async () => null,
          revokeById: async (id, revokedAt) => {
            const s = sessions.get(id);
            if (s && !s.revokedAt) s.revokedAt = revokedAt;
          },
          rotate: async ({ id, expectedHash, nextHash, rotatedAt, nextExpiresAt }) => {
            const s = sessions.get(id);
            if (
              !s ||
              s.revokedAt ||
              s.refreshTokenHash !== expectedHash ||
              s.expiresAt <= rotatedAt
            ) {
              return 0;
            }
            s.refreshTokenHash = nextHash;
            s.expiresAt = nextExpiresAt;
            return 1;
          },
        }),
    };

    const [r1, r2] = await Promise.all([
      refreshAuthSession(tokenA1, concurrentDeps),
      refreshAuthSession(tokenA1, concurrentDeps),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [
      "SESSION_REFRESHED",
      "SESSION_ROTATION_CONFLICT",
    ]);
    assert.equal(sessions.get(TEST_SESSION_ID)?.revokedAt, null);
    assert.equal(sessions.get(OTHER_SESSION_ID)?.revokedAt, null);

    const winner = r1.status === "SESSION_REFRESHED" ? r1 : r2;
    if (winner.status !== "SESSION_REFRESHED") {
      throw new Error("Expected one concurrent refresh winner");
    }

    // Subsequent sequential refresh with winner token succeeds; old session A cannot touch session B.
    const sequentialDeps: Parameters<typeof refreshAuthSession>[1] = {
      generateAccessToken: async () => "mock-access-2",
      runTransaction: async (fn) =>
        fn({
          findById: async (id) => {
            const s = sessions.get(id);
            return s ? { ...s } : null;
          },
          findByTokenHash: async () => null,
          revokeById: async (id, revokedAt) => {
            const s = sessions.get(id);
            if (s && !s.revokedAt) s.revokedAt = revokedAt;
          },
          rotate: async ({ id, expectedHash, nextHash, rotatedAt, nextExpiresAt }) => {
            const s = sessions.get(id);
            if (
              !s ||
              s.revokedAt ||
              s.refreshTokenHash !== expectedHash ||
              s.expiresAt <= rotatedAt
            ) {
              return 0;
            }
            s.refreshTokenHash = nextHash;
            s.expiresAt = nextExpiresAt;
            return 1;
          },
        }),
    };

    const rotatedAgain = await refreshAuthSession(
      winner.refreshToken,
      sequentialDeps,
    );
    assert.equal(rotatedAgain.status, "SESSION_REFRESHED");
    if (rotatedAgain.status !== "SESSION_REFRESHED") {
      throw new Error("Expected SESSION_REFRESHED");
    }

    // Logout revokes only the matching session and leaves session B intact.
    const logoutClient = {
      authSession: {
        updateMany: async ({
          where,
          data,
        }: {
          where: { refreshTokenHash: string; revokedAt: null };
          data: { revokedAt: Date };
        }) => {
          let count = 0;
          for (const s of sessions.values()) {
            if (
              s.refreshTokenHash === where.refreshTokenHash &&
              s.revokedAt === null
            ) {
              s.revokedAt = data.revokedAt;
              count++;
            }
          }
          return { count };
        },
      },
    } as unknown as Parameters<typeof revokeAuthSession>[1];

    const revoked = await revokeAuthSession(
      rotatedAgain.refreshToken,
      logoutClient,
    );
    assert.equal(revoked, true);
    assert.ok(sessions.get(TEST_SESSION_ID)?.revokedAt instanceof Date);
    assert.equal(sessions.get(OTHER_SESSION_ID)?.revokedAt, null);

    // Failed refresh of unknown token does not affect session B.
    const unknownRefresh = await refreshAuthSession(
      generateSessionRefreshToken("44444444-4444-4444-8444-444444444444"),
      sequentialDeps,
    );
    assert.equal(unknownRefresh.status, "SESSION_NOT_FOUND");
    const sessionBStillValid = await refreshAuthSession(tokenB1, sequentialDeps);
    assert.equal(sessionBStillValid.status, "SESSION_REFRESHED");
  } finally {
    process.env.REFRESH_TOKEN_EXPIRES_IN = prevRefresh;
  }
});

test("Task 3 (Concurrency): simultaneous OTP sends respect cooldown/quota and concurrent verify consumes OTP once", async () => {
  const prevOtpSecret = process.env.OTP_SECRET;
  const prevOtpExpiry = process.env.OTP_EXPIRY;
  const prevRefresh = process.env.REFRESH_TOKEN_EXPIRES_IN;
  const prevJwt = process.env.JWT_SECRET;
  const prevJwtExp = process.env.JWT_EXPIRES_IN;
  process.env.OTP_SECRET = "unit-test-otp-secret-with-at-least-32-bytes";
  process.env.OTP_EXPIRY = "5";
  process.env.REFRESH_TOKEN_EXPIRES_IN = "30d";
  process.env.JWT_SECRET = "unit-test-jwt-secret-with-at-least-32-bytes";
  process.env.JWT_EXPIRES_IN = "15m";

  try {
    // 1. Atomic trial quota reservation under concurrency (max 1 send).
    let reservedSends = 0;
    const maxTrialSends = 1;
    let smsDelivered = 0;
    const deliveryStates = new Map<string, string>();

    const concurrentDeliver = (id: string, shouldFailSms = false) =>
      deliverOtpRequest(
        "9876543210",
        "123456",
        {
          status: "OTP_SENT",
          requestId: id,
          expiresAt: new Date(Date.now() + 300_000),
        },
        false,
        {
          getTextplateConfiguration: () => ({
            apiToken: "token",
            templateId: "tpl",
          }),
          reserveTextplateTrialSend: async () => {
            if (reservedSends < maxTrialSends) {
              reservedSends++;
              return true;
            }
            return false;
          },
          refundTextplateTrialSend: async () => {
            reservedSends = Math.max(reservedSends - 1, 0);
          },
          sendTextplateSms: async () => {
            if (shouldFailSms) throw new Error("Provider 500");
            smsDelivered++;
          },
          updateOtpDeliveryStatus: async (reqId, status) => {
            deliveryStates.set(reqId, status);
          },
        },
      );

    const quotaRace = await Promise.all([
      concurrentDeliver("req-a"),
      concurrentDeliver("req-b"),
      concurrentDeliver("req-c"),
    ]);
    assert.equal(
      quotaRace.filter((r) => r.status === "OTP_SENT").length,
      1,
    );
    assert.equal(
      quotaRace.filter((r) => r.status === "SMS_QUOTA_EXHAUSTED").length,
      2,
    );
    assert.equal(reservedSends, 1);
    assert.equal(smsDelivered, 1);

    // 2. Simultaneous sendLoginOtp serialized via advisory lock + pending/sent cooldown check.
    const otpRecords: Array<{
      id: string;
      phone: string;
      otpHash: string;
      purpose: string;
      fullName: string | null;
      deliveryStatus: "pending" | "sent" | "failed";
      attempts: number;
      isVerified: boolean;
      expiresAt: Date;
      createdAt: Date;
    }> = [];

    let lockQueue = Promise.resolve();
    const withAdvisoryPhoneLock = async <T>(
      fn: () => Promise<T>,
    ): Promise<T> => {
      const previous = lockQueue;
      let release!: () => void;
      lockQueue = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await fn();
      } finally {
        release();
      }
    };

    const now = new Date("2026-01-01T00:00:00.000Z");
    const runSerializedOtpTx = <T>(
      fn: Parameters<
        NonNullable<Parameters<typeof sendLoginOtp>[1]>["runTransaction"] & {}
      >[0],
    ): Promise<T> =>
      withAdvisoryPhoneLock(() =>
        fn({
          lockOtpRequestsForPhone: async () => {},
          getLatestSentOtpRequest: async (phone) =>
            [...otpRecords]
              .reverse()
              .find((r) => r.phone === phone && r.deliveryStatus === "sent") ??
            null,
          getLatestActiveOtpForCooldown: async (phone) =>
            [...otpRecords]
              .reverse()
              .find(
                (r) =>
                  r.phone === phone &&
                  (r.deliveryStatus === "pending" ||
                    r.deliveryStatus === "sent"),
              ) ?? null,
          storeOtpRequest: async (phone, otp, purpose, fullName) => {
            const row = {
              id: `otp-${otpRecords.length + 1}`,
              phone,
              otpHash: hashOtp(otp),
              purpose,
              fullName,
              deliveryStatus: "pending" as const,
              attempts: 0,
              isVerified: false,
              expiresAt: new Date(now.getTime() + 300_000),
              createdAt: now,
            };
            otpRecords.push(row);
            return {
              id: row.id,
              purpose: row.purpose,
              deliveryStatus: row.deliveryStatus,
              expiresAt: row.expiresAt,
            };
          },
          findUserByPhone: async (phone) => ({
            id: TEST_USER_ID,
            fullName: "Concurrent User",
            phone,
            status: "active",
          }),
          createUser: async ({ fullName, phone }) => ({
            id: TEST_USER_ID,
            fullName,
            phone,
          }),
          incrementOtpAttempts: async ({ id }) => {
            const target = otpRecords.find((r) => r.id === id);
            if (!target || target.isVerified) return 0;
            target.attempts++;
            return 1;
          },
          consumeOtpRequest: async ({ id, phone, verifiedAt }) => {
            const target = otpRecords.find(
              (r) =>
                r.id === id &&
                r.phone === phone &&
                !r.isVerified &&
                r.attempts < 5 &&
                r.expiresAt > verifiedAt,
            );
            if (!target) return 0;
            target.isVerified = true;
            return 1;
          },
          createAuthSession: async () => `${TEST_SESSION_ID}.secret`,
        }),
      );

    let capturedOtp = "111111";
    const sendDeps: Parameters<typeof sendLoginOtp>[1] = {
      runTransaction: runSerializedOtpTx,
      getOtpResendCooldownMs: () => 30_000,
      now: () => now,
      deliverOtpRequest: async (_phone, otp, request) => {
        capturedOtp = otp;
        const rec = otpRecords.find((r) => r.id === request.requestId)!;
        rec.deliveryStatus = "sent";
        return request;
      },
    };

    const [send1, send2] = await Promise.all([
      sendLoginOtp("9876543210", sendDeps),
      sendLoginOtp("9876543210", sendDeps),
    ]);
    assert.deepEqual(
      [send1.status, send2.status].sort(),
      ["OTP_RESEND_COOLDOWN", "OTP_SENT"],
    );

    // 3. Concurrent verifyCustomerOtp with valid OTP consumes exactly once.
    const [verify1, verify2] = await Promise.all([
      verifyCustomerOtp("9876543210", capturedOtp, {
        runTransaction: runSerializedOtpTx,
        generateAccessToken: async () => "jwt-once",
        now: () => new Date(now.getTime() + 1_000),
      }),
      verifyCustomerOtp("9876543210", capturedOtp, {
        runTransaction: runSerializedOtpTx,
        generateAccessToken: async () => "jwt-once",
        now: () => new Date(now.getTime() + 1_000),
      }),
    ]);
    assert.deepEqual(
      [verify1.status, verify2.status].sort(),
      ["AUTHENTICATED", "OTP_ALREADY_USED"],
    );

    // 4. Expired OTP cannot be verified.
    otpRecords.push({
      id: "otp-expired",
      phone: "9876543210",
      otpHash: hashOtp("999999"),
      purpose: "login",
      fullName: null,
      deliveryStatus: "sent",
      attempts: 0,
      isVerified: false,
      expiresAt: new Date(now.getTime() - 1_000),
      createdAt: new Date(now.getTime() - 301_000),
    });
    const expiredResult = await verifyCustomerOtp("9876543210", "999999", {
      runTransaction: runSerializedOtpTx,
      now: () => now,
    });
    assert.deepEqual(expiredResult, { status: "OTP_EXPIRED" });
  } finally {
    process.env.OTP_SECRET = prevOtpSecret;
    process.env.OTP_EXPIRY = prevOtpExpiry;
    process.env.REFRESH_TOKEN_EXPIRES_IN = prevRefresh;
    process.env.JWT_SECRET = prevJwt;
    process.env.JWT_EXPIRES_IN = prevJwtExp;
  }
});

test("Task 4 & 5: invalid phone hits IP limit across independent limiters, and super-admin route enforces active user + admin check", async () => {
  const prevSecret = process.env.JWT_SECRET;
  const prevExpires = process.env.JWT_EXPIRES_IN;
  process.env.JWT_SECRET = "unit-test-jwt-secret-with-at-least-32-bytes";
  process.env.JWT_EXPIRES_IN = "15m";

  try {
    const config: AuthRateLimitConfig = {
      windowMs: 60_000,
      signupIpMax: 1,
      signupPhoneMax: 5,
      loginIpMax: 2,
      loginPhoneMax: 5,
      verifyIpMax: 2,
      verifyPhoneMax: 5,
      refreshIpMax: 5,
    };

    const app = express();
    app.use(express.json());
    app.use("/api/v1/auth", createAuthRoutes(config));

    let userStatus = "active";
    let isSuperAdmin = true;
    app.use(
      "/api/v1/admin",
      createAuthMiddleware({
        findUserStatus: async () => ({ status: userStatus }),
      }),
      createSuperAdminMiddleware(async (userId) =>
        isSuperAdmin
          ? {
              status: "AUTHORIZED",
              admin: {
                id: "admin-1",
                userId,
                role: PlatformAdminRole.SUPER_ADMIN,
              },
            }
          : { status: "SUPER_ADMIN_REQUIRED" },
      ),
    );
    app.get("/api/v1/admin/ping", (req, res) => {
      res.status(200).json({ admin: req.platformAdmin?.role });
    });

    const token = await generateAccessToken(TEST_USER_ID);

    await withServer(app, async (baseUrl) => {
      // Invalid phone hits validation 400 first, then IP limit 429 on signup endpoint.
      const s1 = await fetch(`${baseUrl}/api/v1/auth/signup/otp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: "A", phone: "bad" }),
      });
      const s2 = await fetch(`${baseUrl}/api/v1/auth/signup/otp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: "A", phone: "bad" }),
      });
      assert.equal(s1.status, 400);
      assert.equal(s2.status, 429);

      // Independent login IP limiter in the same process is unaffected by signup exhaustion.
      const l1 = await fetch(`${baseUrl}/api/v1/auth/login/otp/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: "bad" }),
      });
      assert.equal(l1.status, 400);

      // Active super-admin passes; revoked super-admin gets 403; suspended user gets 401 before superAdminMiddleware.
      const okAdmin = await fetch(`${baseUrl}/api/v1/admin/ping`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(okAdmin.status, 200);

      isSuperAdmin = false;
      const nonAdmin = await fetch(`${baseUrl}/api/v1/admin/ping`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(nonAdmin.status, 403);

      isSuperAdmin = true;
      userStatus = "suspended";
      const suspendedAdmin = await fetch(`${baseUrl}/api/v1/admin/ping`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(suspendedAdmin.status, 401);
    });
  } finally {
    process.env.JWT_SECRET = prevSecret;
    process.env.JWT_EXPIRES_IN = prevExpires;
  }
});

test("Part 23: liveness stays independent of DB while readiness reports DB state and shutdown safely", async () => {
  let dbReady = true;
  let dbThrows = false;
  let shuttingDown = false;

  const healthApp = express();
  healthApp.use(
    createHealthRouter({
      isShuttingDown: () => shuttingDown,
      readinessTimeoutMs: 50,
      checkDatabaseReady: async () => {
        if (dbThrows) {
          throw new Error("postgresql://secret:pw@db.internal:5432/prod");
        }
        return dbReady;
      },
    }),
  );

  await withServer(healthApp, async (baseUrl) => {
    const liveOk = await fetch(`${baseUrl}/health/live`);
    assert.equal(liveOk.status, 200);
    assert.equal(((await liveOk.json()) as { status: string }).status, "ok");

    const readyOk = await fetch(`${baseUrl}/health/ready`);
    assert.equal(readyOk.status, 200);
    assert.deepEqual(await readyOk.json(), {
      status: "ready",
      checks: { database: "connected" },
    });

    // When DB throws, liveness remains 200 while readiness returns 503 without leaking URLs/secrets.
    dbThrows = true;
    const liveDuringDbOutage = await fetch(`${baseUrl}/health/live`);
    assert.equal(liveDuringDbOutage.status, 200);

    const readyDegraded = await fetch(`${baseUrl}/health/ready`);
    assert.equal(readyDegraded.status, 503);
    const degradedText = await readyDegraded.text();
    assert.equal(degradedText.includes("secret"), false);
    assert.equal(degradedText.includes("db.internal"), false);
    assert.deepEqual(JSON.parse(degradedText), {
      status: "degraded",
      checks: { database: "disconnected" },
    });

    // When shutting down, readiness returns 503 shutting_down.
    shuttingDown = true;
    dbThrows = false;
    const readyShutdown = await fetch(`${baseUrl}/health/ready`);
    assert.equal(readyShutdown.status, 503);
    assert.deepEqual(await readyShutdown.json(), {
      status: "shutting_down",
      checks: { database: "disconnected" },
    });
  });
});

test("Part 23: graceful shutdown deduplicates signals, drains within timeout, stops workers, and closes DB", async () => {
  let shutdownState = false;
  let workersStopped = 0;
  let dbDisconnected = 0;
  let idleClosed = 0;
  let allClosed = 0;
  let exitCode: number | undefined;

  const logs: string[] = [];
  const shutdown = createGracefulShutdown({
    server: {
      close: () => {
        // Never invoke callback to exercise bounded drain timeout
        return undefined as unknown as http.Server;
      },
      closeIdleConnections: () => {
        idleClosed++;
      },
      closeAllConnections: () => {
        allClosed++;
      },
    },
    shutdownTimeoutMs: 25,
    setShuttingDown: (value) => {
      shutdownState = value;
    },
    stopWorkers: async () => {
      workersStopped++;
    },
    disconnectDatabase: async () => {
      dbDisconnected++;
    },
    exit: (code) => {
      exitCode = code;
    },
    logger: {
      info: (msg) => logs.push(msg),
      error: (msg) => logs.push(msg),
    },
  });

  await Promise.all([shutdown("SIGTERM"), shutdown("SIGINT")]);
  assert.equal(shutdownState, true);
  assert.equal(idleClosed, 1);
  assert.equal(allClosed, 1);
  assert.equal(workersStopped, 1);
  assert.equal(dbDisconnected, 1);
  assert.equal(exitCode, 0);
});

test("Part 23: validateRuntimeEnvironment rejects placeholder secrets, identical secrets, and non-postgres DATABASE_URL", () => {
  const baseProdEnv = {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://app:pass@db.example.com:5432/flowguard_prod?sslmode=require",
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
    TRUST_PROXY: "1",
  };

  assert.doesNotThrow(() => validateRuntimeEnvironment(baseProdEnv));

  assert.throws(
    () =>
      validateRuntimeEnvironment({
        ...baseProdEnv,
        JWT_SECRET: "changeme-placeholder-jwt-secret-value-12345",
      }),
    /placeholder/i,
  );

  assert.throws(
    () =>
      validateRuntimeEnvironment({
        ...baseProdEnv,
        OTP_SECRET: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      }),
    /entropy/i,
  );

  assert.throws(
    () =>
      validateRuntimeEnvironment({
        ...baseProdEnv,
        OTP_SECRET: baseProdEnv.JWT_SECRET,
      }),
    /distinct/,
  );

  assert.throws(
    () =>
      validateRuntimeEnvironment({
        ...baseProdEnv,
        DATABASE_URL: "http://not-postgres.example.com/db",
      }),
    /postgresql/,
  );
});
