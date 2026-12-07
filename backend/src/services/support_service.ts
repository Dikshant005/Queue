import { randomBytes } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import {
  QueueEntryStatus,
  SupportActorRole,
  SupportTicketEventAction,
  SupportTicketPriority,
  SupportTicketStatus,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import {
  notifySupportTicketClosed,
  notifySupportTicketCreated,
  notifySupportTicketReopened,
  notifySupportTicketStatusUpdated,
} from "./notification_events.js";
import type {
  AddSupportMessageBody,
  CreateSupportTicketBody,
  ListMySupportTicketsQuery,
  TicketTransitionReasonBody,
} from "../validators/support_validator.js";

/**
 * Future Attachment Integration Point:
 * Secure support attachments are currently disabled because no object-storage driver
 * or signed upload/download pipeline is configured in backend. Never persist untrusted
 * client URLs or raw filesystem paths into `support_tickets.attachment_url`.
 * When private object storage (e.g., S3/GCS with pre-signed URLs & MIME/size checks)
 * is added, introduce `support_attachments` linked to `ticket_id` + optional `message_id`
 * and enforce `ticket.userId === req.userId` before generating download URLs.
 */

const DEFAULT_REOPEN_WINDOW_DAYS = 7;

export const getSupportReopenWindowDays = (): number => {
  const raw = process.env.SUPPORT_REOPEN_WINDOW_DAYS?.trim();
  if (!raw) return DEFAULT_REOPEN_WINDOW_DAYS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_REOPEN_WINDOW_DAYS;
};

export type SupportTicketFailure =
  | "QUEUE_ENTRY_NOT_FOUND"
  | "APPOINTMENT_NOT_FOUND"
  | "REVIEW_NOT_FOUND"
  | "TICKET_NOT_FOUND"
  | "TICKET_NOT_OPEN_FOR_MESSAGES"
  | "INVALID_TICKET_STATUS_TRANSITION"
  | "REOPEN_WINDOW_EXPIRED"
  | "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD";

const LIVE_QUEUE_STATUSES: ReadonlySet<QueueEntryStatus> = new Set([
  QueueEntryStatus.PENDING_APPROVAL,
  QueueEntryStatus.WAITING,
  QueueEntryStatus.CALLED,
  QueueEntryStatus.READY_FOR_SERVICE,
  QueueEntryStatus.IN_SERVICE,
]);

const MESSAGE_ALLOWED_STATUSES: ReadonlySet<SupportTicketStatus> = new Set([
  SupportTicketStatus.OPEN,
  SupportTicketStatus.IN_PROGRESS,
  SupportTicketStatus.WAITING_FOR_CUSTOMER,
]);

const CLOSE_ALLOWED_STATUSES: ReadonlySet<SupportTicketStatus> = new Set([
  SupportTicketStatus.OPEN,
  SupportTicketStatus.IN_PROGRESS,
  SupportTicketStatus.WAITING_FOR_CUSTOMER,
  SupportTicketStatus.RESOLVED,
]);

const generateTicketNumber = (): string => {
  const now = new Date();
  const datePart = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}`;
  const randomPart = randomBytes(5).toString("hex").toUpperCase();
  return `SUP-${datePart}-${randomPart}`;
};

const ticketSummarySelect = {
  id: true,
  ticketNumber: true,
  subject: true,
  category: true,
  description: true,
  priority: true,
  status: true,
  businessId: true,
  branchId: true,
  queueEntryId: true,
  appointmentId: true,
  reviewId: true,
  resolvedAt: true,
  closedAt: true,
  reopenedAt: true,
  lastMessageAt: true,
  createdAt: true,
  updatedAt: true,
  business: {
    select: {
      id: true,
      name: true,
    },
  },
  branch: {
    select: {
      id: true,
      name: true,
    },
  },
  _count: {
    select: {
      messages: {
        where: { isInternalNote: false },
      },
    },
  },
} satisfies Prisma.SupportTicketSelect;

type TicketSummaryRow = Prisma.SupportTicketGetPayload<{
  select: typeof ticketSummarySelect;
}>;

const serializeTicketSummary = (row: TicketSummaryRow) => ({
  id: row.id,
  ticketNumber: row.ticketNumber,
  subject: row.subject,
  category: row.category,
  description: row.description,
  priority: row.priority,
  status: row.status,
  relatedEntity: row.queueEntryId
    ? { type: "QUEUE_ENTRY" as const, id: row.queueEntryId }
    : row.appointmentId
      ? { type: "APPOINTMENT" as const, id: row.appointmentId }
      : row.reviewId
        ? { type: "REVIEW" as const, id: row.reviewId }
        : null,
  business: row.business,
  branch: row.branch,
  messageCount: row._count.messages,
  resolvedAt: row.resolvedAt,
  closedAt: row.closedAt,
  reopenedAt: row.reopenedAt,
  lastMessageAt: row.lastMessageAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const loadCustomerTicketDetail = async (
  client: Prisma.TransactionClient | typeof prisma,
  userId: string,
  ticketId: string,
) => {
  const ticket = await client.supportTicket.findFirst({
    where: { id: ticketId, userId },
    select: {
      ...ticketSummarySelect,
      messages: {
        where: { isInternalNote: false },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          senderRole: true,
          message: true,
          createdAt: true,
        },
      },
      events: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          action: true,
          previousStatus: true,
          newStatus: true,
          actorRole: true,
          createdAt: true,
        },
      },
    },
  });
  if (!ticket) return null;

  return {
    ...serializeTicketSummary(ticket),
    messages: ticket.messages.map((msg) => ({
      id: msg.id,
      senderRole: msg.senderRole,
      message: msg.message,
      createdAt: msg.createdAt,
    })),
    events: ticket.events,
  };
};

const determineServerPriority = (
  category: CreateSupportTicketBody["category"],
  isActiveInteraction: boolean,
): SupportTicketPriority => {
  if (category === "QUEUE_ISSUE" || category === "APPOINTMENT_ISSUE") {
    return isActiveInteraction
      ? SupportTicketPriority.HIGH
      : SupportTicketPriority.MEDIUM;
  }
  if (
    category === "PAYMENT_OR_BILLING" ||
    category === "ACCOUNT_ISSUE" ||
    category === "REVIEW_DISPUTE"
  ) {
    return SupportTicketPriority.MEDIUM;
  }
  return SupportTicketPriority.LOW;
};

const isUniqueViolation = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const err = error as {
    code?: unknown;
    message?: unknown;
    cause?: unknown;
    meta?: { driverAdapterError?: { cause?: { code?: unknown } } };
  };
  if (err.code === "P2002" || err.code === "23505") return true;
  if (err.meta?.driverAdapterError?.cause?.code === "23505") return true;
  if (err.cause && isUniqueViolation(err.cause)) return true;
  return (
    typeof err.message === "string" && err.message.includes("uq_support_")
  );
};

export const createCustomerSupportTicket = async (
  userId: string,
  body: CreateSupportTicketBody,
): Promise<
  | {
      status: "OK";
      created: boolean;
      data: NonNullable<Awaited<ReturnType<typeof loadCustomerTicketDetail>>>;
    }
  | { status: SupportTicketFailure }
> => {
  try {
    return await prisma.$transaction(async (transaction) => {
      if (body.idempotencyKey) {
        const existing = await transaction.supportTicket.findFirst({
          where: { userId, idempotencyKey: body.idempotencyKey },
          select: {
            id: true,
            subject: true,
            category: true,
            description: true,
            queueEntryId: true,
            appointmentId: true,
            reviewId: true,
          },
        });
        if (existing) {
          const matchesPayload =
            existing.subject === body.subject &&
            existing.category === body.category &&
            existing.description === body.description &&
            (existing.queueEntryId ?? undefined) === body.queueEntryId &&
            (existing.appointmentId ?? undefined) === body.appointmentId &&
            (existing.reviewId ?? undefined) === body.reviewId;
          if (!matchesPayload) {
            return {
              status: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD" as const,
            };
          }
          const detail = await loadCustomerTicketDetail(
            transaction,
            userId,
            existing.id,
          );
          if (!detail) return { status: "TICKET_NOT_FOUND" as const };
          return { status: "OK" as const, created: false, data: detail };
        }
      }

      let businessId: string | null = null;
      let branchId: string | null = null;
      let isActiveInteraction = false;

      if (body.queueEntryId) {
        const entry = await transaction.queueEntry.findFirst({
          where: { id: body.queueEntryId, customerId: userId },
          select: {
            id: true,
            branchId: true,
            status: true,
            branch: { select: { businessId: true } },
          },
        });
        if (!entry) return { status: "QUEUE_ENTRY_NOT_FOUND" as const };
        branchId = entry.branchId;
        businessId = entry.branch.businessId;
        isActiveInteraction = LIVE_QUEUE_STATUSES.has(entry.status);
      } else if (body.appointmentId) {
        const appointment = await transaction.appointment.findFirst({
          where: { id: body.appointmentId, userId },
          select: {
            id: true,
            branchId: true,
            status: true,
            scheduledStart: true,
            branch: { select: { businessId: true } },
          },
        });
        if (!appointment) return { status: "APPOINTMENT_NOT_FOUND" as const };
        branchId = appointment.branchId;
        businessId = appointment.branch.businessId;
        isActiveInteraction =
          appointment.status === "confirmed" &&
          appointment.scheduledStart.getTime() >= Date.now() - 86_400_000;
      } else if (body.reviewId) {
        const review = await transaction.review.findFirst({
          where: { id: body.reviewId, userId, deletedAt: null },
          select: {
            id: true,
            branchId: true,
            branch: { select: { businessId: true } },
          },
        });
        if (!review) return { status: "REVIEW_NOT_FOUND" as const };
        branchId = review.branchId;
        businessId = review.branch.businessId;
      }

      const priority = determineServerPriority(
        body.category,
        isActiveInteraction,
      );
      const now = new Date();
      const created = await transaction.supportTicket.create({
        data: {
          userId,
          ticketNumber: generateTicketNumber(),
          subject: body.subject,
          category: body.category,
          description: body.description,
          priority,
          status: SupportTicketStatus.OPEN,
          businessId,
          branchId,
          queueEntryId: body.queueEntryId ?? null,
          appointmentId: body.appointmentId ?? null,
          reviewId: body.reviewId ?? null,
          idempotencyKey: body.idempotencyKey ?? null,
          lastMessageAt: now,
        },
        select: { id: true, ticketNumber: true },
      });

      // Record initial description as the opening message in conversation history
      await transaction.supportMessage.create({
        data: {
          ticketId: created.id,
          senderUserId: userId,
          senderRole: SupportActorRole.CUSTOMER,
          isInternalNote: false,
          message: body.description,
          createdAt: now,
        },
      });

      await transaction.supportTicketEvent.create({
        data: {
          ticketId: created.id,
          action: SupportTicketEventAction.CREATED,
          previousStatus: null,
          newStatus: SupportTicketStatus.OPEN,
          actorRole: SupportActorRole.CUSTOMER,
          actorUserId: userId,
          metadata: {
            category: body.category,
            priority,
            ...(body.queueEntryId ? { queueEntryId: body.queueEntryId } : {}),
            ...(body.appointmentId
              ? { appointmentId: body.appointmentId }
              : {}),
            ...(body.reviewId ? { reviewId: body.reviewId } : {}),
          },
        },
      });

      await notifySupportTicketCreated(transaction, {
        userId,
        ticketId: created.id,
        ticketNumber: created.ticketNumber,
        subject: body.subject,
        businessId,
        branchId,
      });

      const detail = await loadCustomerTicketDetail(
        transaction,
        userId,
        created.id,
      );
      if (!detail) return { status: "TICKET_NOT_FOUND" as const };

      return { status: "OK" as const, created: true, data: detail };
    });
  } catch (error) {
    if (body.idempotencyKey && isUniqueViolation(error)) {
      const existing = await prisma.supportTicket.findFirst({
        where: { userId, idempotencyKey: body.idempotencyKey },
        select: { id: true },
      });
      if (existing) {
        const detail = await loadCustomerTicketDetail(
          prisma,
          userId,
          existing.id,
        );
        if (detail) {
          return { status: "OK", created: false, data: detail };
        }
      }
    }
    throw error;
  }
};

export const listCustomerSupportTickets = async (
  userId: string,
  query: ListMySupportTicketsQuery,
) => {
  const where: Prisma.SupportTicketWhereInput = {
    userId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.category ? { category: query.category } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.supportTicket.count({ where }),
    prisma.supportTicket.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: [{ lastMessageAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      select: ticketSummarySelect,
    }),
  ]);

  const totalPages = Math.ceil(total / query.limit);
  return {
    items: rows.map(serializeTicketSummary),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
    },
  };
};

export const getCustomerSupportTicketDetail = async (
  userId: string,
  ticketId: string,
) => loadCustomerTicketDetail(prisma, userId, ticketId);

const lockOwnedTicket = async (
  transaction: Prisma.TransactionClient,
  userId: string,
  ticketId: string,
) => {
  const rows = await transaction.$queryRaw<
    Array<{
      id: string;
      ticket_number: string;
      status: SupportTicketStatus;
      closed_at: Date | null;
      business_id: string | null;
      branch_id: string | null;
    }>
  >`
    SELECT
      "id",
      "ticket_number",
      "status",
      "closed_at",
      "business_id",
      "branch_id"
    FROM "support_tickets"
    WHERE "id" = ${ticketId}::uuid
      AND "user_id" = ${userId}::uuid
    FOR UPDATE
  `;
  return rows[0] ?? null;
};

export const addCustomerSupportMessage = async (
  userId: string,
  ticketId: string,
  body: AddSupportMessageBody,
): Promise<
  | {
      status: "OK";
      created: boolean;
      data: {
        message: {
          id: string;
          senderRole: SupportActorRole;
          message: string;
          createdAt: Date;
        };
        ticketStatus: SupportTicketStatus;
      };
    }
  | { status: SupportTicketFailure }
> => {
  try {
    return await prisma.$transaction(async (transaction) => {
      const ticket = await lockOwnedTicket(transaction, userId, ticketId);
      if (!ticket) return { status: "TICKET_NOT_FOUND" as const };

      if (body.idempotencyKey) {
        const existing = await transaction.supportMessage.findFirst({
          where: {
            ticketId: ticket.id,
            idempotencyKey: body.idempotencyKey,
            senderRole: SupportActorRole.CUSTOMER,
          },
          select: {
            id: true,
            senderRole: true,
            message: true,
            createdAt: true,
          },
        });
        if (existing) {
          if (existing.message !== body.message) {
            return {
              status: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD" as const,
            };
          }
          return {
            status: "OK" as const,
            created: false,
            data: { message: existing, ticketStatus: ticket.status },
          };
        }
      }

      if (!MESSAGE_ALLOWED_STATUSES.has(ticket.status)) {
        return { status: "TICKET_NOT_OPEN_FOR_MESSAGES" as const };
      }

      const now = new Date();
      const message = await transaction.supportMessage.create({
        data: {
          ticketId: ticket.id,
          senderUserId: userId,
          senderRole: SupportActorRole.CUSTOMER,
          isInternalNote: false,
          idempotencyKey: body.idempotencyKey ?? null,
          message: body.message,
          createdAt: now,
        },
        select: {
          id: true,
          senderRole: true,
          message: true,
          createdAt: true,
        },
      });

      const nextStatus =
        ticket.status === SupportTicketStatus.WAITING_FOR_CUSTOMER
          ? SupportTicketStatus.IN_PROGRESS
          : ticket.status;

      await transaction.supportTicket.update({
        where: { id: ticket.id },
        data: {
          status: nextStatus,
          lastMessageAt: now,
        },
      });

      await transaction.supportTicketEvent.create({
        data: {
          ticketId: ticket.id,
          action: SupportTicketEventAction.MESSAGE_ADDED,
          previousStatus: ticket.status,
          newStatus: nextStatus,
          actorRole: SupportActorRole.CUSTOMER,
          actorUserId: userId,
          metadata: { messageId: message.id },
        },
      });

      if (nextStatus !== ticket.status) {
        const statusEvent = await transaction.supportTicketEvent.create({
          data: {
            ticketId: ticket.id,
            action: SupportTicketEventAction.STATUS_CHANGED,
            previousStatus: ticket.status,
            newStatus: nextStatus,
            actorRole: SupportActorRole.CUSTOMER,
            actorUserId: userId,
            metadata: { reason: "customer_reply" },
          },
          select: { id: true },
        });
        await notifySupportTicketStatusUpdated(transaction, {
          userId,
          ticketId: ticket.id,
          ticketNumber: ticket.ticket_number,
          newStatus: nextStatus,
          eventId: statusEvent.id,
          businessId: ticket.business_id,
          branchId: ticket.branch_id,
        });
      }

      return {
        status: "OK" as const,
        created: true,
        data: { message, ticketStatus: nextStatus },
      };
    });
  } catch (error) {
    if (body.idempotencyKey && isUniqueViolation(error)) {
      const existing = await prisma.supportMessage.findFirst({
        where: {
          ticketId,
          idempotencyKey: body.idempotencyKey,
          senderRole: SupportActorRole.CUSTOMER,
        },
        select: {
          id: true,
          senderRole: true,
          message: true,
          createdAt: true,
          ticket: { select: { status: true } },
        },
      });
      if (existing) {
        return {
          status: "OK",
          created: false,
          data: {
            message: {
              id: existing.id,
              senderRole: existing.senderRole,
              message: existing.message,
              createdAt: existing.createdAt,
            },
            ticketStatus: existing.ticket.status,
          },
        };
      }
    }
    throw error;
  }
};

export const closeCustomerSupportTicket = async (
  userId: string,
  ticketId: string,
  body: TicketTransitionReasonBody,
): Promise<
  | {
      status: "OK";
      data: NonNullable<Awaited<ReturnType<typeof loadCustomerTicketDetail>>>;
    }
  | { status: SupportTicketFailure }
> =>
  prisma.$transaction(async (transaction) => {
    const ticket = await lockOwnedTicket(transaction, userId, ticketId);
    if (!ticket) return { status: "TICKET_NOT_FOUND" as const };

    if (!CLOSE_ALLOWED_STATUSES.has(ticket.status)) {
      return { status: "INVALID_TICKET_STATUS_TRANSITION" as const };
    }

    const now = new Date();
    await transaction.supportTicket.update({
      where: { id: ticket.id },
      data: {
        status: SupportTicketStatus.CLOSED,
        closedAt: now,
      },
    });

    const event = await transaction.supportTicketEvent.create({
      data: {
        ticketId: ticket.id,
        action: SupportTicketEventAction.CLOSED,
        previousStatus: ticket.status,
        newStatus: SupportTicketStatus.CLOSED,
        actorRole: SupportActorRole.CUSTOMER,
        actorUserId: userId,
        metadata: body.reason ? { reason: body.reason } : undefined,
      },
      select: { id: true },
    });

    await notifySupportTicketClosed(transaction, {
      userId,
      ticketId: ticket.id,
      ticketNumber: ticket.ticket_number,
      eventId: event.id,
      businessId: ticket.business_id,
      branchId: ticket.branch_id,
    });

    const detail = await loadCustomerTicketDetail(transaction, userId, ticket.id);
    if (!detail) return { status: "TICKET_NOT_FOUND" as const };
    return { status: "OK" as const, data: detail };
  });

export const reopenCustomerSupportTicket = async (
  userId: string,
  ticketId: string,
  body: TicketTransitionReasonBody,
): Promise<
  | {
      status: "OK";
      data: NonNullable<Awaited<ReturnType<typeof loadCustomerTicketDetail>>>;
    }
  | { status: SupportTicketFailure }
> =>
  prisma.$transaction(async (transaction) => {
    const ticket = await lockOwnedTicket(transaction, userId, ticketId);
    if (!ticket) return { status: "TICKET_NOT_FOUND" as const };

    if (ticket.status !== SupportTicketStatus.CLOSED) {
      return { status: "INVALID_TICKET_STATUS_TRANSITION" as const };
    }

    const now = new Date();
    const reopenWindowMs = getSupportReopenWindowDays() * 86_400_000;
    if (
      !ticket.closed_at ||
      now.getTime() - ticket.closed_at.getTime() > reopenWindowMs
    ) {
      return { status: "REOPEN_WINDOW_EXPIRED" as const };
    }

    await transaction.supportTicket.update({
      where: { id: ticket.id },
      data: {
        status: SupportTicketStatus.OPEN,
        closedAt: null,
        reopenedAt: now,
      },
    });

    const event = await transaction.supportTicketEvent.create({
      data: {
        ticketId: ticket.id,
        action: SupportTicketEventAction.REOPENED,
        previousStatus: SupportTicketStatus.CLOSED,
        newStatus: SupportTicketStatus.OPEN,
        actorRole: SupportActorRole.CUSTOMER,
        actorUserId: userId,
        metadata: body.reason ? { reason: body.reason } : undefined,
      },
      select: { id: true },
    });

    await notifySupportTicketReopened(transaction, {
      userId,
      ticketId: ticket.id,
      ticketNumber: ticket.ticket_number,
      eventId: event.id,
      businessId: ticket.business_id,
      branchId: ticket.branch_id,
    });

    const detail = await loadCustomerTicketDetail(transaction, userId, ticket.id);
    if (!detail) return { status: "TICKET_NOT_FOUND" as const };
    return { status: "OK" as const, data: detail };
  });
