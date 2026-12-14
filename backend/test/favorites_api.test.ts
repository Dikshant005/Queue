import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { initTestDatabase } from "./helpers/test_db.js";
import { generateAccessToken } from "../src/utils/jwt_utils.js";

initTestDatabase();

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

const fixturePrefix = `favorites-api-${randomUUID()}`;
const fixtureUserIds: string[] = [];
const fixtureBusinessIds: string[] = [];
const fixtureServiceIds: string[] = [];
let users: { customer: string; other: string; empty: string };
let businesses: { alpha: string; beta: string; gamma: string; inactive: string };
let services: { alpha: string; gamma: string; unavailable: string };
let gammaBranchServiceId: string;
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const tokens = new Map<string, string>();

const createUser = async (label: string) => {
  const user = await prisma.user.create({
    data: {
      fullName: `${fixturePrefix} ${label}`,
      phone: `${fixturePrefix}-${label}`,
    },
    select: { id: true },
  });
  fixtureUserIds.push(user.id);
  return user.id;
};

const createBusiness = async (label: string, status = "active") => {
  const business = await prisma.business.create({
    data: {
      name: `${fixturePrefix}-${label}`,
      status,
      verificationStatus: status === "active" ? "APPROVED" : null,
    },
    select: { id: true },
  });
  fixtureBusinessIds.push(business.id);
  const branch = await prisma.branch.create({
    data: {
      businessId: business.id,
      name: `${fixturePrefix}-${label}-branch`,
      address: `${label} Test Street`,
      latitude: 40,
      longitude: -74,
      isActive: true,
    },
    select: { id: true },
  });
  return { id: business.id, branchId: branch.id };
};

const createService = async (businessId: string, label: string) => {
  const service = await prisma.service.create({
    data: {
      businessId,
      name: `${fixturePrefix}-${label}`,
      description: `${label} description`,
    },
    select: { id: true },
  });
  fixtureServiceIds.push(service.id);
  return service.id;
};

const request = async (
  path: string,
  options: {
    userId?: string;
    method?: string;
    body?: unknown;
  } = {},
) => {
  const headers: Record<string, string> = {};
  if (options.userId) {
    let token = tokens.get(options.userId);
    if (!token) {
      token = await generateAccessToken(options.userId);
      tokens.set(options.userId, token);
    }
    headers.authorization = `Bearer ${token}`;
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body === undefined
      ? {}
      : { body: JSON.stringify(options.body) }),
  });
};

before(async () => {
  users = {
    customer: await createUser("customer"),
    other: await createUser("other"),
    empty: await createUser("empty"),
  };

  const alpha = await createBusiness("alpha");
  const beta = await createBusiness("beta");
  const gamma = await createBusiness("gamma");
  const inactive = await createBusiness("inactive", "inactive");
  businesses = {
    alpha: alpha.id,
    beta: beta.id,
    gamma: gamma.id,
    inactive: inactive.id,
  };

  const alphaService = await createService(alpha.id, "service-alpha");
  const gammaService = await createService(gamma.id, "service-gamma");
  const unavailableService = await createService(beta.id, "service-unavailable");
  services = {
    alpha: alphaService,
    gamma: gammaService,
    unavailable: unavailableService,
  };
  await prisma.branchService.create({
    data: {
      branchId: alpha.branchId,
      serviceId: alphaService,
      price: 42.5,
      durationMinutes: 30,
      isActive: true,
    },
  });
  const gammaBranchService = await prisma.branchService.create({
    data: {
      branchId: gamma.branchId,
      serviceId: gammaService,
      price: 25,
      durationMinutes: 15,
      isActive: true,
    },
    select: { id: true },
  });
  gammaBranchServiceId = gammaBranchService.id;

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      server?.close((error) => (error ? reject(error) : resolve()));
    });
  }
  if (fixtureUserIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: fixtureUserIds } } });
  }
  if (fixtureBusinessIds.length > 0) {
    await prisma.business.deleteMany({
      where: { id: { in: fixtureBusinessIds } },
    });
  }
  await prisma.$disconnect();
});

test("all favorite endpoints require authentication", async () => {
  const responses = await Promise.all([
    request("/api/v1/favorites", {
      method: "POST",
      body: { type: "business", targetId: businesses.alpha },
    }),
    request("/api/v1/favorites"),
    request("/api/v1/favorites/check?type=business&targetId=00000000-0000-4000-8000-000000000000"),
    request(`/api/v1/favorites/${randomUUID()}`, { method: "DELETE" }),
  ]);
  for (const response of responses) {
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { status: "UNAUTHORIZED" });
  }
});

test("adds business and service favorites and rejects duplicates", async () => {
  const businessResponse = await request("/api/v1/favorites", {
    userId: users.customer,
    method: "POST",
    body: { type: "business", targetId: businesses.alpha },
  });
  assert.equal(businessResponse.status, 201);
  const businessFavorite = (await businessResponse.json()).data;
  assert.equal(businessFavorite.type, "business");
  assert.equal(businessFavorite.targetId, businesses.alpha);
  assert.equal(businessFavorite.business.name, `${fixturePrefix}-alpha`);

  const serviceResponse = await request("/api/v1/favorites", {
    userId: users.customer,
    method: "POST",
    body: { type: "service", targetId: services.alpha },
  });
  assert.equal(serviceResponse.status, 201);
  const serviceFavorite = (await serviceResponse.json()).data;
  assert.equal(serviceFavorite.type, "service");
  assert.equal(serviceFavorite.targetId, services.alpha);
  assert.equal(serviceFavorite.service.branches[0].price, 42.5);

  const duplicateResponse = await request("/api/v1/favorites", {
    userId: users.customer,
    method: "POST",
    body: { type: "business", targetId: businesses.alpha },
  });
  assert.equal(duplicateResponse.status, 409);

  const concurrentResponses = await Promise.all([
    request("/api/v1/favorites", {
      userId: users.customer,
      method: "POST",
      body: { type: "business", targetId: businesses.beta },
    }),
    request("/api/v1/favorites", {
      userId: users.customer,
      method: "POST",
      body: { type: "business", targetId: businesses.beta },
    }),
  ]);
  assert.deepEqual(
    concurrentResponses.map(({ status }) => status).sort(),
    [201, 409],
  );
});

test("lists only the customer's available favorites with pagination and type filters", async () => {
  const gammaResponse = await request("/api/v1/favorites", {
    userId: users.customer,
    method: "POST",
    body: { type: "service", targetId: services.gamma },
  });
  assert.equal(gammaResponse.status, 201);

  await prisma.branchService.update({
    where: { id: gammaBranchServiceId },
    data: { isActive: false },
  });

  const firstPageResponse = await request(
    "/api/v1/favorites?page=1&limit=2",
    { userId: users.customer },
  );
  const secondPageResponse = await request(
    "/api/v1/favorites?page=2&limit=2",
    { userId: users.customer },
  );
  assert.equal(firstPageResponse.status, 200);
  assert.equal(secondPageResponse.status, 200);
  const firstPage = (await firstPageResponse.json()).data;
  const secondPage = (await secondPageResponse.json()).data;
  assert.equal(firstPage.pagination.total, 3);
  assert.equal(firstPage.items.length, 2);
  assert.equal(secondPage.items.length, 1);
  assert.notEqual(firstPage.items[0].id, secondPage.items[0].id);
  assert.ok(
    ![...firstPage.items, ...secondPage.items].some(
      (favorite: { targetId: string }) => favorite.targetId === services.gamma,
    ),
  );
  assert.equal(
    await prisma.favorite.count({
      where: { userId: users.customer, serviceId: services.gamma },
    }),
    1,
  );

  const businessOnly = await request("/api/v1/favorites?type=business", {
    userId: users.customer,
  });
  const businessFavorites = (await businessOnly.json()).data;
  assert.equal(businessFavorites.pagination.total, 2);
  assert.ok(
    businessFavorites.items.every(
      (favorite: { type: string }) => favorite.type === "business",
    ),
  );

  const serviceOnly = await request("/api/v1/favorites?type=service", {
    userId: users.customer,
  });
  const serviceFavorites = (await serviceOnly.json()).data;
  assert.equal(serviceFavorites.pagination.total, 1);
  assert.equal(serviceFavorites.items[0].targetId, services.alpha);

  const emptyList = await request("/api/v1/favorites", {
    userId: users.empty,
  });
  assert.deepEqual((await emptyList.json()).data.items, []);
});

test("deletes only an owned favorite and checks status for the current customer", async () => {
  const ownList = await request("/api/v1/favorites?type=business", {
    userId: users.customer,
  });
  const ownFavorite = (await ownList.json()).data.items.find(
    (favorite: { targetId: string }) => favorite.targetId === businesses.alpha,
  );
  assert.ok(ownFavorite);

  const otherFavoriteResponse = await request("/api/v1/favorites", {
    userId: users.other,
    method: "POST",
    body: { type: "business", targetId: businesses.alpha },
  });
  assert.equal(otherFavoriteResponse.status, 201);
  const otherFavorite = (await otherFavoriteResponse.json()).data;
  const otherList = await request("/api/v1/favorites", {
    userId: users.other,
  });
  const otherFavorites = (await otherList.json()).data.items;
  assert.equal(otherFavorites.length, 1);
  assert.equal(otherFavorites[0].id, otherFavorite.id);

  const forbiddenDelete = await request(
    `/api/v1/favorites/${ownFavorite.id}`,
    { userId: users.other, method: "DELETE" },
  );
  assert.equal(forbiddenDelete.status, 404);
  assert.equal(
    await prisma.favorite.count({
      where: { id: ownFavorite.id, userId: users.customer },
    }),
    1,
  );

  const checkOwned = await request(
    `/api/v1/favorites/check?type=business&targetId=${businesses.alpha}`,
    { userId: users.customer },
  );
  assert.deepEqual((await checkOwned.json()).data, { isFavorited: true });

  const checkOther = await request(
    `/api/v1/favorites/check?type=business&targetId=${businesses.alpha}`,
    { userId: users.empty },
  );
  assert.deepEqual((await checkOther.json()).data, { isFavorited: false });

  const deleted = await request(`/api/v1/favorites/${ownFavorite.id}`, {
    userId: users.customer,
    method: "DELETE",
  });
  assert.equal(deleted.status, 204);
  const missingDelete = await request(`/api/v1/favorites/${ownFavorite.id}`, {
    userId: users.customer,
    method: "DELETE",
  });
  assert.equal(missingDelete.status, 404);
});

test("rejects unavailable targets and malformed bodies, IDs, and queries", async () => {
  const inactiveBusiness = await request("/api/v1/favorites", {
    userId: users.customer,
    method: "POST",
    body: { type: "business", targetId: businesses.inactive },
  });
  assert.equal(inactiveBusiness.status, 404);

  const unavailableService = await request("/api/v1/favorites", {
    userId: users.customer,
    method: "POST",
    body: { type: "service", targetId: services.unavailable },
  });
  assert.equal(unavailableService.status, 404);

  const invalidBody = await request("/api/v1/favorites", {
    userId: users.customer,
    method: "POST",
    body: { type: "business", targetId: "not-a-uuid" },
  });
  assert.equal(invalidBody.status, 400);
  assert.equal((await invalidBody.json()).status, "VALIDATION_ERROR");

  const invalidType = await request("/api/v1/favorites", {
    userId: users.customer,
    method: "POST",
    body: { type: "branch", targetId: businesses.alpha },
  });
  assert.equal(invalidType.status, 400);

  const invalidFavoriteId = await request("/api/v1/favorites/not-a-uuid", {
    userId: users.customer,
    method: "DELETE",
  });
  assert.equal(invalidFavoriteId.status, 400);

  const invalidCheck = await request(
    "/api/v1/favorites/check?type=invalid&targetId=not-a-uuid",
    { userId: users.customer },
  );
  assert.equal(invalidCheck.status, 400);

  const invalidPagination = await request("/api/v1/favorites?page=0", {
    userId: users.customer,
  });
  assert.equal(invalidPagination.status, 400);
});
