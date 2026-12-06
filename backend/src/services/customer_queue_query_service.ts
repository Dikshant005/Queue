import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import type { PaginationQuery } from "../validators/discovery_validator.js";

export const ACTIVE_QUEUE_ENTRY_STATUSES = [
  "PENDING_APPROVAL",
  "WAITING",
  "CALLED",
  "READY_FOR_SERVICE",
  "IN_SERVICE",
] as const;

export const TERMINAL_QUEUE_ENTRY_STATUSES = [
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "DECLINED",
] as const;

const customerQueueEntrySelect = {
  id: true,
  entryType: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  approvedAt: true,
  declinedAt: true,
  declineReason: true,
  calledAt: true,
  presenceConfirmationDeadlineAt: true,
  presenceConfirmedAt: true,
  serviceStartedAt: true,
  completedAt: true,
  cancelledAt: true,
  cancellationReason: true,
  noShowAt: true,
  branch: {
    select: {
      id: true,
      name: true,
      address: true,
      city: true,
      business: {
        select: {
          id: true,
          name: true,
          logo: true,
        },
      },
    },
  },
  lane: {
    select: {
      id: true,
      kind: true,
      name: true,
    },
  },
  sessionLane: {
    select: {
      session: {
        select: {
          id: true,
          status: true,
          startsAt: true,
          endsAt: true,
          openedAt: true,
          closedAt: true,
        },
      },
    },
  },
  services: {
    orderBy: { serviceOrder: "asc" },
    select: {
      branchServiceId: true,
      serviceNameSnapshot: true,
      servicePriceSnapshot: true,
      durationMinutesSnapshot: true,
      serviceOrder: true,
    },
  },
  token: {
    select: {
      id: true,
      tokenNumber: true,
      tokenLetter: true,
      tokenDisplay: true,
      status: true,
      joinedAt: true,
      calledAt: true,
      completedAt: true,
    },
  },
  appointmentService: {
    select: {
      id: true,
      appointment: {
        select: {
          id: true,
          bookingNumber: true,
          scheduledStart: true,
          scheduledEnd: true,
        },
      },
    },
  },
} satisfies Prisma.QueueEntrySelect;

type CustomerQueueEntryRecord = Prisma.QueueEntryGetPayload<{
  select: typeof customerQueueEntrySelect;
}>;

export type CustomerQueueEntryItem = ReturnType<
  typeof toCustomerQueueEntryResponse
>;

type HistoryPageRow = {
  id: string | null;
  totalCount: bigint;
};

const toCustomerQueueEntryResponse = (record: CustomerQueueEntryRecord) => ({
  id: record.id,
  entryType: record.entryType,
  status: record.status,
  branch: {
    id: record.branch.id,
    name: record.branch.name,
    address: record.branch.address,
    city: record.branch.city,
    business: {
      id: record.branch.business.id,
      name: record.branch.business.name,
      logo: record.branch.business.logo,
    },
  },
  lane: {
    id: record.lane.id,
    kind: record.lane.kind,
    name: record.lane.name,
  },
  session: {
    id: record.sessionLane.session.id,
    status: record.sessionLane.session.status,
    startsAt: record.sessionLane.session.startsAt,
    endsAt: record.sessionLane.session.endsAt,
    openedAt: record.sessionLane.session.openedAt,
    closedAt: record.sessionLane.session.closedAt,
  },
  services: record.services.map((service) => ({
    branchServiceId: service.branchServiceId,
    name: service.serviceNameSnapshot,
    price: service.servicePriceSnapshot.toNumber(),
    durationMinutes: service.durationMinutesSnapshot,
    order: service.serviceOrder,
  })),
  token: record.token
    ? {
        id: record.token.id,
        tokenNumber: record.token.tokenNumber,
        tokenLetter: record.token.tokenLetter,
        tokenDisplay: record.token.tokenDisplay,
        status: record.token.status,
        joinedAt: record.token.joinedAt,
        calledAt: record.token.calledAt,
        completedAt: record.token.completedAt,
      }
    : null,
  appointment: record.appointmentService
    ? {
        appointmentServiceId: record.appointmentService.id,
        appointmentId: record.appointmentService.appointment.id,
        bookingNumber: record.appointmentService.appointment.bookingNumber,
        scheduledStart: record.appointmentService.appointment.scheduledStart,
        scheduledEnd: record.appointmentService.appointment.scheduledEnd,
      }
    : null,
  presenceConfirmationDeadlineAt:
    record.status === "CALLED" ? record.presenceConfirmationDeadlineAt : null,
  declineReason: record.declineReason,
  cancellationReason: record.cancellationReason,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  approvedAt: record.approvedAt,
  declinedAt: record.declinedAt,
  calledAt: record.calledAt,
  presenceConfirmedAt: record.presenceConfirmedAt,
  serviceStartedAt: record.serviceStartedAt,
  completedAt: record.completedAt,
  cancelledAt: record.cancelledAt,
  noShowAt: record.noShowAt,
});

export const listCustomerActiveQueueEntries = async (customerId: string) => {
  const entries = await prisma.queueEntry.findMany({
    where: {
      customerId,
      status: { in: [...ACTIVE_QUEUE_ENTRY_STATUSES] },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: customerQueueEntrySelect,
  });

  return {
    items: entries.map(toCustomerQueueEntryResponse),
  };
};

export const getPrimaryCustomerActiveQueueEntry = async (
  customerId: string,
) => {
  const entry = await prisma.queueEntry.findFirst({
    where: {
      customerId,
      status: { in: [...ACTIVE_QUEUE_ENTRY_STATUSES] },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: customerQueueEntrySelect,
  });

  if (!entry) {
    return null;
  }

  const serialized = toCustomerQueueEntryResponse(entry);
  return {
    ...serialized,
    tokenDisplay: serialized.token?.tokenDisplay ?? null,
  };
};

export const getCustomerQueueEntryDetail = async (
  customerId: string,
  entryId: string,
) => {
  const entry = await prisma.queueEntry.findFirst({
    where: {
      id: entryId,
      customerId,
    },
    select: customerQueueEntrySelect,
  });

  if (!entry) {
    return null;
  }

  return toCustomerQueueEntryResponse(entry);
};

export const listCustomerQueueHistory = async (
  customerId: string,
  pagination: PaginationQuery,
) => {
  const offset = (pagination.page - 1) * pagination.limit;
  const pageRows = await prisma.$queryRaw<HistoryPageRow[]>`
    WITH filtered AS (
      SELECT
        "id",
        COALESCE(
          "completed_at",
          "cancelled_at",
          "no_show_at",
          "declined_at",
          "updated_at",
          "created_at"
        ) AS "terminal_at",
        "created_at"
      FROM "queue_entries"
      WHERE "customer_id" = ${customerId}::uuid
        AND "status" IN (
          'COMPLETED'::"QueueEntryStatus",
          'CANCELLED'::"QueueEntryStatus",
          'NO_SHOW'::"QueueEntryStatus",
          'DECLINED'::"QueueEntryStatus"
        )
    ),
    totals AS (
      SELECT COUNT(*) AS "totalCount" FROM filtered
    ),
    paged AS (
      SELECT "id", "terminal_at", "created_at"
      FROM filtered
      ORDER BY "terminal_at" DESC, "created_at" DESC, "id" DESC
      LIMIT ${pagination.limit}
      OFFSET ${offset}
    )
    SELECT
      totals."totalCount",
      paged."id"
    FROM totals
    LEFT JOIN paged ON TRUE
    ORDER BY
      paged."terminal_at" DESC NULLS LAST,
      paged."created_at" DESC NULLS LAST,
      paged."id" DESC NULLS LAST
  `;

  const total = Number(pageRows[0]?.totalCount ?? 0n);
  const totalPages = Math.ceil(total / pagination.limit);
  const hasNext = pagination.page < totalPages;
  const orderedIds = pageRows
    .map((row) => row.id)
    .filter((id): id is string => id !== null);

  if (orderedIds.length === 0) {
    return {
      items: [],
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages,
        hasNext,
      },
    };
  }

  const records = await prisma.queueEntry.findMany({
    where: {
      id: { in: orderedIds },
      customerId,
    },
    select: customerQueueEntrySelect,
  });
  const byId = new Map(
    records.map((record) => [record.id, toCustomerQueueEntryResponse(record)]),
  );
  const items = orderedIds
    .map((id) => byId.get(id))
    .filter((item): item is CustomerQueueEntryItem => item !== undefined);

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
