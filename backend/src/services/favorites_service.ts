import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  PUBLIC_BUSINESS_WHERE,
  isBusinessPubliclyVisible,
} from "./business_visibility.js";
import type {
  AddFavoriteBody,
  CheckFavoriteQuery,
  ListFavoritesQuery,
} from "../validators/favorites_validator.js";

const favoriteSelect = {
  id: true,
  userId: true,
  businessId: true,
  serviceId: true,
  createdAt: true,
  business: {
    select: {
      id: true,
      name: true,
      description: true,
      logo: true,
      status: true,
      verificationStatus: true,
      branches: {
        where: { isActive: true },
        select: { id: true, name: true, address: true, city: true },
      },
    },
  },
  service: {
    select: {
      id: true,
      businessId: true,
      name: true,
      description: true,
      business: {
        select: {
          id: true,
          name: true,
          logo: true,
          status: true,
          verificationStatus: true,
        },
      },
      branchServices: {
        where: { isActive: true },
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
              isActive: true,
              business: { select: { status: true, verificationStatus: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.FavoriteSelect;

type FavoriteRecord = Prisma.FavoriteGetPayload<{
  select: typeof favoriteSelect;
}>;

const availableServiceBranches = (service: NonNullable<FavoriteRecord["service"]>) =>
  service.branchServices
    .filter(
      ({ branch }) =>
        branch.isActive &&
        isBusinessPubliclyVisible(branch.business) &&
        branch.businessId === service.businessId,
    )
    .map(({ branch, price, durationMinutes, queueEnabled, appointmentEnabled }) => ({
      id: branch.id,
      name: branch.name,
      address: branch.address,
      city: branch.city,
      price: price.toNumber(),
      durationMinutes,
      queueEnabled,
      appointmentEnabled,
    }));

const toFavoriteResponse = (favorite: FavoriteRecord) => {
  if (favorite.business) {
    if (
      !isBusinessPubliclyVisible(favorite.business) ||
      favorite.business.branches.length === 0
    ) {
      return null;
    }

    return {
      id: favorite.id,
      type: "business" as const,
      targetId: favorite.business.id,
      createdAt: favorite.createdAt,
      business: {
        id: favorite.business.id,
        name: favorite.business.name,
        description: favorite.business.description,
        logo: favorite.business.logo,
        branches: favorite.business.branches,
      },
      service: null,
    };
  }

  if (favorite.service) {
    const branches = availableServiceBranches(favorite.service);
    if (!isBusinessPubliclyVisible(favorite.service.business) || branches.length === 0) {
      return null;
    }

    return {
      id: favorite.id,
      type: "service" as const,
      targetId: favorite.service.id,
      createdAt: favorite.createdAt,
      business: null,
      service: {
        id: favorite.service.id,
        name: favorite.service.name,
        description: favorite.service.description,
        business: {
          id: favorite.service.business.id,
          name: favorite.service.business.name,
          logo: favorite.service.business.logo,
        },
        branches,
      },
    };
  }

  return null;
};

const isUniqueConstraintError = (
  error: unknown,
): error is { code: "P2002" } =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

export const createCustomerFavorite = async (
  userId: string,
  input: AddFavoriteBody,
) => {
  let business: FavoriteRecord["business"] = null;
  let service: FavoriteRecord["service"] = null;

  if (input.type === "business") {
    business = await prisma.business.findFirst({
      where: {
        id: input.targetId,
        ...PUBLIC_BUSINESS_WHERE,
        branches: { some: { isActive: true } },
      },
      select: favoriteSelect.business.select,
    });
    if (!business) return { error: "target_not_found" as const };
  } else {
    service = await prisma.service.findFirst({
      where: {
        id: input.targetId,
        business: { is: PUBLIC_BUSINESS_WHERE },
      },
      select: favoriteSelect.service.select,
    });
    if (
      !service ||
      !isBusinessPubliclyVisible(service.business) ||
      availableServiceBranches(service).length === 0
    ) {
      return { error: "target_not_found" as const };
    }
  }

  try {
    const favorite = await prisma.favorite.create({
      data: {
        userId,
        ...(input.type === "business"
          ? { businessId: input.targetId }
          : { serviceId: input.targetId }),
      },
      select: {
        id: true,
        createdAt: true,
      },
    });
    if (business) {
      return {
        favorite: {
          id: favorite.id,
          type: "business" as const,
          targetId: business.id,
          createdAt: favorite.createdAt,
          business: {
            id: business.id,
            name: business.name,
            description: business.description,
            logo: business.logo,
            branches: business.branches,
          },
          service: null,
        },
      };
    }

    if (!service) {
      throw new Error("Validated favorite target was not available.");
    }
    return {
      favorite: {
        id: favorite.id,
        type: "service" as const,
        targetId: service.id,
        createdAt: favorite.createdAt,
        business: null,
        service: {
          id: service.id,
          name: service.name,
          description: service.description,
          business: {
            id: service.business.id,
            name: service.business.name,
            logo: service.business.logo,
          },
          branches: availableServiceBranches(service),
        },
      },
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { error: "already_favorited" as const };
    }
    throw error;
  }
};

export const listCustomerFavorites = async (
  userId: string,
  query: ListFavoritesQuery,
) => {
  const favorites = await prisma.favorite.findMany({
    where: {
      userId,
      ...(query.type === "business"
        ? { businessId: { not: null } }
        : query.type === "service"
          ? { serviceId: { not: null } }
          : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: favoriteSelect,
  });
  const availableFavorites = favorites
    .map(toFavoriteResponse)
    .filter((favorite) => favorite !== null);
  const start = (query.page - 1) * query.limit;
  const total = availableFavorites.length;
  const totalPages = Math.ceil(total / query.limit);

  return {
    items: availableFavorites.slice(start, start + query.limit),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
    },
  };
};

export const removeCustomerFavorite = async (
  userId: string,
  favoriteId: string,
) => {
  const result = await prisma.favorite.deleteMany({
    where: { id: favoriteId, userId },
  });
  return result.count > 0;
};

export const checkCustomerFavorite = async (
  userId: string,
  query: CheckFavoriteQuery,
) => {
  return (
    (await prisma.favorite.count({
      where: {
        userId,
        ...(query.type === "business"
          ? { businessId: query.targetId }
          : { serviceId: query.targetId }),
      },
    })) > 0
  );
};
