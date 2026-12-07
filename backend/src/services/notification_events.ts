import type { Prisma } from "../../generated/prisma/client.js";
import { enqueueNotificationInTx } from "./notification_service.js";

const resolveBranchMeta = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
): Promise<{ name: string; businessId: string | null }> => {
  const branch = await transaction.branch.findUnique({
    where: { id: branchId },
    select: { name: true, businessId: true },
  });
  return {
    name: branch?.name ?? "the branch",
    businessId: branch?.businessId ?? null,
  };
};

type QueueNotifBase = {
  userId: string;
  branchId: string;
  queueEntryId: string;
};

export const notifyQueueRequestApproved = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase,
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_REQUEST_APPROVED",
    title: "Queue request approved",
    message: `Your queue request at ${branch.name} has been approved.`,
    idempotencyKey: `notif:queue:${input.queueEntryId}:APPROVED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueueRequestDeclined = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { reason?: string | null },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  const message =
    input.reason === "BRANCH_CLOSED"
      ? `Your queue request at ${branch.name} was declined because the branch is closing.`
      : input.reason
        ? `Your queue request at ${branch.name} was declined: ${input.reason}`
        : `Your queue request at ${branch.name} was declined.`;
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_REQUEST_DECLINED",
    title: "Queue request declined",
    message,
    idempotencyKey: `notif:queue:${input.queueEntryId}:DECLINED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueueTokenIssued = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { tokenId: string; tokenDisplay: string },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_TOKEN_ISSUED",
    title: "Queue token issued",
    message: `Your token ${input.tokenDisplay} at ${branch.name} has been issued.`,
    idempotencyKey: `notif:queue:${input.queueEntryId}:TOKEN_ISSUED:${input.tokenId}`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      tokenDisplay: input.tokenDisplay,
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueueTokenCalled = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { tokenDisplay: string; skipCount: number },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_TOKEN_CALLED",
    title: `Token ${input.tokenDisplay} called`,
    message: `Your token ${input.tokenDisplay} is being called at ${branch.name}. Please confirm presence.`,
    idempotencyKey: `notif:queue:${input.queueEntryId}:CALLED:${input.skipCount}`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      tokenDisplay: input.tokenDisplay,
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueueTokenSkipped = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { tokenDisplay: string; skipCount: number },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_TOKEN_SKIPPED",
    title: "Queue turn skipped",
    message: `Token ${input.tokenDisplay} at ${branch.name} was moved back to the queue.`,
    idempotencyKey: `notif:queue:${input.queueEntryId}:SKIPPED:${input.skipCount}`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      tokenDisplay: input.tokenDisplay,
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueuePresenceConfirmed = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { tokenDisplay: string },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_PRESENCE_CONFIRMED",
    title: "Presence confirmed",
    message: `Your presence for token ${input.tokenDisplay} at ${branch.name} is confirmed.`,
    idempotencyKey: `notif:queue:${input.queueEntryId}:PRESENCE_CONFIRMED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      tokenDisplay: input.tokenDisplay,
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueueServiceStarted = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { tokenDisplay: string },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_SERVICE_STARTED",
    title: "Service started",
    message: `Your service for token ${input.tokenDisplay} at ${branch.name} has started.`,
    idempotencyKey: `notif:queue:${input.queueEntryId}:SERVICE_STARTED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      tokenDisplay: input.tokenDisplay,
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueueServiceCompleted = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { tokenDisplay?: string | null },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_SERVICE_COMPLETED",
    title: "Service completed",
    message: `Your service at ${branch.name} is complete.`,
    idempotencyKey: `notif:queue:${input.queueEntryId}:COMPLETED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      ...(input.tokenDisplay ? { tokenDisplay: input.tokenDisplay } : {}),
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueueEntryCancelled = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { reason?: string | null },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  const message = input.reason
    ? `Your queue entry at ${branch.name} was cancelled: ${input.reason}`
    : `Your queue entry at ${branch.name} was cancelled.`;
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_ENTRY_CANCELLED",
    title: "Queue entry cancelled",
    message,
    idempotencyKey: `notif:queue:${input.queueEntryId}:CANCELLED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyQueueNoShow = async (
  transaction: Prisma.TransactionClient,
  input: QueueNotifBase & { tokenDisplay?: string | null },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "QUEUE",
    eventType: "QUEUE_NO_SHOW",
    title: "Queue entry marked no-show",
    message: `Your queue entry at ${branch.name} was marked as no-show.`,
    idempotencyKey: `notif:queue:${input.queueEntryId}:NO_SHOW`,
    businessId: branch.businessId,
    branchId: input.branchId,
    queueEntryId: input.queueEntryId,
    payload: {
      targetType: "QUEUE_ENTRY",
      queueEntryId: input.queueEntryId,
      branchId: input.branchId,
      ...(input.tokenDisplay ? { tokenDisplay: input.tokenDisplay } : {}),
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

type AppointmentNotifBase = {
  userId: string;
  branchId: string;
  appointmentId: string;
  bookingNumber?: string | null;
};

export const notifyAppointmentBooked = async (
  transaction: Prisma.TransactionClient,
  input: AppointmentNotifBase,
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  const refLabel = input.bookingNumber ?? "Your appointment";
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "APPOINTMENT",
    eventType: "APPOINTMENT_BOOKED",
    title: "Appointment confirmed",
    message: `${refLabel} at ${branch.name} is confirmed.`,
    idempotencyKey: `notif:appointment:${input.appointmentId}:BOOKED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    appointmentId: input.appointmentId,
    payload: {
      targetType: "APPOINTMENT",
      appointmentId: input.appointmentId,
      branchId: input.branchId,
      ...(input.bookingNumber ? { bookingNumber: input.bookingNumber } : {}),
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyAppointmentRescheduled = async (
  transaction: Prisma.TransactionClient,
  input: AppointmentNotifBase & { eventId: string },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  const refLabel = input.bookingNumber ?? "Your appointment";
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "APPOINTMENT",
    eventType: "APPOINTMENT_RESCHEDULED",
    title: "Appointment rescheduled",
    message: `${refLabel} at ${branch.name} has been rescheduled.`,
    idempotencyKey: `notif:appointment:${input.appointmentId}:RESCHEDULED:${input.eventId}`,
    businessId: branch.businessId,
    branchId: input.branchId,
    appointmentId: input.appointmentId,
    payload: {
      targetType: "APPOINTMENT",
      appointmentId: input.appointmentId,
      branchId: input.branchId,
      ...(input.bookingNumber ? { bookingNumber: input.bookingNumber } : {}),
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyAppointmentCancelled = async (
  transaction: Prisma.TransactionClient,
  input: AppointmentNotifBase & { reason?: string | null },
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  const refLabel = input.bookingNumber ?? "Your appointment";
  const message = input.reason
    ? `${refLabel} at ${branch.name} was cancelled: ${input.reason}`
    : `${refLabel} at ${branch.name} was cancelled.`;
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "APPOINTMENT",
    eventType: "APPOINTMENT_CANCELLED",
    title: "Appointment cancelled",
    message,
    idempotencyKey: `notif:appointment:${input.appointmentId}:CANCELLED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    appointmentId: input.appointmentId,
    payload: {
      targetType: "APPOINTMENT",
      appointmentId: input.appointmentId,
      branchId: input.branchId,
      ...(input.bookingNumber ? { bookingNumber: input.bookingNumber } : {}),
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyAppointmentCompleted = async (
  transaction: Prisma.TransactionClient,
  input: AppointmentNotifBase,
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  const refLabel = input.bookingNumber ?? "Your appointment";
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "APPOINTMENT",
    eventType: "APPOINTMENT_COMPLETED",
    title: "Appointment completed",
    message: `${refLabel} at ${branch.name} is complete.`,
    idempotencyKey: `notif:appointment:${input.appointmentId}:COMPLETED`,
    businessId: branch.businessId,
    branchId: input.branchId,
    appointmentId: input.appointmentId,
    payload: {
      targetType: "APPOINTMENT",
      appointmentId: input.appointmentId,
      branchId: input.branchId,
      ...(input.bookingNumber ? { bookingNumber: input.bookingNumber } : {}),
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

export const notifyAppointmentNoShow = async (
  transaction: Prisma.TransactionClient,
  input: AppointmentNotifBase,
) => {
  const branch = await resolveBranchMeta(transaction, input.branchId);
  const refLabel = input.bookingNumber ?? "Your appointment";
  return enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "APPOINTMENT",
    eventType: "APPOINTMENT_NO_SHOW",
    title: "Appointment marked no-show",
    message: `${refLabel} at ${branch.name} was marked as no-show.`,
    idempotencyKey: `notif:appointment:${input.appointmentId}:NO_SHOW`,
    businessId: branch.businessId,
    branchId: input.branchId,
    appointmentId: input.appointmentId,
    payload: {
      targetType: "APPOINTMENT",
      appointmentId: input.appointmentId,
      branchId: input.branchId,
      ...(input.bookingNumber ? { bookingNumber: input.bookingNumber } : {}),
      ...(branch.businessId ? { businessId: branch.businessId } : {}),
    },
  });
};

type SupportTicketNotifBase = {
  userId: string;
  ticketId: string;
  ticketNumber: string;
  businessId?: string | null;
  branchId?: string | null;
};

const enqueueSupportNotification = (
  transaction: Prisma.TransactionClient,
  input: SupportTicketNotifBase,
  spec: {
    eventType: string;
    title: string;
    message: string;
    idempotencyKey: string;
    status?: string;
  },
) =>
  enqueueNotificationInTx(transaction, {
    userId: input.userId,
    category: "SYSTEM",
    eventType: spec.eventType,
    title: spec.title,
    message: spec.message,
    idempotencyKey: spec.idempotencyKey,
    referenceId: input.ticketId,
    businessId: input.businessId ?? null,
    branchId: input.branchId ?? null,
    payload: {
      targetType: "SUPPORT_TICKET",
      ticketId: input.ticketId,
      ticketNumber: input.ticketNumber,
      ...(spec.status ? { status: spec.status } : {}),
      ...(input.branchId ? { branchId: input.branchId } : {}),
      ...(input.businessId ? { businessId: input.businessId } : {}),
    },
  });

export const notifySupportTicketCreated = (
  transaction: Prisma.TransactionClient,
  input: SupportTicketNotifBase & { subject: string },
) =>
  enqueueSupportNotification(transaction, input, {
    eventType: "SUPPORT_TICKET_CREATED",
    title: "Support ticket opened",
    message: `Ticket ${input.ticketNumber} has been created: ${input.subject}`,
    idempotencyKey: `notif:support:${input.ticketId}:CREATED`,
  });

export const notifySupportTicketClosed = (
  transaction: Prisma.TransactionClient,
  input: SupportTicketNotifBase & { eventId: string },
) =>
  enqueueSupportNotification(transaction, input, {
    eventType: "SUPPORT_TICKET_CLOSED",
    title: "Support ticket closed",
    message: `Ticket ${input.ticketNumber} has been closed.`,
    idempotencyKey: `notif:support:${input.ticketId}:CLOSED:${input.eventId}`,
  });

export const notifySupportTicketReopened = (
  transaction: Prisma.TransactionClient,
  input: SupportTicketNotifBase & { eventId: string },
) =>
  enqueueSupportNotification(transaction, input, {
    eventType: "SUPPORT_TICKET_REOPENED",
    title: "Support ticket reopened",
    message: `Ticket ${input.ticketNumber} has been reopened.`,
    idempotencyKey: `notif:support:${input.ticketId}:REOPENED:${input.eventId}`,
  });

export const notifySupportTicketStatusUpdated = (
  transaction: Prisma.TransactionClient,
  input: SupportTicketNotifBase & { eventId: string; newStatus: string },
) =>
  enqueueSupportNotification(transaction, input, {
    eventType: "SUPPORT_TICKET_UPDATED",
    title: "Support ticket updated",
    message: `Ticket ${input.ticketNumber} is now ${input.newStatus.replaceAll("_", " ").toLowerCase()}.`,
    idempotencyKey: `notif:support:${input.ticketId}:STATUS:${input.eventId}`,
    status: input.newStatus,
  });
