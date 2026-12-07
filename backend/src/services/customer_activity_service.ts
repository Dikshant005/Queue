import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { getCustomerAppointmentDetail } from "./customer_appointment_query_service.js";
import { getCustomerQueueEntryDetail } from "./customer_queue_query_service.js";
import type {
  ActivityStatusFilter,
  ListCustomerActivityQuery,
  ParsedActivityId,
} from "../validators/customer_activity_validator.js";

const INTERNAL_QUEUE_EVENT_ACTIONS = ["ASSIGNED", "REASSIGNED"] as const;

const activityQueueSelect = {
  id: true,
  entryType: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  approvedAt: true,
  declinedAt: true,
  declineReason: true,
  calledAt: true,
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
      queueConfiguration: { select: { timezone: true } },
      appointmentConfiguration: { select: { timezone: true } },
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
  services: {
    orderBy: [{ serviceOrder: "asc" }, { id: "asc" }],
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
    },
  },
  appointmentService: {
    select: {
      id: true,
      scheduledStart: true,
      scheduledEnd: true,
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
  events: {
    where: {
      action: { notIn: [...INTERNAL_QUEUE_EVENT_ACTIONS] },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      action: true,
      previousStatus: true,
      newStatus: true,
      reason: true,
      createdAt: true,
    },
  },
} satisfies Prisma.QueueEntrySelect;

const activityAppointmentSelect = {
  id: true,
  bookingNumber: true,
  status: true,
  scheduledStart: true,
  scheduledEnd: true,
  totalPrice: true,
  totalDurationMinutes: true,
  cancellationReason: true,
  cancelledAt: true,
  createdAt: true,
  updatedAt: true,
  branch: {
    select: {
      id: true,
      name: true,
      address: true,
      city: true,
      appointmentConfiguration: { select: { timezone: true } },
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
              name: true,
            },
          },
        },
      },
      queueEntry: {
        select: {
          id: true,
        },
      },
    },
  },
  appointmentEvents: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      eventType: true,
      previousStatus: true,
      newStatus: true,
      reason: true,
      metadata: true,
      createdAt: true,
    },
  },
} satisfies Prisma.AppointmentSelect;

type ActivityQueueRecord = Prisma.QueueEntryGetPayload<{
  select: typeof activityQueueSelect;
}>;
type ActivityAppointmentRecord = Prisma.AppointmentGetPayload<{
  select: typeof activityAppointmentSelect;
}>;

type ActivityTimelineEvent = {
  id: string;
  action: string;
  previousStatus: string | null;
  newStatus: string | null;
  reason: string | null;
  createdAt: Date;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
};

export type CustomerActivityItem = {
  activityId: string;
  activityType: "QUEUE" | "APPOINTMENT";
  sourceEntity: {
    kind: "QUEUE_ENTRY" | "APPOINTMENT";
    id: string;
  };
  latestStatus: string;
  activityAt: Date;
  createdAt: Date;
  branch: {
    id: string;
    name: string;
    address: string | null;
    city: string | null;
    timezone: string | null;
    business: {
      id: string;
      name: string;
      logo: string | null;
    };
  };
  services: Array<{
    branchServiceId: string;
    name: string;
    price: number;
    durationMinutes: number;
    order: number;
    scheduledStart?: Date;
    scheduledEnd?: Date;
    checkedIn?: boolean;
  }>;
  totalPrice: number;
  totalDurationMinutes: number;
  queue: {
    entryType: string;
    lane: {
      id: string;
      kind: string;
      name: string | null;
    };
    token: {
      id: string;
      tokenNumber: number;
      tokenLetter: string;
      tokenDisplay: string;
      status: string;
    } | null;
    reason: string | null;
    appointment: {
      appointmentId: string;
      appointmentServiceId: string;
      bookingNumber: string;
      scheduledStart: Date;
      scheduledEnd: Date;
    } | null;
  } | null;
  appointment: {
    bookingNumber: string;
    scheduledStart: Date;
    scheduledEnd: Date;
    cancellationReason: string | null;
    cancelledAt: Date | null;
  } | null;
  latestEvent: ActivityTimelineEvent | null;
  events: ActivityTimelineEvent[];
};

const computeQueueActivityAt = (record: ActivityQueueRecord): Date => {
  if (record.events.length > 0) {
    return record.events[record.events.length - 1].createdAt;
  }
  return (
    record.completedAt ??
    record.cancelledAt ??
    record.noShowAt ??
    record.declinedAt ??
    record.serviceStartedAt ??
    record.presenceConfirmedAt ??
    record.calledAt ??
    record.approvedAt ??
    record.updatedAt ??
    record.createdAt
  );
};

const serializeQueueActivity = (
  record: ActivityQueueRecord,
  activityAtOverride?: Date,
): CustomerActivityItem => {
  const events: ActivityTimelineEvent[] = record.events.map((event) => ({
    id: event.id,
    action: event.action,
    previousStatus: event.previousStatus,
    newStatus: event.newStatus,
    reason: event.reason,
    createdAt: event.createdAt,
  }));

  const totalPriceCents = record.services.reduce(
    (sum, svc) => sum + Math.round(svc.servicePriceSnapshot.toNumber() * 100),
    0,
  );
  const totalDurationMinutes = record.services.reduce(
    (sum, svc) => sum + svc.durationMinutesSnapshot,
    0,
  );

  return {
    activityId: `queue:${record.id.toLowerCase()}`,
    activityType: "QUEUE",
    sourceEntity: {
      kind: "QUEUE_ENTRY",
      id: record.id,
    },
    latestStatus: record.status,
    activityAt: activityAtOverride ?? computeQueueActivityAt(record),
    createdAt: record.createdAt,
    branch: {
      id: record.branch.id,
      name: record.branch.name,
      address: record.branch.address,
      city: record.branch.city,
      timezone:
        record.branch.queueConfiguration?.timezone ??
        record.branch.appointmentConfiguration?.timezone ??
        null,
      business: {
        id: record.branch.business.id,
        name: record.branch.business.name,
        logo: record.branch.business.logo,
      },
    },
    services: record.services.map((svc) => ({
      branchServiceId: svc.branchServiceId,
      name: svc.serviceNameSnapshot,
      price: svc.servicePriceSnapshot.toNumber(),
      durationMinutes: svc.durationMinutesSnapshot,
      order: svc.serviceOrder,
    })),
    totalPrice: totalPriceCents / 100,
    totalDurationMinutes,
    queue: {
      entryType: record.entryType,
      lane: {
        id: record.lane.id,
        kind: record.lane.kind,
        name: record.lane.name,
      },
      token: record.token
        ? {
            id: record.token.id,
            tokenNumber: record.token.tokenNumber,
            tokenLetter: record.token.tokenLetter,
            tokenDisplay: record.token.tokenDisplay,
            status: record.token.status,
          }
        : null,
      reason: record.declineReason ?? record.cancellationReason ?? null,
      appointment: record.appointmentService
        ? {
            appointmentId: record.appointmentService.appointment.id,
            appointmentServiceId: record.appointmentService.id,
            bookingNumber: record.appointmentService.appointment.bookingNumber,
            scheduledStart: record.appointmentService.scheduledStart,
            scheduledEnd: record.appointmentService.scheduledEnd,
          }
        : null,
    },
    appointment: null,
    latestEvent: events.length > 0 ? events[events.length - 1] : null,
    events,
  };
};

const extractCustomerSafeScheduleFields = (
  metadata: Prisma.JsonValue | null,
): { scheduledStart?: string | null; scheduledEnd?: string | null } => {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return {};
  }
  const obj = metadata as Record<string, unknown>;
  const scheduledStart =
    typeof obj.newScheduledStart === "string"
      ? obj.newScheduledStart
      : typeof obj.scheduledStart === "string"
        ? obj.scheduledStart
        : undefined;
  const scheduledEnd =
    typeof obj.newScheduledEnd === "string"
      ? obj.newScheduledEnd
      : typeof obj.scheduledEnd === "string"
        ? obj.scheduledEnd
        : undefined;
  return {
    ...(scheduledStart ? { scheduledStart } : {}),
    ...(scheduledEnd ? { scheduledEnd } : {}),
  };
};

const computeAppointmentActivityAt = (
  record: ActivityAppointmentRecord,
): Date => {
  if (record.appointmentEvents.length > 0) {
    return record.appointmentEvents[record.appointmentEvents.length - 1]
      .createdAt;
  }
  return record.cancelledAt ?? record.updatedAt ?? record.createdAt;
};

const serializeAppointmentActivity = (
  record: ActivityAppointmentRecord,
  activityAtOverride?: Date,
): CustomerActivityItem => {
  const events: ActivityTimelineEvent[] = record.appointmentEvents.map(
    (event) => ({
      id: event.id,
      action: event.eventType ?? event.newStatus.toUpperCase(),
      previousStatus: event.previousStatus,
      newStatus: event.newStatus,
      reason: event.reason,
      createdAt: event.createdAt,
      ...extractCustomerSafeScheduleFields(event.metadata),
    }),
  );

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
    activityId: `appointment:${record.id.toLowerCase()}`,
    activityType: "APPOINTMENT",
    sourceEntity: {
      kind: "APPOINTMENT",
      id: record.id,
    },
    latestStatus: record.status,
    activityAt: activityAtOverride ?? computeAppointmentActivityAt(record),
    createdAt: record.createdAt,
    branch: {
      id: record.branch.id,
      name: record.branch.name,
      address: record.branch.address,
      city: record.branch.city,
      timezone: record.branch.appointmentConfiguration?.timezone ?? null,
      business: {
        id: record.branch.business.id,
        name: record.branch.business.name,
        logo: record.branch.business.logo,
      },
    },
    services: record.appointmentServices.map((svc) => ({
      branchServiceId: svc.branchServiceId,
      name: svc.serviceNameSnapshot || svc.branchService.service.name,
      price: svc.price.toNumber(),
      durationMinutes: svc.durationMinutes,
      order: svc.serviceOrder,
      scheduledStart: svc.scheduledStart,
      scheduledEnd: svc.scheduledEnd,
      checkedIn: svc.queueEntry !== null,
    })),
    totalPrice,
    totalDurationMinutes,
    queue: null,
    appointment: {
      bookingNumber: record.bookingNumber,
      scheduledStart: record.scheduledStart,
      scheduledEnd: record.scheduledEnd,
      cancellationReason: record.cancellationReason,
      cancelledAt: record.cancelledAt,
    },
    latestEvent: events.length > 0 ? events[events.length - 1] : null,
    events,
  };
};

type StatusSplit = {
  includeQueue: boolean;
  queueStatus: string | null;
  includeAppointment: boolean;
  appointmentStatus: string | null;
};

const APPOINTMENT_STATUS_MAP: Partial<Record<ActivityStatusFilter, string>> = {
  CONFIRMED: "confirmed",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
  NO_SHOW: "no_show",
};

const QUEUE_STATUS_SET = new Set<ActivityStatusFilter>([
  "PENDING_APPROVAL",
  "WAITING",
  "CALLED",
  "READY_FOR_SERVICE",
  "IN_SERVICE",
  "DECLINED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
]);

const resolveFilterTargets = (
  type: "QUEUE" | "APPOINTMENT" | undefined,
  status: ActivityStatusFilter | undefined,
): StatusSplit => {
  const allowQueueByType = type === undefined || type === "QUEUE";
  const allowAppointmentByType = type === undefined || type === "APPOINTMENT";

  if (!status) {
    return {
      includeQueue: allowQueueByType,
      queueStatus: null,
      includeAppointment: allowAppointmentByType,
      appointmentStatus: null,
    };
  }

  const queueStatus = QUEUE_STATUS_SET.has(status) ? status : null;
  const appointmentStatus = APPOINTMENT_STATUS_MAP[status] ?? null;

  return {
    includeQueue: allowQueueByType && queueStatus !== null,
    queueStatus,
    includeAppointment: allowAppointmentByType && appointmentStatus !== null,
    appointmentStatus,
  };
};

type UnifiedActivityPageRow = {
  totalCount: bigint;
  activityId: string | null;
  activityType: string | null;
  entityId: string | null;
  activityAt: Date | null;
};

/**
 * Lists the authenticated customer's unified queue and appointment activity feed,
 * ordered by latest activity timestamp descending with deterministic tie-breaking.
 */
export const listCustomerActivity = async (
  customerId: string,
  query: ListCustomerActivityQuery,
) => {
  const split = resolveFilterTargets(query.type, query.status);
  const fromDate = query.fromDate ?? null;
  const toDate = query.toDate ?? null;
  const offset = (query.page - 1) * query.limit;

  const pageRows = await prisma.$queryRaw<UnifiedActivityPageRow[]>`
    WITH combined AS (
      SELECT
        ('queue:' || q."id"::text) AS "activityId",
        'QUEUE'::text AS "activityType",
        q."id" AS "entityId",
        q."created_at" AS "createdAt",
        COALESCE(
          (
            SELECT MAX(e."created_at")
            FROM "queue_entry_events" AS e
            WHERE e."queue_entry_id" = q."id"
              AND e."action" NOT IN ('ASSIGNED', 'REASSIGNED')
          ),
          q."completed_at",
          q."cancelled_at",
          q."no_show_at",
          q."declined_at",
          q."service_started_at",
          q."presence_confirmed_at",
          q."called_at",
          q."approved_at",
          q."updated_at",
          q."created_at"
        ) AS "activityAt"
      FROM "queue_entries" AS q
      WHERE ${split.includeQueue}::boolean = true
        AND q."customer_id" = ${customerId}::uuid
        AND (
          ${split.queueStatus}::text IS NULL
          OR q."status"::text = ${split.queueStatus}::text
        )

      UNION ALL

      SELECT
        ('appointment:' || a."id"::text) AS "activityId",
        'APPOINTMENT'::text AS "activityType",
        a."id" AS "entityId",
        a."created_at" AS "createdAt",
        COALESCE(
          (
            SELECT MAX(ae."created_at")
            FROM "appointment_events" AS ae
            WHERE ae."appointment_id" = a."id"
          ),
          a."cancelled_at",
          a."updated_at",
          a."created_at"
        ) AS "activityAt"
      FROM "appointments" AS a
      WHERE ${split.includeAppointment}::boolean = true
        AND a."user_id" = ${customerId}::uuid
        AND (
          ${split.appointmentStatus}::text IS NULL
          OR a."status" = ${split.appointmentStatus}::text
        )
    ),
    filtered AS (
      SELECT "activityId", "activityType", "entityId", "createdAt", "activityAt"
      FROM combined
      WHERE (
        ${fromDate}::date IS NULL
        OR "activityAt" >= (${fromDate}::date)::timestamp
      )
      AND (
        ${toDate}::date IS NULL
        OR "activityAt" < ((${toDate}::date + 1))::timestamp
      )
    ),
    totals AS (
      SELECT COUNT(*) AS "totalCount" FROM filtered
    ),
    paged AS (
      SELECT "activityId", "activityType", "entityId", "createdAt", "activityAt"
      FROM filtered
      ORDER BY "activityAt" DESC, "createdAt" DESC, "activityId" DESC
      LIMIT ${query.limit}::int
      OFFSET ${offset}::int
    )
    SELECT
      totals."totalCount",
      paged."activityId",
      paged."activityType",
      paged."entityId"::text AS "entityId",
      paged."activityAt"
    FROM totals
    LEFT JOIN paged ON TRUE
    ORDER BY
      paged."activityAt" DESC NULLS LAST,
      paged."createdAt" DESC NULLS LAST,
      paged."activityId" DESC NULLS LAST
  `;

  const total = Number(pageRows[0]?.totalCount ?? 0n);
  const totalPages = Math.ceil(total / query.limit);
  const hasNext = query.page < totalPages;
  const pageRefs = pageRows.filter(
    (
      row,
    ): row is {
      totalCount: bigint;
      activityId: string;
      activityType: string;
      entityId: string;
      activityAt: Date;
    } =>
      row.activityId !== null &&
      row.activityType !== null &&
      row.entityId !== null &&
      row.activityAt !== null,
  );

  if (pageRefs.length === 0) {
    return {
      items: [] as CustomerActivityItem[],
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasNext,
      },
    };
  }

  const queueIds = pageRefs
    .filter((row) => row.activityType === "QUEUE")
    .map((row) => row.entityId);
  const appointmentIds = pageRefs
    .filter((row) => row.activityType === "APPOINTMENT")
    .map((row) => row.entityId);

  const [queueRecords, appointmentRecords] = await Promise.all([
    queueIds.length > 0
      ? prisma.queueEntry.findMany({
          where: { customerId, id: { in: queueIds } },
          select: activityQueueSelect,
        })
      : Promise.resolve([]),
    appointmentIds.length > 0
      ? prisma.appointment.findMany({
          where: { userId: customerId, id: { in: appointmentIds } },
          select: activityAppointmentSelect,
        })
      : Promise.resolve([]),
  ]);

  const itemByKey = new Map<string, CustomerActivityItem>();
  for (const q of queueRecords) {
    itemByKey.set(`queue:${q.id.toLowerCase()}`, serializeQueueActivity(q));
  }
  for (const a of appointmentRecords) {
    itemByKey.set(
      `appointment:${a.id.toLowerCase()}`,
      serializeAppointmentActivity(a),
    );
  }

  const items = pageRefs
    .map((ref) => itemByKey.get(ref.activityId))
    .filter((item): item is CustomerActivityItem => item !== undefined);

  return {
    items,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext,
    },
  };
};

/**
 * Retrieves detailed customer-owned activity for an unambiguous activityId (`queue:<uuid>` or `appointment:<uuid>`),
 * reusing existing customer queue/appointment detail serializers without exposing staff-only fields.
 */
export const getCustomerActivityDetail = async (
  customerId: string,
  parsedId: ParsedActivityId,
) => {
  if (parsedId.activityType === "QUEUE") {
    const [record, detail] = await Promise.all([
      prisma.queueEntry.findFirst({
        where: { id: parsedId.entityId, customerId },
        select: activityQueueSelect,
      }),
      getCustomerQueueEntryDetail(customerId, parsedId.entityId),
    ]);
    if (!record || !detail) return null;

    return {
      ...serializeQueueActivity(record),
      detail,
    };
  }

  const [record, detail] = await Promise.all([
    prisma.appointment.findFirst({
      where: { id: parsedId.entityId, userId: customerId },
      select: activityAppointmentSelect,
    }),
    getCustomerAppointmentDetail(customerId, parsedId.entityId),
  ]);
  if (!record || !detail) return null;

  return {
    ...serializeAppointmentActivity(record),
    detail,
  };
};
