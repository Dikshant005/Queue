import { prisma } from "../lib/prisma.js";
import { getPrimaryCustomerActiveQueueEntry } from "./customer_queue_query_service.js";
import type {
  HomeQuery,
  NearbyBusinessesQuery,
} from "../validators/customer_home_validator.js";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const DEFAULT_RADIUS_KM = 10;

type NearbyDistanceRow = {
  businessId: string | null;
  branchId: string | null;
  distanceKm: number | null;
  totalCount: bigint;
};

const emptyNearbyResult = (page: number, limit: number, radiusKm: number) => ({
  items: [],
  pagination: {
    page,
    limit,
    radiusKm,
    total: 0,
    totalPages: 0,
    hasNext: false,
  },
});

export const listActiveCategories = async () => {
  return prisma.category.findMany({
    where: {
      businessCategories: {
        some: {
          business: {
            status: "active",
            branches: { some: { isActive: true } },
          },
        },
      },
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, icon: true },
  });
};

export const listNearbyBusinesses = async (
  query: NearbyBusinessesQuery,
) => {
  const { latitude, longitude, radiusKm, page, limit } = query;
  const offset = (page - 1) * limit;

  const distanceRows = await prisma.$queryRaw<NearbyDistanceRow[]>`
    WITH branch_distances AS (
      SELECT
        b."id" AS "businessId",
        br."id" AS "branchId",
        6371.0 * 2.0 * ASIN(SQRT(LEAST(
          1.0,
          POWER(SIN(RADIANS(br."latitude"::double precision - ${latitude}) / 2.0), 2.0) +
          COS(RADIANS(${latitude})) *
          COS(RADIANS(br."latitude"::double precision)) *
          POWER(SIN(RADIANS(br."longitude"::double precision - ${longitude}) / 2.0), 2.0)
        ))) AS "distanceKm"
      FROM "businesses" b
      JOIN "branches" br ON br."business_id" = b."id"
      WHERE b."status" = 'active'
        AND br."is_active" = TRUE
    ),
    eligible AS (
      SELECT DISTINCT ON ("businessId")
        "businessId",
        "branchId",
        "distanceKm"
      FROM branch_distances
      WHERE "distanceKm" <= ${radiusKm}
      ORDER BY "businessId", "distanceKm", "branchId"
    ),
    page AS (
      SELECT "businessId", "branchId", "distanceKm"
      FROM eligible
      ORDER BY "distanceKm", "businessId"
      LIMIT ${limit} OFFSET ${offset}
    )
    SELECT
      page."businessId",
      page."branchId",
      page."distanceKm",
      totals."totalCount"
    FROM (SELECT COUNT(*)::bigint AS "totalCount" FROM eligible) totals
    LEFT JOIN page ON TRUE
    ORDER BY page."distanceKm" NULLS LAST, page."businessId"
  `;

  const total = Number(distanceRows[0]?.totalCount ?? 0n);
  const rows = distanceRows.filter(
    (row): row is NearbyDistanceRow & {
      businessId: string;
      branchId: string;
      distanceKm: number;
    } =>
      row.businessId !== null &&
      row.branchId !== null &&
      row.distanceKm !== null,
  );

  if (rows.length === 0) {
    return emptyNearbyResult(page, limit, radiusKm);
  }

  const businessIds = rows.map((row) => row.businessId);
  const branchIds = rows.map((row) => row.branchId);
  const now = new Date();
  const businesses = await prisma.business.findMany({
    where: { id: { in: businessIds }, status: "active" },
    select: {
      id: true,
      name: true,
      description: true,
      logo: true,
      branches: {
        where: { id: { in: branchIds }, isActive: true },
        select: {
          id: true,
          name: true,
          address: true,
          city: true,
          latitude: true,
          longitude: true,
          branchServices: {
            where: { isActive: true },
            select: {
              serviceId: true,
              service: {
                select: { id: true, name: true, description: true },
              },
              price: true,
              durationMinutes: true,
              queueEnabled: true,
              appointmentEnabled: true,
              queueSessions: {
                where: {
                  status: "open",
                  startsAt: { lte: now },
                  endsAt: { gt: now },
                },
                select: {
                  id: true,
                  status: true,
                  startsAt: true,
                  endsAt: true,
                  currentTokenNumber: true,
                  lastTokenNumber: true,
                },
              },
            },
          },
        },
      },
    },
  });

  const reviews = await prisma.review.groupBy({
    by: ["branchId"],
    where: { branchId: { in: branchIds } },
    _avg: { rating: true },
    _count: { _all: true },
  });
  const businessById = new Map(businesses.map((business) => [business.id, business]));
  const reviewByBranchId = new Map(reviews.map((review) => [review.branchId, review]));

  const items = rows.flatMap((row) => {
    const business = businessById.get(row.businessId);
    const branch = business?.branches.find(
      (candidate) => candidate.id === row.branchId,
    );
    if (!business || !branch) {
      return [];
    }

    const services = branch.branchServices.map((branchService) => ({
      id: branchService.service.id,
      name: branchService.service.name,
      description: branchService.service.description,
      price: branchService.price.toNumber(),
      durationMinutes: branchService.durationMinutes,
      queueEnabled: branchService.queueEnabled,
      appointmentEnabled: branchService.appointmentEnabled,
    }));
    const activeQueueSessions = branch.branchServices.flatMap(
      (branchService) =>
        branchService.queueEnabled
          ? branchService.queueSessions.map((session) => ({
              id: session.id,
              serviceId: branchService.serviceId,
              serviceName: branchService.service.name,
              status: session.status,
              startsAt: session.startsAt,
              endsAt: session.endsAt,
              currentTokenNumber: session.currentTokenNumber,
              lastTokenNumber: session.lastTokenNumber,
            }))
          : [],
    );
    const rating = reviewByBranchId.get(branch.id);

    return [
      {
        business: {
          id: business.id,
          name: business.name,
          description: business.description,
          logo: business.logo,
        },
        branch: {
          id: branch.id,
          name: branch.name,
          address: branch.address,
          city: branch.city,
          latitude: branch.latitude.toNumber(),
          longitude: branch.longitude.toNumber(),
          distanceKm: Math.round(row.distanceKm * 100) / 100,
        },
        rating: {
          average:
            rating?._avg.rating === null || rating?._avg.rating === undefined
              ? null
              : Math.round(rating._avg.rating * 10) / 10,
          reviewCount: rating?._count._all ?? 0,
        },
        services,
        activeQueueSessions,
      },
    ];
  });

  const totalPages = Math.ceil(total / limit);
  return {
    items,
    pagination: {
      page,
      limit,
      radiusKm,
      total,
      totalPages,
      hasNext: page < totalPages,
    },
  };
};

export const getActiveQueueForCustomer = async (userId: string) => {
  return getPrimaryCustomerActiveQueueEntry(userId);
};

export const getUpcomingAppointmentForCustomer = async (
  userId: string,
) => {
  const now = new Date();
  const appointment = await prisma.appointment.findFirst({
    where: {
      userId,
      status: "confirmed",
      scheduledStart: { gt: now },
    },
    orderBy: [{ scheduledStart: "asc" }, { id: "asc" }],
    select: {
      id: true,
      bookingNumber: true,
      status: true,
      scheduledStart: true,
      scheduledEnd: true,
      totalPrice: true,
      totalDurationMinutes: true,
      branch: {
        select: {
          id: true,
          name: true,
          address: true,
          city: true,
          business: {
            select: { id: true, name: true, logo: true },
          },
        },
      },
      appointmentServices: {
        orderBy: [{ serviceOrder: "asc" }, { id: "asc" }],
        select: {
          id: true,
          branchServiceId: true,
          serviceNameSnapshot: true,
          price: true,
          durationMinutes: true,
          serviceOrder: true,
          scheduledStart: true,
          scheduledEnd: true,
          branchService: {
            select: { service: { select: { id: true, name: true } } },
          },
        },
      },
    },
  });

  if (!appointment) {
    return null;
  }

  const { appointmentServices, totalPrice, totalDurationMinutes, ...appointmentDetails } =
    appointment;
  return {
    ...appointmentDetails,
    totalPrice:
      totalPrice.toNumber() > 0 || appointmentServices.length === 0
        ? totalPrice.toNumber()
        : appointmentServices.reduce((sum, s) => sum + s.price.toNumber(), 0),
    totalDurationMinutes:
      totalDurationMinutes > 0 || appointmentServices.length === 0
        ? totalDurationMinutes
        : appointmentServices.reduce((sum, s) => sum + s.durationMinutes, 0),
    services: appointmentServices.map((appointmentService) => ({
      id: appointmentService.branchService.service.id,
      appointmentServiceId: appointmentService.id,
      branchServiceId: appointmentService.branchServiceId,
      name:
        appointmentService.serviceNameSnapshot ||
        appointmentService.branchService.service.name,
      price: appointmentService.price.toNumber(),
      durationMinutes: appointmentService.durationMinutes,
      serviceOrder: appointmentService.serviceOrder,
      scheduledStart: appointmentService.scheduledStart,
      scheduledEnd: appointmentService.scheduledEnd,
    })),
  };
};

const getHomeNearbyBusinesses = async (query: HomeQuery) => {
  const {
    latitude,
    longitude,
    radiusKm = DEFAULT_RADIUS_KM,
    page = DEFAULT_PAGE,
    limit = DEFAULT_LIMIT,
  } = query;

  if (latitude === undefined || longitude === undefined) {
    return emptyNearbyResult(page, limit, radiusKm);
  }

  return listNearbyBusinesses({
    latitude,
    longitude,
    radiusKm,
    page,
    limit,
  });
};

export const getCustomerHomeDashboard = async (
  userId: string,
  query: HomeQuery,
) => {
  const customerPromise = prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, fullName: true },
  });
  const categoriesPromise = listActiveCategories();
  const nearbyBusinessesPromise = getHomeNearbyBusinesses(query);
  const activeQueuePromise = getActiveQueueForCustomer(userId);
  const upcomingAppointmentPromise = getUpcomingAppointmentForCustomer(userId);
  const unreadNotificationsPromise = prisma.notification.count({
    where: { userId, readAt: null },
  });

  const [
    customer,
    categories,
    nearbyBusinesses,
    activeQueue,
    upcomingAppointment,
    unreadNotificationCount,
  ] = await Promise.all([
    customerPromise,
    categoriesPromise,
    nearbyBusinessesPromise,
    activeQueuePromise,
    upcomingAppointmentPromise,
    unreadNotificationsPromise,
  ]);

  if (!customer) {
    return null;
  }

  return {
    customer: {
      id: customer.id,
      fullName: customer.fullName,
      firstName: customer.fullName.trim().split(/\s+/)[0] ?? "",
    },
    categories,
    nearbyBusinesses,
    activeQueue,
    upcomingAppointment,
    unreadNotificationCount,
  };
};
