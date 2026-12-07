import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import type {
  ListNotificationsQuery,
  RegisterDeviceBody,
  UpdateNotificationPreferencesBody,
} from "../validators/notification_validator.js";

export type NotificationCategory = "QUEUE" | "APPOINTMENT" | "SYSTEM";
export type NotificationRecipientRole = "CUSTOMER" | "BUSINESS_STAFF" | "BUSINESS_OWNER";

export type EnqueueNotificationInput = {
  userId: string;
  recipientRole?: NotificationRecipientRole;
  recipientBranchId?: string | null;
  category: NotificationCategory;
  eventType: string;
  title: string;
  message: string;
  idempotencyKey: string;
  referenceId?: string | null;
  businessId?: string | null;
  branchId?: string | null;
  queueEntryId?: string | null;
  appointmentId?: string | null;
  payload?: Prisma.InputJsonValue | null;
};

const DEFAULT_PREFERENCES = {
  pushEnabled: true,
  queueEnabled: true,
  appointmentEnabled: true,
};

/**
 * Atomically inserts a customer notification and matching outbox row inside an existing
 * transaction, enforcing idempotency via ON CONFLICT (idempotency_key) DO NOTHING.
 */
export const enqueueNotificationInTx = async (
  transaction: Prisma.TransactionClient,
  input: EnqueueNotificationInput,
): Promise<{ notificationId: string; created: boolean }> => {
  let businessId = input.businessId ?? null;
  if (!businessId && input.branchId) {
    const branch = await transaction.branch.findUnique({
      where: { id: input.branchId },
      select: { businessId: true },
    });
    businessId = branch?.businessId ?? null;
  }

  const notificationId = randomUUID();
  const payloadJson =
    input.payload === undefined || input.payload === null
      ? null
      : JSON.stringify(input.payload);

  const inserted = await transaction.$queryRaw<Array<{ id: string }>>`
    INSERT INTO "notifications" (
      "id",
      "user_id",
      "recipient_role",
      "recipient_branch_id",
      "title",
      "message",
      "category",
      "event_type",
      "reference_id",
      "payload",
      "business_id",
      "branch_id",
      "queue_entry_id",
      "appointment_id",
      "idempotency_key",
      "created_at"
    )
    VALUES (
      ${notificationId}::uuid,
      ${input.userId}::uuid,
      ${input.recipientRole ?? "CUSTOMER"}::text,
      ${input.recipientBranchId ?? null}::uuid,
      ${input.title}::text,
      ${input.message}::text,
      ${input.category}::text,
      ${input.eventType}::text,
      ${input.referenceId ?? input.queueEntryId ?? input.appointmentId ?? null}::text,
      ${payloadJson}::jsonb,
      ${businessId}::uuid,
      ${input.branchId ?? null}::uuid,
      ${input.queueEntryId ?? null}::uuid,
      ${input.appointmentId ?? null}::uuid,
      ${input.idempotencyKey}::text,
      (clock_timestamp() AT TIME ZONE 'UTC')
    )
    ON CONFLICT ("idempotency_key") DO NOTHING
    RETURNING "id"
  `;

  if (!inserted[0]) {
    const existing = await transaction.notification.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      select: { id: true },
    });
    return {
      notificationId: existing?.id ?? notificationId,
      created: false,
    };
  }

  const outboxId = randomUUID();
  await transaction.$executeRaw`
    INSERT INTO "notification_outbox" (
      "id",
      "notification_id",
      "status",
      "attempts",
      "max_attempts",
      "next_attempt_at",
      "created_at",
      "updated_at"
    )
    VALUES (
      ${outboxId}::uuid,
      ${inserted[0].id}::uuid,
      'PENDING',
      0,
      5,
      (clock_timestamp() AT TIME ZONE 'UTC'),
      (clock_timestamp() AT TIME ZONE 'UTC'),
      (clock_timestamp() AT TIME ZONE 'UTC')
    )
    ON CONFLICT ("notification_id") DO NOTHING
  `;

  return {
    notificationId: inserted[0].id,
    created: true,
  };
};

const toNotificationItem = (row: {
  id: string;
  category: string;
  eventType: string;
  title: string;
  message: string;
  referenceId: string | null;
  payload: Prisma.JsonValue | null;
  businessId: string | null;
  branchId: string | null;
  queueEntryId: string | null;
  appointmentId: string | null;
  readAt: Date | null;
  createdAt: Date;
}) => ({
  id: row.id,
  category: row.category,
  eventType: row.eventType,
  title: row.title,
  message: row.message,
  referenceId: row.referenceId,
  payload: row.payload,
  businessId: row.businessId,
  branchId: row.branchId,
  queueEntryId: row.queueEntryId,
  appointmentId: row.appointmentId,
  isRead: row.readAt !== null,
  readAt: row.readAt,
  createdAt: row.createdAt,
});

/** Lists the authenticated customer's inbox notifications newest-first with unread metadata. */
export const listCustomerNotifications = async (
  userId: string,
  query: ListNotificationsQuery,
) => {
  const where: Prisma.NotificationWhereInput = {
    userId,
    ...(query.unreadOnly ? { readAt: null } : {}),
    ...(query.category ? { category: query.category } : {}),
  };

  const skip = (query.page - 1) * query.limit;
  const [total, unreadCount, rows] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, readAt: null } }),
    prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip,
      take: query.limit,
      select: {
        id: true,
        category: true,
        eventType: true,
        title: true,
        message: true,
        referenceId: true,
        payload: true,
        businessId: true,
        branchId: true,
        queueEntryId: true,
        appointmentId: true,
        readAt: true,
        createdAt: true,
      },
    }),
  ]);

  const totalPages = Math.ceil(total / query.limit);
  return {
    items: rows.map(toNotificationItem),
    unreadCount,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
    },
  };
};

/** Returns the authenticated customer's unread notification count. */
export const getCustomerUnreadNotificationCount = async (userId: string) => {
  const unreadCount = await prisma.notification.count({
    where: { userId, readAt: null },
  });
  return { unreadCount };
};

/** Marks one customer-owned notification as read idempotently. */
export const markCustomerNotificationRead = async (
  userId: string,
  notificationId: string,
) => {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
    select: { id: true, readAt: true },
  });
  if (!existing) {
    return null;
  }

  if (existing.readAt !== null) {
    return {
      id: existing.id,
      isRead: true,
      readAt: existing.readAt,
    };
  }

  const nowRows = await prisma.$queryRaw<Array<{ utc_now: Date }>>`
    SELECT (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now
  `;
  const readAt = nowRows[0].utc_now;

  await prisma.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt },
  });

  const latest = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
    select: { id: true, readAt: true },
  });

  return {
    id: notificationId,
    isRead: true,
    readAt: latest?.readAt ?? readAt,
  };
};

/** Marks all unread notifications belonging to the authenticated customer as read. */
export const markAllCustomerNotificationsRead = async (userId: string) => {
  const nowRows = await prisma.$queryRaw<Array<{ utc_now: Date }>>`
    SELECT (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now
  `;
  const readAt = nowRows[0].utc_now;

  const updated = await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt },
  });

  return {
    updatedCount: updated.count,
    readAt,
  };
};

/** Registers or refreshes a customer FCM device token while reassigning active ownership away from prior accounts. */
export const registerCustomerDeviceToken = async (
  userId: string,
  input: RegisterDeviceBody,
) =>
  prisma.$transaction(async (transaction) => {
    const nowRows = await transaction.$queryRaw<Array<{ utc_now: Date }>>`
      SELECT (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now
    `;
    const now = nowRows[0].utc_now;

    await transaction.userDevice.updateMany({
      where: {
        fcmToken: input.fcmToken,
        userId: { not: userId },
        isActive: true,
      },
      data: {
        isActive: false,
        revokedAt: now,
        invalidatedReason: "REASSIGNED_TO_ANOTHER_USER",
      },
    });

    const device = await transaction.userDevice.upsert({
      where: {
        userId_fcmToken: {
          userId,
          fcmToken: input.fcmToken,
        },
      },
      create: {
        userId,
        fcmToken: input.fcmToken,
        platform: input.platform,
        deviceLabel: input.deviceLabel ?? null,
        isActive: true,
        lastSeenAt: now,
        revokedAt: null,
        invalidatedReason: null,
      },
      update: {
        platform: input.platform,
        ...(input.deviceLabel !== undefined
          ? { deviceLabel: input.deviceLabel }
          : {}),
        isActive: true,
        lastSeenAt: now,
        revokedAt: null,
        invalidatedReason: null,
      },
      select: {
        id: true,
        platform: true,
        deviceLabel: true,
        isActive: true,
        lastSeenAt: true,
      },
    });

    return device;
  });

/** Revokes a customer-owned device token registration by device ID. */
export const revokeCustomerDeviceById = async (
  userId: string,
  deviceId: string,
) => {
  const existing = await prisma.userDevice.findFirst({
    where: { id: deviceId, userId },
    select: { id: true, isActive: true, revokedAt: true },
  });
  if (!existing) return null;

  if (!existing.isActive && existing.revokedAt) {
    return {
      id: existing.id,
      isActive: false,
      revokedAt: existing.revokedAt,
    };
  }

  const now = new Date();
  await prisma.userDevice.updateMany({
    where: { id: deviceId, userId, isActive: true },
    data: {
      isActive: false,
      revokedAt: now,
      invalidatedReason: "USER_REVOKED",
    },
  });

  return {
    id: existing.id,
    isActive: false,
    revokedAt: now,
  };
};

/** Revokes an active customer device registration matching the provided FCM token. */
export const revokeCustomerDeviceByToken = async (
  userId: string,
  fcmToken: string,
) => {
  const existing = await prisma.userDevice.findUnique({
    where: {
      userId_fcmToken: {
        userId,
        fcmToken,
      },
    },
    select: { id: true, isActive: true, revokedAt: true },
  });
  if (!existing) return null;

  if (!existing.isActive && existing.revokedAt) {
    return {
      id: existing.id,
      isActive: false,
      revokedAt: existing.revokedAt,
    };
  }

  const now = new Date();
  await prisma.userDevice.updateMany({
    where: { id: existing.id, userId, isActive: true },
    data: {
      isActive: false,
      revokedAt: now,
      invalidatedReason: "USER_REVOKED",
    },
  });

  return {
    id: existing.id,
    isActive: false,
    revokedAt: now,
  };
};

/** Retrieves notification preferences for a customer, applying clean defaults if none stored yet. */
export const getCustomerNotificationPreferences = async (userId: string) => {
  const pref = await prisma.notificationPreference.findUnique({
    where: { userId },
    select: {
      pushEnabled: true,
      queueEnabled: true,
      appointmentEnabled: true,
    },
  });

  return {
    pushEnabled: pref?.pushEnabled ?? DEFAULT_PREFERENCES.pushEnabled,
    queueEnabled: pref?.queueEnabled ?? DEFAULT_PREFERENCES.queueEnabled,
    appointmentEnabled:
      pref?.appointmentEnabled ?? DEFAULT_PREFERENCES.appointmentEnabled,
  };
};

/** Updates or initializes customer push/category notification preferences without suppressing inbox history. */
export const upsertCustomerNotificationPreferences = async (
  userId: string,
  input: UpdateNotificationPreferencesBody,
) => {
  const current = await prisma.notificationPreference.findUnique({
    where: { userId },
  });

  const next = {
    pushEnabled:
      input.pushEnabled ??
      current?.pushEnabled ??
      DEFAULT_PREFERENCES.pushEnabled,
    queueEnabled:
      input.queueEnabled ??
      current?.queueEnabled ??
      DEFAULT_PREFERENCES.queueEnabled,
    appointmentEnabled:
      input.appointmentEnabled ??
      current?.appointmentEnabled ??
      DEFAULT_PREFERENCES.appointmentEnabled,
  };

  const saved = await prisma.notificationPreference.upsert({
    where: { userId },
    create: {
      userId,
      ...next,
    },
    update: next,
    select: {
      pushEnabled: true,
      queueEnabled: true,
      appointmentEnabled: true,
    },
  });

  return saved;
};
