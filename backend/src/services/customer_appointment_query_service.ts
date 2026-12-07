import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import type { PaginationQuery } from "../validators/discovery_validator.js";

export const TERMINAL_APPOINTMENT_STATUSES = [
  "completed",
  "cancelled",
  "no_show",
] as const;

const customerAppointmentSelect = {
  id: true,
  bookingNumber: true,
  status: true,
  scheduledStart: true,
  scheduledEnd: true,
  totalPrice: true,
  totalDurationMinutes: true,
  cancellationReason: true,
  cancellationNotes: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  branch: {
    select: {
      id: true,
      name: true,
      address: true,
      city: true,
      phone: true,
      appointmentConfiguration: {
        select: {
          timezone: true,
          cancellationCutoffMinutes: true,
          reschedulingCutoffMinutes: true,
        },
      },
      business: {
        select: {
          id: true,
          name: true,
          logo: true,
        },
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
        select: {
          service: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
      queueEntry: {
        select: {
          id: true,
          status: true,
          approvedAt: true,
          createdAt: true,
          token: {
            select: {
              tokenDisplay: true,
              status: true,
            },
          },
        },
      },
    },
  },
} satisfies Prisma.AppointmentSelect;

export type CustomerAppointmentRecord = Prisma.AppointmentGetPayload<{
  select: typeof customerAppointmentSelect;
}>;

const serializeAppointment = (
  record: CustomerAppointmentRecord,
  options: { includeCheckIn?: boolean } = {},
) => {
  const servicesSumCents = record.appointmentServices.reduce(
    (sum, svc) => sum + Math.round(svc.price.toNumber() * 100),
    0,
  );
  const servicesSumDuration = record.appointmentServices.reduce(
    (sum, svc) => sum + svc.durationMinutes,
    0,
  );
  const storedTotalPrice = record.totalPrice.toNumber();
  const totalPrice =
    storedTotalPrice > 0 || record.appointmentServices.length === 0
      ? storedTotalPrice
      : servicesSumCents / 100;
  const totalDurationMinutes =
    record.totalDurationMinutes > 0 || record.appointmentServices.length === 0
      ? record.totalDurationMinutes
      : servicesSumDuration;

  return {
    id: record.id,
    bookingNumber: record.bookingNumber,
    status: record.status,
    scheduledStart: record.scheduledStart,
    scheduledEnd: record.scheduledEnd,
    totalPrice,
    totalDurationMinutes,
    cancellationReason: record.cancellationReason,
    cancellationNotes: record.cancellationNotes,
    cancelledAt: record.cancelledAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    branch: {
      id: record.branch.id,
      name: record.branch.name,
      address: record.branch.address,
      city: record.branch.city,
      phone: record.branch.phone,
      timezone: record.branch.appointmentConfiguration?.timezone ?? null,
      business: {
        id: record.branch.business.id,
        name: record.branch.business.name,
        logo: record.branch.business.logo,
      },
    },
    services: record.appointmentServices.map((svc) => {
      const base = {
        id: svc.id,
        branchServiceId: svc.branchServiceId,
        serviceId: svc.branchService.service.id,
        name: svc.serviceNameSnapshot || svc.branchService.service.name,
        price: svc.price.toNumber(),
        durationMinutes: svc.durationMinutes,
        serviceOrder: svc.serviceOrder,
        scheduledStart: svc.scheduledStart,
        scheduledEnd: svc.scheduledEnd,
      };
      if (!options.includeCheckIn) {
        return base;
      }
      return {
        ...base,
        checkedIn: svc.queueEntry !== null,
        checkIn: svc.queueEntry
          ? {
              queueEntryId: svc.queueEntry.id,
              status: svc.queueEntry.status,
              checkedInAt:
                svc.queueEntry.approvedAt ?? svc.queueEntry.createdAt,
              token: svc.queueEntry.token
                ? {
                    tokenDisplay: svc.queueEntry.token.tokenDisplay,
                    status: svc.queueEntry.token.status,
                  }
                : null,
            }
          : null,
      };
    }),
  };
};

export type CustomerAppointmentSummary = ReturnType<
  typeof serializeAppointment
>;

type PageIdRow = {
  id: string | null;
  totalCount: bigint;
};

/** Loads one customer-scoped appointment serialized for customer responses. */
export const loadCustomerAppointmentById = async (
  client: Pick<Prisma.TransactionClient, "appointment">,
  customerId: string,
  appointmentId: string,
  options: { includeCheckIn?: boolean } = {},
) => {
  const record = await client.appointment.findFirst({
    where: { id: appointmentId, userId: customerId },
    select: customerAppointmentSelect,
  });
  if (!record) return null;
  return serializeAppointment(record, options);
};

/** Returns customer appointment detail scoped by ownership, hiding staff/audit data. */
export const getCustomerAppointmentDetail = async (
  customerId: string,
  appointmentId: string,
) => {
  return loadCustomerAppointmentById(prisma, customerId, appointmentId, {
    includeCheckIn: true,
  });
};

/** Lists paginated active/confirmed appointments for the authenticated customer, earliest first. */
export const listCustomerAppointments = async (
  customerId: string,
  pagination: PaginationQuery,
) => {
  const offset = (pagination.page - 1) * pagination.limit;
  const pageRows = await prisma.$queryRaw<PageIdRow[]>`
    WITH filtered AS (
      SELECT "id", "scheduled_start"
      FROM "appointments"
      WHERE "user_id" = ${customerId}::uuid
        AND "status" = 'confirmed'
    ),
    totals AS (
      SELECT COUNT(*) AS "totalCount" FROM filtered
    ),
    paged AS (
      SELECT "id", "scheduled_start"
      FROM filtered
      ORDER BY "scheduled_start" ASC, "id" ASC
      LIMIT ${pagination.limit}
      OFFSET ${offset}
    )
    SELECT
      totals."totalCount",
      paged."id"
    FROM totals
    LEFT JOIN paged ON TRUE
    ORDER BY
      paged."scheduled_start" ASC NULLS LAST,
      paged."id" ASC NULLS LAST
  `;

  return hydratePagedAppointments(customerId, pagination, pageRows);
};

/** Lists paginated terminal appointments for the authenticated customer, newest first. */
export const listCustomerAppointmentHistory = async (
  customerId: string,
  pagination: PaginationQuery,
) => {
  const offset = (pagination.page - 1) * pagination.limit;
  const pageRows = await prisma.$queryRaw<PageIdRow[]>`
    WITH filtered AS (
      SELECT
        "id",
        COALESCE("cancelled_at", "scheduled_end", "created_at") AS "sort_at",
        "scheduled_start",
        "created_at"
      FROM "appointments"
      WHERE "user_id" = ${customerId}::uuid
        AND "status" IN ('completed', 'cancelled', 'no_show')
    ),
    totals AS (
      SELECT COUNT(*) AS "totalCount" FROM filtered
    ),
    paged AS (
      SELECT "id", "sort_at", "scheduled_start", "created_at"
      FROM filtered
      ORDER BY "sort_at" DESC, "scheduled_start" DESC, "created_at" DESC, "id" DESC
      LIMIT ${pagination.limit}
      OFFSET ${offset}
    )
    SELECT
      totals."totalCount",
      paged."id"
    FROM totals
    LEFT JOIN paged ON TRUE
    ORDER BY
      paged."sort_at" DESC NULLS LAST,
      paged."scheduled_start" DESC NULLS LAST,
      paged."created_at" DESC NULLS LAST,
      paged."id" DESC NULLS LAST
  `;

  return hydratePagedAppointments(customerId, pagination, pageRows);
};

const hydratePagedAppointments = async (
  customerId: string,
  pagination: PaginationQuery,
  pageRows: PageIdRow[],
) => {
  const total = Number(pageRows[0]?.totalCount ?? 0n);
  const totalPages = Math.ceil(total / pagination.limit);
  const hasNext = pagination.page < totalPages;
  const orderedIds = pageRows
    .map((row) => row.id)
    .filter((id): id is string => id !== null);

  if (orderedIds.length === 0) {
    return {
      items: [] as CustomerAppointmentSummary[],
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages,
        hasNext,
      },
    };
  }

  const records = await prisma.appointment.findMany({
    where: {
      id: { in: orderedIds },
      userId: customerId,
    },
    select: customerAppointmentSelect,
  });
  const byId = new Map(
    records.map((record) => [record.id, serializeAppointment(record)]),
  );
  const items = orderedIds
    .map((id) => byId.get(id))
    .filter((item): item is CustomerAppointmentSummary => item !== undefined);

  return {
    items,
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages,
      hasNext,
    },
  };
};
