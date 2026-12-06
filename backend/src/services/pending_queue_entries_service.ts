import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import type { PaginationQuery } from "../validators/discovery_validator.js";

const pendingEntrySelect = {
  id: true,
  entryType: true,
  status: true,
  createdAt: true,
  customer: {
    select: { fullName: true, phone: true },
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
  lane: {
    select: { id: true, name: true, kind: true },
  },
  sessionLane: {
    select: {
      session: {
        select: { id: true, status: true, openedAt: true },
      },
    },
  },
} satisfies Prisma.QueueEntrySelect;

export const listPendingQueueEntries = async (
  branchId: string,
  pagination: PaginationQuery,
) => {
  const where: Prisma.QueueEntryWhereInput = {
    branchId,
    status: "PENDING_APPROVAL",
  };
  const skip = (pagination.page - 1) * pagination.limit;

  const [items, total] = await prisma.$transaction([
    prisma.queueEntry.findMany({
      where,
      skip,
      take: pagination.limit,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: pendingEntrySelect,
    }),
    prisma.queueEntry.count({ where }),
  ]);

  const totalPages = Math.ceil(total / pagination.limit);
  return {
    items,
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages,
      hasNext: pagination.page < totalPages,
    },
  };
};
