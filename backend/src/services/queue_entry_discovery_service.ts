import { Prisma } from "../../generated/prisma/client.js";
import {
    QueueEntryStatus,
    QueueEntryType,
    QueuePermission,
    QueueStaffRole,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import type { BranchStaffAuthorization } from "./branch_staff_authorization_service.js";

export type OperationalQueueEntryListQuery = {
    page: number;
    limit: number;
    status?: Array<(typeof QueueEntryStatus)[keyof typeof QueueEntryStatus]>;
    laneId?: string;
};

export type OperationalQueueEntryItem = {
    id: string;
    branchId: string;
    entryType: (typeof QueueEntryType)[keyof typeof QueueEntryType];
    status: (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus];
    capacityReserved: boolean;
    skipCount: number;
    waitingSequence: number | null;
    queuePosition: number | null;
    customer: {
        fullName: string | null;
    };
    lane: {
        id: string;
        name: string | null;
        kind: "VISIT" | "TASK";
    };
    session: {
        id: string;
        status: string;
        openedAt: Date | null;
    };
    token: {
        id: string;
        number: number;
        prefix: string;
        display: string;
        status: string;
    } | null;
    services: Array<{
        branchServiceId: string;
        name: string;
        price: number;
        durationMinutes: number;
        order: number;
    }>;
    assignedStaff: {
        id: string;
        fullName: string | null;
    } | null;
    appointment: {
        id: string;
        bookingNumber: string;
        appointmentServiceId: string;
    } | null;
    timestamps: {
        createdAt: Date;
        approvedAt: Date | null;
        calledAt: Date | null;
        responseDeadline: Date | null;
        presenceConfirmedAt: Date | null;
        assignedAt: Date | null;
        serviceStartedAt: Date | null;
        completedAt: Date | null;
        cancelledAt: Date | null;
        declinedAt: Date | null;
        noShowAt: Date | null;
    };
    reasons: {
        declineReason: string | null;
        cancellationReason: string | null;
    };
};

export type OperationalLaneFilterOption = {
    id: string;
    name: string | null;
    kind: "VISIT" | "TASK";
};

export type OperationalQueueEntryListResult =
    | {
        status: "OK";
        data: {
            items: OperationalQueueEntryItem[];
            lanes: OperationalLaneFilterOption[];
            pagination: {
                page: number;
                limit: number;
                total: number;
                totalPages: number;
                hasNext: boolean;
            };
        };
    }
    | { status: "LANE_NOT_FOUND" };

type AuthorizedContext = Extract<
    BranchStaffAuthorization,
    { status: "AUTHORIZED" }
>;

type PermissionValue = (typeof QueuePermission)[keyof typeof QueuePermission];

/**
 * Default statuses returned when the `status` query parameter is omitted:
 * active in-queue operational entries (excludes unapproved requests and terminal history).
 */
export const defaultOperationalEntryStatuses: ReadonlyArray<
    (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus]
> = [
        QueueEntryStatus.WAITING,
        QueueEntryStatus.CALLED,
        QueueEntryStatus.READY_FOR_SERVICE,
        QueueEntryStatus.IN_SERVICE,
    ];

export const queueEntryDiscoveryPermissions: readonly PermissionValue[] = [
    QueuePermission.REVIEW_REQUESTS,
    QueuePermission.APPROVE_REQUESTS,
    QueuePermission.DECLINE_REQUESTS,
    QueuePermission.ISSUE_TOKENS,
    QueuePermission.CALL_TOKENS,
    QueuePermission.SKIP_TOKENS,
    QueuePermission.CONFIRM_PRESENCE,
    QueuePermission.ASSIGN_STAFF,
    QueuePermission.REASSIGN_STAFF,
    QueuePermission.EXECUTE_SERVICE,
    QueuePermission.CANCEL_ENTRIES,
    QueuePermission.CHECK_IN_APPOINTMENTS,
    QueuePermission.MANAGE_SESSIONS,
    QueuePermission.MANAGE_LANES,
    QueuePermission.MANAGE_CAPACITY,
];

const coordinatorOrOversightPermissions: readonly PermissionValue[] = [
    QueuePermission.REVIEW_REQUESTS,
    QueuePermission.APPROVE_REQUESTS,
    QueuePermission.DECLINE_REQUESTS,
    QueuePermission.ISSUE_TOKENS,
    QueuePermission.CALL_TOKENS,
    QueuePermission.SKIP_TOKENS,
    QueuePermission.CONFIRM_PRESENCE,
    QueuePermission.ASSIGN_STAFF,
    QueuePermission.REASSIGN_STAFF,
    QueuePermission.CANCEL_ENTRIES,
    QueuePermission.CHECK_IN_APPOINTMENTS,
    QueuePermission.MANAGE_SESSIONS,
    QueuePermission.MANAGE_LANES,
    QueuePermission.MANAGE_CAPACITY,
];

type RawDiscoveryRow = {
    id: string;
    branch_id: string;
    entry_type: (typeof QueueEntryType)[keyof typeof QueueEntryType];
    status: (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus];
    capacity_reserved: boolean;
    skip_count: number;
    waiting_sequence: number | null;
    queue_position_sequence: number | null;
    customer_full_name: string | null;
    lane_id: string;
    lane_name: string | null;
    lane_kind: "VISIT" | "TASK";
    session_id: string;
    session_status: string;
    session_opened_at: Date | null;
    token_id: string | null;
    token_number: number | null;
    token_letter: string | null;
    token_display: string | null;
    token_status: string | null;
    assigned_staff_id: string | null;
    assigned_staff_name: string | null;
    appointment_service_id: string | null;
    appointment_id: string | null;
    appointment_booking_number: string | null;
    created_at: Date;
    approved_at: Date | null;
    called_at: Date | null;
    presence_confirmation_deadline_at: Date | null;
    presence_confirmed_at: Date | null;
    assigned_at: Date | null;
    service_started_at: Date | null;
    completed_at: Date | null;
    cancelled_at: Date | null;
    declined_at: Date | null;
    no_show_at: Date | null;
    decline_reason: string | null;
    cancellation_reason: string | null;
    services: Array<{
        branchServiceId: string;
        name: string;
        price: number;
        durationMinutes: number;
        order: number;
    }>;
};

/**
 * Lists branch queue entries for authorized staff using database-level filtering,
 * deterministic lifecycle/FIFO ordering, pagination, and actor assignment scoping.
 */
export const listOperationalBranchQueueEntries = async (
    branchId: string,
    authorization: AuthorizedContext,
    query: OperationalQueueEntryListQuery,
): Promise<OperationalQueueEntryListResult> => {
    if (query.laneId) {
        const lane = await prisma.queueLane.findFirst({
            where: { id: query.laneId, branchId },
            select: { id: true },
        });
        if (!lane) {
            return { status: "LANE_NOT_FOUND" };
        }
    }

    const hasOversightOrCoordinator =
        authorization.isOwner ||
        authorization.roles.has(QueueStaffRole.BRANCH_MANAGER) ||
        coordinatorOrOversightPermissions.some((permission) =>
            authorization.permissions.has(permission),
        );

    const conditions: Prisma.Sql[] = [
        Prisma.sql`entry."branch_id" = ${branchId}::uuid`,
    ];

    // Pure SERVICE_STAFF (EXECUTE_SERVICE only, without coordinator/oversight permissions)
    // can discover only entries assigned to their own branchStaffId.
    if (!hasOversightOrCoordinator) {
        if (!authorization.branchStaffId) {
            return {
                status: "OK",
                data: {
                    items: [],
                    lanes: [],
                    pagination: {
                        page: query.page,
                        limit: query.limit,
                        total: 0,
                        totalPages: 0,
                        hasNext: false,
                    },
                },
            };
        }

        conditions.push(
            Prisma.sql`entry."assigned_staff_id" = ${authorization.branchStaffId}::uuid`,
        );
    }

    if (query.laneId) {
        conditions.push(
            Prisma.sql`entry."queue_lane_id" = ${query.laneId}::uuid`,
        );
    }

    const targetStatuses =
        query.status && query.status.length > 0
            ? query.status
            : defaultOperationalEntryStatuses;

    const statusList = Prisma.join(
        targetStatuses.map((value) => Prisma.sql`${value}::"QueueEntryStatus"`),
    );
    conditions.push(Prisma.sql`entry."status" IN (${statusList})`);

    const whereClause = Prisma.join(conditions, " AND ");
    const offset = (query.page - 1) * query.limit;

    const [countRows, laneRows, rows] = await prisma.$transaction([
        prisma.$queryRaw<Array<{ total: number }>>`
      SELECT COUNT(*)::INTEGER AS "total"
      FROM "queue_entries" AS entry
      WHERE ${whereClause}
    `,
        prisma.queueLane.findMany({
            where: { branchId, isActive: true },
            orderBy: [{ kind: "asc" }, { createdAt: "asc" }, { id: "asc" }],
            select: { id: true, name: true, kind: true },
        }),
        prisma.$queryRaw<RawDiscoveryRow[]>`
      SELECT
        entry."id",
        entry."branch_id",
        entry."entry_type"::text AS "entry_type",
        entry."status",
        entry."capacity_reserved",
        entry."skip_count",
        entry."waiting_sequence",
        entry."queue_position_sequence",
        customer."full_name" AS "customer_full_name",
        lane."id" AS "lane_id",
        lane."name" AS "lane_name",
        lane."kind"::text AS "lane_kind",
        session."id" AS "session_id",
        session."status"::text AS "session_status",
        session."opened_at" AS "session_opened_at",
        token."id" AS "token_id",
        token."token_number",
        token."token_letter",
        token."token_display",
        token."status" AS "token_status",
        entry."assigned_staff_id",
        assignee_user."full_name" AS "assigned_staff_name",
        entry."appointment_service_id",
        apt."id" AS "appointment_id",
        apt."booking_number" AS "appointment_booking_number",
        entry."created_at",
        entry."approved_at",
        entry."called_at",
        entry."presence_confirmation_deadline_at",
        entry."presence_confirmed_at",
        entry."assigned_at",
        entry."service_started_at",
        entry."completed_at",
        entry."cancelled_at",
        entry."declined_at",
        entry."no_show_at",
        entry."decline_reason",
        entry."cancellation_reason",
        COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object(
                'branchServiceId', entry_svc."branch_service_id",
                'name', entry_svc."service_name_snapshot",
                'price', entry_svc."service_price_snapshot"::double precision,
                'durationMinutes', entry_svc."duration_minutes_snapshot",
                'order', entry_svc."service_order"
              )
              ORDER BY entry_svc."service_order" ASC, entry_svc."id" ASC
            )
            FROM "queue_entry_services" AS entry_svc
            WHERE entry_svc."queue_entry_id" = entry."id"
              AND entry_svc."branch_id" = entry."branch_id"
          ),
          '[]'::jsonb
        ) AS "services"
      FROM "queue_entries" AS entry
      INNER JOIN "users" AS customer
        ON customer."id" = entry."customer_id"
      INNER JOIN "queue_lanes" AS lane
        ON lane."id" = entry."queue_lane_id"
       AND lane."branch_id" = entry."branch_id"
      INNER JOIN "queue_session_lanes" AS session_lane
        ON session_lane."id" = entry."session_lane_id"
       AND session_lane."branch_id" = entry."branch_id"
      INNER JOIN "queue_sessions" AS session
        ON session."id" = session_lane."session_id"
      LEFT JOIN "queue_tokens" AS token
        ON token."queue_entry_id" = entry."id"
       AND token."session_lane_id" = entry."session_lane_id"
      LEFT JOIN "branch_staff" AS assignee
        ON assignee."id" = entry."assigned_staff_id"
      LEFT JOIN "business_members" AS assignee_member
        ON assignee_member."id" = assignee."member_id"
      LEFT JOIN "users" AS assignee_user
        ON assignee_user."id" = assignee_member."user_id"
      LEFT JOIN "appointment_services" AS apt_svc
        ON apt_svc."id" = entry."appointment_service_id"
      LEFT JOIN "appointments" AS apt
        ON apt."id" = apt_svc."appointment_id"
      WHERE ${whereClause}
      ORDER BY
        CASE entry."status"
          WHEN 'IN_SERVICE' THEN 1
          WHEN 'READY_FOR_SERVICE' THEN 2
          WHEN 'CALLED' THEN 3
          WHEN 'WAITING' THEN 4
          WHEN 'PENDING_APPROVAL' THEN 5
          ELSE 6
        END ASC,
        CASE WHEN entry."status" = 'WAITING' AND entry."queue_position_sequence" IS NULL THEN 0 ELSE 1 END ASC,
        CASE WHEN entry."status" = 'WAITING' THEN entry."queue_position_sequence" ELSE NULL END ASC NULLS LAST,
        CASE WHEN entry."status" = 'WAITING' AND entry."waiting_sequence" IS NULL THEN 0 ELSE 1 END ASC,
        CASE WHEN entry."status" = 'WAITING' THEN entry."waiting_sequence" ELSE NULL END ASC NULLS LAST,
        CASE WHEN entry."status" = 'IN_SERVICE' THEN entry."service_started_at" ELSE NULL END ASC NULLS LAST,
        CASE WHEN entry."status" = 'READY_FOR_SERVICE' THEN entry."presence_confirmed_at" ELSE NULL END ASC NULLS LAST,
        CASE WHEN entry."status" = 'CALLED' THEN entry."called_at" ELSE NULL END ASC NULLS LAST,
        CASE WHEN entry."status" = 'WAITING' THEN COALESCE(entry."approved_at", entry."created_at") ELSE NULL END ASC NULLS LAST,
        CASE WHEN entry."status" = 'PENDING_APPROVAL' THEN entry."created_at" ELSE NULL END ASC NULLS LAST,
        CASE
          WHEN entry."status" IN ('COMPLETED', 'CANCELLED', 'DECLINED', 'NO_SHOW') THEN
            COALESCE(entry."completed_at", entry."cancelled_at", entry."declined_at", entry."no_show_at", entry."updated_at")
          ELSE NULL
        END DESC NULLS LAST,
        entry."created_at" ASC,
        entry."id" ASC
      LIMIT ${query.limit}
      OFFSET ${offset}
    `,
    ]);

    const total = countRows[0]?.total ?? 0;
    const totalPages = Math.ceil(total / query.limit);

    return {
        status: "OK",
        data: {
            items: rows.map((row) => ({
                id: row.id,
                branchId: row.branch_id,
                entryType: row.entry_type,
                status: row.status,
                capacityReserved: row.capacity_reserved,
                skipCount: row.skip_count,
                waitingSequence: row.waiting_sequence,
                queuePosition: row.queue_position_sequence,
                customer: {
                    fullName: row.customer_full_name,
                },
                lane: {
                    id: row.lane_id,
                    name: row.lane_name,
                    kind: row.lane_kind,
                },
                session: {
                    id: row.session_id,
                    status: row.session_status,
                    openedAt: row.session_opened_at,
                },
                token: row.token_id
                    ? {
                        id: row.token_id,
                        number: row.token_number!,
                        prefix: row.token_letter!,
                        display: row.token_display!,
                        status: row.token_status!,
                    }
                    : null,
                services: row.services,
                assignedStaff: row.assigned_staff_id
                    ? {
                        id: row.assigned_staff_id,
                        fullName: row.assigned_staff_name,
                    }
                    : null,
                appointment:
                    row.appointment_service_id && row.appointment_id
                        ? {
                            id: row.appointment_id,
                            bookingNumber: row.appointment_booking_number ?? "",
                            appointmentServiceId: row.appointment_service_id,
                        }
                        : null,
                timestamps: {
                    createdAt: row.created_at,
                    approvedAt: row.approved_at,
                    calledAt: row.called_at,
                    responseDeadline: row.presence_confirmation_deadline_at,
                    presenceConfirmedAt: row.presence_confirmed_at,
                    assignedAt: row.assigned_at,
                    serviceStartedAt: row.service_started_at,
                    completedAt: row.completed_at,
                    cancelledAt: row.cancelled_at,
                    declinedAt: row.declined_at,
                    noShowAt: row.no_show_at,
                },
                reasons: {
                    declineReason: row.decline_reason,
                    cancellationReason: row.cancellation_reason,
                },
            })),
            lanes: laneRows.map((lane) => ({
                id: lane.id,
                name: lane.name,
                kind: lane.kind as "VISIT" | "TASK",
            })),
            pagination: {
                page: query.page,
                limit: query.limit,
                total,
                totalPages,
                hasNext: query.page < totalPages,
            },
        },
    };
};

