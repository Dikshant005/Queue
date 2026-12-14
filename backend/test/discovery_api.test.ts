import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { initTestDatabase } from "./helpers/test_db.js";

initTestDatabase();

const { prisma } = await import("../src/lib/prisma.js");
const { app } = await import("../src/app.js");

const fixturePrefix = `discovery-api-${randomUUID()}`;
const fixtureBusinessIds: string[] = [];
const fixtureBranchIds: string[] = [];
const fixtureUserIds: string[] = [];
let fixtureCategoryId: string;
let fixtureBusinesses: { alpha: string; beta: string; inactive: string };
let fixtureBranches: {
  alpha: string;
  alphaSecond: string;
  alphaInactive: string;
  beta: string;
  inactiveBusiness: string;
};
let fixtureServices: { alpha: string; beta: string };
let fixtureBranchServices: { alpha: string; beta: string };
let baseUrl: string;
let server: ReturnType<typeof app.listen> | undefined;

const get = (path: string) => fetch(`${baseUrl}${path}`);

const createBusiness = async (
  label: string,
  status: string,
  categoryId: string,
) => {
  const business = await prisma.business.create({
    data: {
      name: `${fixturePrefix}-business-${label}`,
      description: `${label} business description`,
      logo: `https://example.test/${label}.png`,
      status,
      verificationStatus: status === "active" ? "APPROVED" : null,
    },
    select: { id: true },
  });
  fixtureBusinessIds.push(business.id);
  await prisma.businessCategory.create({
    data: { businessId: business.id, categoryId },
  });
  return business.id;
};

const createBranch = async (
  businessId: string,
  label: string,
  latitude: number,
  longitude: number,
  isActive = true,
) => {
  const branch = await prisma.branch.create({
    data: {
      businessId,
      name: `${fixturePrefix}-branch-${label}`,
      address: `${label} Test Street`,
      city: "Test City",
      latitude,
      longitude,
      phone: `+1555${Math.floor(Math.random() * 1_000_0000)
        .toString()
        .padStart(7, "0")}`,
      isActive,
    },
    select: { id: true },
  });
  fixtureBranchIds.push(branch.id);
  return branch.id;
};

const createUser = async (label: string) => {
  const user = await prisma.user.create({
    data: {
      fullName: `${fixturePrefix} reviewer ${label}`,
      phone: `${fixturePrefix}-${label}`,
    },
    select: { id: true },
  });
  fixtureUserIds.push(user.id);
  return user.id;
};

const createBranchService = async (
  branchId: string,
  serviceId: string,
  isActive = true,
) =>
  prisma.branchService.create({
    data: {
      branchId,
      serviceId,
      price: 42.5,
      durationMinutes: 30,
      queueEnabled: true,
      appointmentEnabled: true,
      isActive,
    },
    select: { id: true },
  });

before(async () => {
  const category = await prisma.category.create({
    data: { name: fixturePrefix, icon: "test_icon" },
    select: { id: true },
  });
  fixtureCategoryId = category.id;

  const alphaBusinessId = await createBusiness(
    "alpha",
    "active",
    fixtureCategoryId,
  );
  const betaBusinessId = await createBusiness(
    "beta",
    "active",
    fixtureCategoryId,
  );
  const inactiveBusinessId = await createBusiness(
    "inactive",
    "inactive",
    fixtureCategoryId,
  );
  fixtureBusinesses = {
    alpha: alphaBusinessId,
    beta: betaBusinessId,
    inactive: inactiveBusinessId,
  };

  const alphaBranchId = await createBranch(
    alphaBusinessId,
    "alpha",
    40,
    -74,
  );
  const alphaSecondBranchId = await createBranch(
    alphaBusinessId,
    "alpha-second",
    40.01,
    -74,
  );
  const alphaInactiveBranchId = await createBranch(
    alphaBusinessId,
    "alpha-inactive",
    40,
    -74,
    false,
  );
  const betaBranchId = await createBranch(
    betaBusinessId,
    "beta",
    42,
    -74,
  );
  const inactiveBusinessBranchId = await createBranch(
    inactiveBusinessId,
    "inactive-business",
    40,
    -74,
  );
  fixtureBranches = {
    alpha: alphaBranchId,
    alphaSecond: alphaSecondBranchId,
    alphaInactive: alphaInactiveBranchId,
    beta: betaBranchId,
    inactiveBusiness: inactiveBusinessBranchId,
  };

  const alphaService = await prisma.service.create({
    data: {
      businessId: alphaBusinessId,
      name: `${fixturePrefix}-service-alpha`,
      description: "Alpha service description",
    },
    select: { id: true },
  });
  const betaService = await prisma.service.create({
    data: {
      businessId: betaBusinessId,
      name: `${fixturePrefix}-service-beta`,
      description: "Beta service description",
    },
    select: { id: true },
  });
  fixtureServices = { alpha: alphaService.id, beta: betaService.id };

  const [alphaBranchService, , betaBranchService] = await Promise.all([
    createBranchService(alphaBranchId, alphaService.id),
    createBranchService(alphaInactiveBranchId, alphaService.id),
    createBranchService(betaBranchId, betaService.id),
    createBranchService(betaBranchId, alphaService.id),
    createBranchService(inactiveBusinessBranchId, betaService.id),
  ]);
  fixtureBranchServices = {
    alpha: alphaBranchService.id,
    beta: betaBranchService.id,
  };
  await createBranchService(alphaSecondBranchId, betaService.id, false);

  const firstReviewer = await createUser("first");
  const secondReviewer = await createUser("second");
  const inactiveReviewer = await createUser("inactive");
  await prisma.review.createMany({
    data: [
      {
        userId: firstReviewer,
        branchId: alphaBranchId,
        rating: 4,
        comment: `${fixturePrefix} first review`,
      },
      {
        userId: secondReviewer,
        branchId: alphaBranchId,
        rating: 2,
        comment: `${fixturePrefix} second review`,
      },
      {
        userId: inactiveReviewer,
        branchId: alphaInactiveBranchId,
        rating: 1,
        comment: `${fixturePrefix} inactive branch review`,
      },
    ],
  });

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
    await prisma.user.deleteMany({
      where: { id: { in: fixtureUserIds } },
    });
  }
  if (fixtureBusinessIds.length > 0) {
    await prisma.business.deleteMany({
      where: { id: { in: fixtureBusinessIds } },
    });
  }
  if (fixtureCategoryId) {
    await prisma.category.deleteMany({
      where: { id: fixtureCategoryId },
    });
  }

  await prisma.$disconnect();
});

test("discovery APIs are public and search businesses and services", async () => {
  const response = await get(`/api/v1/search?q=${fixturePrefix.toUpperCase()}`);
  assert.equal(response.status, 200);

  const { data } = await response.json();
  assert.ok(
    data.businesses.items.some(
      (business: { id: string }) => business.id === fixtureBusinesses.alpha,
    ),
  );
  assert.ok(
    data.businesses.items.some(
      (business: { id: string }) => business.id === fixtureBusinesses.beta,
    ),
  );
  assert.ok(
    !data.businesses.items.some(
      (business: { id: string }) =>
        business.id === fixtureBusinesses.inactive,
    ),
  );
  assert.ok(
    data.services.items.some(
      (service: { service: { id: string } }) =>
        service.service.id === fixtureServices.alpha,
    ),
  );
  assert.ok(
    !data.services.items.some(
      (service: { branch: { id: string }; service: { id: string } }) =>
        service.branch.id === fixtureBranches.beta &&
        service.service.id === fixtureServices.alpha,
    ),
  );
  assert.deepEqual(data.businesses.pagination, {
    page: 1,
    limit: 20,
    total: 2,
    totalPages: 1,
    hasNext: false,
  });
});

test("search handles no results, service names, location, and invalid pagination", async () => {
  const emptyResponse = await get(
    `/api/v1/search?q=${fixturePrefix}-no-match`,
  );
  assert.equal(emptyResponse.status, 200);
  const empty = (await emptyResponse.json()).data;
  assert.deepEqual(empty.businesses.items, []);
  assert.deepEqual(empty.services.items, []);
  assert.equal(empty.services.pagination.total, 0);

  const serviceResponse = await get(
    `/api/v1/search?q=${fixturePrefix}-service-alpha`,
  );
  assert.equal(serviceResponse.status, 200);
  const serviceResults = (await serviceResponse.json()).data.services.items;
  assert.equal(serviceResults.length, 1);
  assert.equal(serviceResults[0].service.id, fixtureServices.alpha);
  assert.equal(serviceResults[0].business.id, fixtureBusinesses.alpha);
  assert.equal(serviceResults[0].branch.id, fixtureBranches.alpha);

  const locationResponse = await get(
    `/api/v1/search?q=${fixturePrefix}&latitude=40&longitude=-74&radiusKm=1`,
  );
  assert.equal(locationResponse.status, 200);
  const locationResults = (await locationResponse.json()).data;
  assert.ok(
    locationResults.businesses.items.some(
      (business: { id: string }) => business.id === fixtureBusinesses.alpha,
    ),
  );
  assert.ok(
    !locationResults.businesses.items.some(
      (business: { id: string }) => business.id === fixtureBusinesses.beta,
    ),
  );

  const invalidPageResponse = await get(
    `/api/v1/search?q=${fixturePrefix}&page=0`,
  );
  assert.equal(invalidPageResponse.status, 400);
  assert.equal((await invalidPageResponse.json()).status, "VALIDATION_ERROR");
});

test("category business listing paginates and excludes inactive businesses", async () => {
  const firstPageResponse = await get(
    `/api/v1/categories/${fixtureCategoryId}/businesses?limit=1&page=1`,
  );
  const secondPageResponse = await get(
    `/api/v1/categories/${fixtureCategoryId}/businesses?limit=1&page=2`,
  );
  assert.equal(firstPageResponse.status, 200);
  assert.equal(secondPageResponse.status, 200);

  const firstPage = (await firstPageResponse.json()).data;
  const secondPage = (await secondPageResponse.json()).data;
  assert.equal(firstPage.pagination.total, 2);
  assert.equal(firstPage.pagination.totalPages, 2);
  assert.equal(firstPage.items[0].branches.length, 2);
  assert.equal(firstPage.items[0].rating.reviewCount, 2);
  assert.notEqual(firstPage.items[0].id, secondPage.items[0].id);

  const invalidIdResponse = await get(
    "/api/v1/categories/not-a-uuid/businesses",
  );
  assert.equal(invalidIdResponse.status, 400);
  const missingResponse = await get(
    `/api/v1/categories/${randomUUID()}/businesses`,
  );
  assert.equal(missingResponse.status, 404);
  assert.equal((await missingResponse.json()).status, "CATEGORY_NOT_FOUND");
});

test("business details expose active customer-facing data and handle missing businesses", async () => {
  const response = await get(
    `/api/v1/businesses/${fixtureBusinesses.alpha}`,
  );
  assert.equal(response.status, 200);
  const business = (await response.json()).data;
  assert.equal(business.id, fixtureBusinesses.alpha);
  assert.equal(business.branches.length, 2);
  assert.equal(business.rating.average, 3);
  assert.equal(business.rating.reviewCount, 2);
  assert.ok(business.logo);
  assert.ok(business.branches.every((branch: { phone: string }) => branch.phone));

  const invalidResponse = await get("/api/v1/businesses/not-a-uuid");
  assert.equal(invalidResponse.status, 400);
  const missingResponse = await get(
    `/api/v1/businesses/${randomUUID()}`,
  );
  assert.equal(missingResponse.status, 404);
  assert.equal((await missingResponse.json()).status, "BUSINESS_NOT_FOUND");
  const inactiveResponse = await get(
    `/api/v1/businesses/${fixtureBusinesses.inactive}`,
  );
  assert.equal(inactiveResponse.status, 404);
});

test("branch listing and branch details exclude inactive or unrelated data", async () => {
  const pageResponse = await get(
    `/api/v1/businesses/${fixtureBusinesses.alpha}/branches?limit=1`,
  );
  assert.equal(pageResponse.status, 200);
  const page = (await pageResponse.json()).data;
  assert.equal(page.items.length, 1);
  assert.equal(page.pagination.total, 2);

  const detailResponse = await get(
    `/api/v1/branches/${fixtureBranches.beta}`,
  );
  assert.equal(detailResponse.status, 200);
  const branch = (await detailResponse.json()).data;
  assert.equal(branch.business.id, fixtureBusinesses.beta);
  assert.equal(branch.services.length, 1);
  assert.equal(branch.services[0].id, fixtureServices.beta);

  const invalidResponse = await get("/api/v1/branches/not-a-uuid");
  assert.equal(invalidResponse.status, 400);
  const inactiveResponse = await get(
    `/api/v1/branches/${fixtureBranches.alphaInactive}`,
  );
  assert.equal(inactiveResponse.status, 404);
});

test("branch services are paginated and scoped to their branch's business", async () => {
  const response = await get(
    `/api/v1/branches/${fixtureBranches.beta}/services`,
  );
  assert.equal(response.status, 200);
  const result = (await response.json()).data;
  assert.equal(result.pagination.total, 1);
  assert.equal(result.items[0].id, fixtureServices.beta);
  assert.equal(result.items[0].branchServiceId, fixtureBranchServices.beta);
  assert.notEqual(result.items[0].branchServiceId, result.items[0].id);
  assert.equal(result.items[0].price, 42.5);
  assert.equal(result.items[0].durationMinutes, 30);

  const invalidResponse = await get(
    `/api/v1/branches/not-a-uuid/services`,
  );
  assert.equal(invalidResponse.status, 400);
  const invalidPaginationResponse = await get(
    `/api/v1/branches/${fixtureBranches.beta}/services?limit=51`,
  );
  assert.equal(invalidPaginationResponse.status, 400);
});

test("business reviews aggregate active branches, paginate, and omit private customer data", async () => {
  const response = await get(
    `/api/v1/businesses/${fixtureBusinesses.alpha}/reviews?limit=1`,
  );
  assert.equal(response.status, 200);
  const result = (await response.json()).data;
  assert.equal(result.summary.average, 3);
  assert.equal(result.summary.reviewCount, 2);
  assert.equal(result.items.length, 1);
  assert.equal(result.pagination.totalPages, 2);
  assert.ok(!("phone" in result.items[0].customer));

  const noReviewsResponse = await get(
    `/api/v1/businesses/${fixtureBusinesses.beta}/reviews`,
  );
  assert.equal(noReviewsResponse.status, 200);
  const noReviews = (await noReviewsResponse.json()).data;
  assert.equal(noReviews.summary.average, null);
  assert.equal(noReviews.summary.reviewCount, 0);
  assert.deepEqual(noReviews.items, []);
});
