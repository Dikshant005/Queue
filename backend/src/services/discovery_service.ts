import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { PUBLIC_BUSINESS_WHERE } from "./business_visibility.js";
import {
  PUBLIC_REVIEW_WHERE,
  getBranchRatingSummaries,
  getReviewSummaryAggregate,
  roundRatingAverage,
} from "./review_aggregation_service.js";
import type {
  PaginationQuery,
  SearchQuery,
} from "../validators/discovery_validator.js";

const pageMetadata = (page: number, limit: number, total: number) => {
  const totalPages = Math.ceil(total / limit);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
  };
};

const paginate = <T>(items: T[], { page, limit }: PaginationQuery) => {
  const total = items.length;
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    pagination: pageMetadata(page, limit, total),
  };
};

// This reduces rows sent to Node and backend work; with the index, PostgreSQL will scan fewer rows too.
const locationBoundingBox = (
  latitude: number,
  longitude: number,
  radiusKm: number,
): Prisma.BranchWhereInput => {
  const latitudeDelta = radiusKm / 111.32;
  const minimumLatitude = Math.max(-90, latitude - latitudeDelta);
  const maximumLatitude = Math.min(90, latitude + latitudeDelta);
  const longitudeDelta =
    radiusKm /
    (111.32 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.000001));

  let longitudeFilter: Prisma.BranchWhereInput = {};
  if (longitudeDelta < 180) {
    const minimumLongitude = longitude - longitudeDelta;
    const maximumLongitude = longitude + longitudeDelta;
    if (minimumLongitude < -180) {
      longitudeFilter = {
        OR: [
          { longitude: { gte: minimumLongitude + 360 } },
          { longitude: { lte: maximumLongitude } },
        ],
      };
    } else if (maximumLongitude > 180) {
      longitudeFilter = {
        OR: [
          { longitude: { gte: minimumLongitude } },
          { longitude: { lte: maximumLongitude - 360 } },
        ],
      };
    } else {
      longitudeFilter = {
        longitude: { gte: minimumLongitude, lte: maximumLongitude },
      };
    }
  }

  return {
    latitude: { gte: minimumLatitude, lte: maximumLatitude },
    ...longitudeFilter,
  };
};

const distanceInKm = (
  latitude: number,
  longitude: number,
  branchLatitude: number,
  branchLongitude: number,
): number => {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDifference = radians(branchLatitude - latitude);
  const longitudeDifference = radians(branchLongitude - longitude);
  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(latitude)) *
      Math.cos(radians(branchLatitude)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
};

type ActiveBranchReference = {
  id: string;
  businessId: string;
};

const getBusinessRatings = async (
  branches: ActiveBranchReference[],
): Promise<Map<string, { average: number | null; reviewCount: number }>> => {
  const ratings = new Map(
    branches.map(({ businessId }) => [
      businessId,
      { weightedRating: 0, reviewCount: 0 },
    ]),
  );
  if (branches.length === 0) {
    return new Map();
  }

  const branchRatings = await getBranchRatingSummaries(
    branches.map(({ id }) => id),
  );

  for (const branch of branches) {
    const branchSummary = branchRatings.get(branch.id);
    if (!branchSummary) continue;

    const summary = ratings.get(branch.businessId);
    if (!summary) continue;
    summary.reviewCount += branchSummary.reviewCount;
    summary.weightedRating += branchSummary.weightedSum;
  }

  return new Map(
    [...ratings].map(([businessId, summary]) => [
      businessId,
      {
        average: roundRatingAverage(
          summary.weightedRating,
          summary.reviewCount,
        ),
        reviewCount: summary.reviewCount,
      },
    ]),
  );
};

export const searchBusinessesAndServices = async (query: SearchQuery) => {
  const location =
    query.latitude !== undefined && query.longitude !== undefined
      ? { latitude: query.latitude, longitude: query.longitude }
      : null;
  const hasLocation = location !== null;
  const boundingBox = location
    ? locationBoundingBox(
        location.latitude,
        location.longitude,
        query.radiusKm,
      )
    : undefined;
  const activeBranchWhere: Prisma.BranchWhereInput = {
    isActive: true,
    ...(boundingBox ? { AND: [boundingBox] } : {}),
  };
  const categoryRelationFilter = query.categoryId
    ? { businessCategories: { some: { categoryId: query.categoryId } } }
    : {};

  const businessWhere: Prisma.BusinessWhereInput = {
    ...PUBLIC_BUSINESS_WHERE,
    name: { contains: query.q, mode: "insensitive" },
    branches: { some: activeBranchWhere },
    ...categoryRelationFilter,
  };

  const businessQuery = prisma.business.findMany({
    where: businessWhere,
    ...(hasLocation
      ? {}
      : { skip: (query.page - 1) * query.limit, take: query.limit }),
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      description: true,
      logo: true,
      businessCategories: {
        select: {
          category: { select: { id: true, name: true, icon: true } },
        },
      },
      branches: {
        where: activeBranchWhere,
        select: {
          id: true,
          name: true,
          city: true,
          latitude: true,
          longitude: true,
        },
      },
    },
  });
  const [businessRows, businessTotal] = await Promise.all([
    businessQuery,
    hasLocation
      ? Promise.resolve(0)
      : prisma.business.count({ where: businessWhere }),
  ]);

  let businessItems = businessRows.map((business) => {
    const nearbyBranches = hasLocation
      ? business.branches
          .map((branch) => ({
            ...branch,
            distanceKm: distanceInKm(
              location.latitude,
              location.longitude,
              branch.latitude.toNumber(),
              branch.longitude.toNumber(),
            ),
          }))
          .filter((branch) => branch.distanceKm <= query.radiusKm)
          .sort((first, second) => first.distanceKm - second.distanceKm)
      : [];
    return {
      id: business.id,
      name: business.name,
      description: business.description,
      logo: business.logo,
      categories: business.businessCategories.map(
        ({ category }) => category,
      ),
      nearestBranch:
        nearbyBranches.length === 0
          ? null
          : {
              id: nearbyBranches[0].id,
              name: nearbyBranches[0].name,
              city: nearbyBranches[0].city,
              distanceKm:
                Math.round(nearbyBranches[0].distanceKm * 100) / 100,
            },
      nearestDistanceKm: nearbyBranches[0]?.distanceKm ?? null,
    };
  });

  if (hasLocation) {
    businessItems = businessItems
      .filter((business) => business.nearestBranch !== null)
      .sort(
        (first, second) =>
          (first.nearestDistanceKm ?? 0) -
            (second.nearestDistanceKm ?? 0) ||
          first.name.localeCompare(second.name),
      );
  }
  const paginatedBusinesses = hasLocation
    ? paginate(businessItems, query)
    : {
        items: businessItems,
        pagination: pageMetadata(query.page, query.limit, businessTotal),
      };

  const serviceWhere: Prisma.BranchServiceWhereInput = {
    isActive: true,
    service: {
      is: {
        name: { contains: query.q, mode: "insensitive" },
        business: {
          is: {
            ...PUBLIC_BUSINESS_WHERE,
            ...categoryRelationFilter,
          },
        },
      },
    },
    branch: {
      is: {
        isActive: true,
        business: { is: PUBLIC_BUSINESS_WHERE },
        ...(boundingBox ? { AND: [boundingBox] } : {}),
      },
    },
  };
  const serviceRows = await prisma.branchService.findMany({
    where: serviceWhere,
    select: {
      price: true,
      durationMinutes: true,
      queueEnabled: true,
      appointmentEnabled: true,
      branch: {
        select: {
          id: true,
          businessId: true,
          name: true,
          address: true,
          city: true,
          latitude: true,
          longitude: true,
        },
      },
      service: {
        select: {
          id: true,
          businessId: true,
          name: true,
          description: true,
          business: {
            select: { id: true, name: true, description: true, logo: true },
          },
        },
      },
    },
  });
  let serviceItems = serviceRows
    .filter((row) => row.service.businessId === row.branch.businessId)
    .map((row) => {
      const distanceKm = hasLocation
        ? distanceInKm(
            location.latitude,
            location.longitude,
            row.branch.latitude.toNumber(),
            row.branch.longitude.toNumber(),
          )
        : null;
      return {
        service: {
          id: row.service.id,
          name: row.service.name,
          description: row.service.description,
        },
        business: row.service.business,
        branch: {
          id: row.branch.id,
          name: row.branch.name,
          address: row.branch.address,
          city: row.branch.city,
          ...(distanceKm === null
            ? {}
            : { distanceKm: Math.round(distanceKm * 100) / 100 }),
        },
        price: row.price.toNumber(),
        durationMinutes: row.durationMinutes,
        queueEnabled: row.queueEnabled,
        appointmentEnabled: row.appointmentEnabled,
        exactDistanceKm: distanceKm,
      };
    })
    .filter(
      (item) =>
        !hasLocation ||
        (item.exactDistanceKm !== null &&
          item.exactDistanceKm <= query.radiusKm),
    );

  serviceItems.sort((first, second) =>
    hasLocation
      ? (first.exactDistanceKm ?? 0) - (second.exactDistanceKm ?? 0) ||
        first.service.name.localeCompare(second.service.name)
      : first.service.name.localeCompare(second.service.name) ||
        first.branch.name.localeCompare(second.branch.name),
  );
  const paginatedServices = paginate(serviceItems, query);

  return {
    businesses: {
      items: paginatedBusinesses.items.map(
        ({ nearestDistanceKm: _distance, ...business }) => business,
      ),
      pagination: paginatedBusinesses.pagination,
    },
    services: {
      items: paginatedServices.items.map(
        ({ exactDistanceKm: _distance, ...service }) => service,
      ),
      pagination: paginatedServices.pagination,
    },
  };
};

export const listBusinessesByCategory = async (
  categoryId: string,
  pagination: PaginationQuery,
) => {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, name: true, icon: true },
  });
  if (!category) return null;

  const where: Prisma.BusinessWhereInput = {
    ...PUBLIC_BUSINESS_WHERE,
    businessCategories: { some: { categoryId } },
    branches: { some: { isActive: true } },
  };
  const [total, businesses] = await Promise.all([
    prisma.business.count({ where }),
    prisma.business.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        logo: true,
        branches: {
          where: { isActive: true },
          orderBy: { name: "asc" },
          select: {
            id: true,
            businessId: true,
            name: true,
            address: true,
            city: true,
            latitude: true,
            longitude: true,
            phone: true,
          },
        },
        businessCategories: {
          select: {
            category: { select: { id: true, name: true, icon: true } },
          },
        },
      },
    }),
  ]);
  const branches = businesses.flatMap((business) => business.branches);
  const ratings = await getBusinessRatings(branches);

  return {
    items: businesses.map((business) => ({
      id: business.id,
      name: business.name,
      description: business.description,
      logo: business.logo,
      categories: business.businessCategories.map(
        ({ category: businessCategory }) => businessCategory,
      ),
      rating: ratings.get(business.id) ?? { average: null, reviewCount: 0 },
      branches: business.branches.map((branch) => ({
        id: branch.id,
        name: branch.name,
        address: branch.address,
        city: branch.city,
        latitude: branch.latitude.toNumber(),
        longitude: branch.longitude.toNumber(),
        phone: branch.phone,
      })),
    })),
    pagination: pageMetadata(pagination.page, pagination.limit, total),
  };
};

const mapBranch = (branch: {
  id: string;
  name: string;
  address: string;
  city: string | null;
  latitude: { toNumber(): number };
  longitude: { toNumber(): number };
  phone: string | null;
}) => ({
  id: branch.id,
  name: branch.name,
  address: branch.address,
  city: branch.city,
  latitude: branch.latitude.toNumber(),
  longitude: branch.longitude.toNumber(),
  phone: branch.phone,
});

export const getBusinessDetails = async (businessId: string) => {
  const business = await prisma.business.findFirst({
    where: { id: businessId, ...PUBLIC_BUSINESS_WHERE },
    select: {
      id: true,
      name: true,
      description: true,
      logo: true,
      businessCategories: {
        select: {
          category: { select: { id: true, name: true, icon: true } },
        },
      },
      branches: {
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: {
          id: true,
          businessId: true,
          name: true,
          address: true,
          city: true,
          latitude: true,
          longitude: true,
          phone: true,
        },
      },
    },
  });
  if (!business) return null;

  const ratings = await getBusinessRatings(business.branches);
  return {
    id: business.id,
    name: business.name,
    description: business.description,
    logo: business.logo,
    categories: business.businessCategories.map(
      ({ category }) => category,
    ),
    rating: ratings.get(business.id) ?? { average: null, reviewCount: 0 },
    branches: business.branches.map(mapBranch),
  };
};

export const listBusinessBranches = async (
  businessId: string,
  pagination: PaginationQuery,
) => {
  const business = await prisma.business.findFirst({
    where: { id: businessId, ...PUBLIC_BUSINESS_WHERE },
    select: { id: true, name: true },
  });
  if (!business) return null;

  const where = { businessId, isActive: true };
  const [total, branches] = await Promise.all([
    prisma.branch.count({ where }),
    prisma.branch.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        address: true,
        city: true,
        latitude: true,
        longitude: true,
        phone: true,
      },
    }),
  ]);
  return {
    business,
    items: branches.map(mapBranch),
    pagination: pageMetadata(pagination.page, pagination.limit, total),
  };
};

export const getBranchDetails = async (branchId: string) => {
  const branch = await prisma.branch.findFirst({
    where: {
      id: branchId,
      isActive: true,
      business: { is: PUBLIC_BUSINESS_WHERE },
    },
    select: {
      id: true,
      businessId: true,
      name: true,
      address: true,
      city: true,
      latitude: true,
      longitude: true,
      phone: true,
      business: {
        select: { id: true, name: true, description: true, logo: true },
      },
      branchServices: {
        where: { isActive: true },
        orderBy: { service: { name: "asc" } },
        select: {
          price: true,
          durationMinutes: true,
          queueEnabled: true,
          appointmentEnabled: true,
          service: {
            select: {
              id: true,
              businessId: true,
              name: true,
              description: true,
            },
          },
        },
      },
    },
  });
  if (!branch) return null;

  return {
    ...mapBranch(branch),
    business: branch.business,
    services: branch.branchServices
      .filter(({ service }) => service.businessId === branch.businessId)
      .map(({ service, price, durationMinutes, queueEnabled, appointmentEnabled }) => ({
        id: service.id,
        name: service.name,
        description: service.description,
        price: price.toNumber(),
        durationMinutes,
        queueEnabled,
        appointmentEnabled,
      })),
  };
};

export const listBranchServices = async (
  branchId: string,
  pagination: PaginationQuery,
) => {
  const branch = await prisma.branch.findFirst({
    where: {
      id: branchId,
      isActive: true,
      business: { is: PUBLIC_BUSINESS_WHERE },
    },
    select: { id: true, businessId: true },
  });
  if (!branch) return null;

  const serviceRows = await prisma.branchService.findMany({
    where: { branchId, isActive: true },
    orderBy: { service: { name: "asc" } },
    select: {
      id: true,
      price: true,
      durationMinutes: true,
      queueEnabled: true,
      appointmentEnabled: true,
      service: {
        select: {
          id: true,
          businessId: true,
          name: true,
          description: true,
        },
      },
    },
  });
  const services = serviceRows
    .filter(({ service }) => service.businessId === branch.businessId)
    .map(({ id, price, durationMinutes, queueEnabled, appointmentEnabled, service }) => ({
      id: service.id,
      branchServiceId: id,
      name: service.name,
      description: service.description,
      price: price.toNumber(),
      durationMinutes,
      queueEnabled,
      appointmentEnabled,
    }));

  return paginate(services, pagination);
};

export const listBusinessReviews = async (
  businessId: string,
  pagination: PaginationQuery,
) => {
  const business = await prisma.business.findFirst({
    where: { id: businessId, ...PUBLIC_BUSINESS_WHERE },
    select: { id: true },
  });
  if (!business) return null;

  const where: Prisma.ReviewWhereInput = {
    AND: [{ branch: { is: { businessId, isActive: true } } }, PUBLIC_REVIEW_WHERE],
  };
  const [summary, reviews] = await Promise.all([
    getReviewSummaryAggregate({
      branch: { is: { businessId, isActive: true } },
    }),
    prisma.review.findMany({
      where,
      skip: (pagination.page - 1) * pagination.limit,
      take: pagination.limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        rating: true,
        comment: true,
        tags: true,
        businessResponseText: true,
        businessResponseCreatedAt: true,
        businessResponseUpdatedAt: true,
        createdAt: true,
        user: { select: { fullName: true, avatarUrl: true } },
        branch: { select: { id: true, name: true } },
        service: { select: { id: true, name: true } },
      },
    }),
  ]);
  const total = summary.reviewCount;

  return {
    summary,
    items: reviews.map((review) => ({
      id: review.id,
      rating: review.rating,
      comment: review.comment,
      tags: review.tags,
      createdAt: review.createdAt,
      customer: {
        fullName: review.user.fullName,
        avatarUrl: review.user.avatarUrl,
      },
      branch: review.branch,
      service: review.service,
      businessResponse:
        review.businessResponseText !== null
          ? {
              text: review.businessResponseText,
              createdAt: review.businessResponseCreatedAt,
              updatedAt: review.businessResponseUpdatedAt,
            }
          : null,
    })),
    pagination: pageMetadata(pagination.page, pagination.limit, total),
  };
};
