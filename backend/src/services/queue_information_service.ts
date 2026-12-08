import { prisma } from "../lib/prisma.js";

type QueueInformation = {
  branch: {
    id: string;
    name: string;
    businessName: string;
    operatingModel: "VISIT" | "TASK" | null;
  };
  configurationStatus: "CONFIGURED" | "NOT_CONFIGURED";
  availability:
    | "NOT_CONFIGURED"
    | "NO_ACTIVE_SESSION"
    | "STOPPING_INCOMING"
    | "OPEN"
    | "NO_AVAILABLE_LANES";
  session: {
    status: "open" | "stopping_incoming";
    openedAt: string | null;
    acceptsIncoming: boolean;
  } | null;
  lanes: Array<{
    name: string | null;
    type: "VISIT" | "TASK";
    active: boolean;
    service: { id: string; name: string } | null;
    paused: boolean | null;
    capacity: number | null;
    availableCapacity: number | null;
    waitingCount: number | null;
    calledCount: number | null;
    currentlyServing: string[];
    acceptsNewRequests: boolean;
  }>;
  services: Array<{
    id: string;
    branchServiceId: string;
    name: string;
    active: boolean;
    queueEnabled: boolean;
    acceptsNewRequests: boolean;
  }>;
};

type QueueInformationRow = { data: QueueInformation };

export const getBranchQueueInformation = async (
  branchId: string,
): Promise<QueueInformation | null> => {
  const rows = await prisma.$queryRaw<QueueInformationRow[]>`
    WITH branch_data AS MATERIALIZED (
      SELECT
        branch."id",
        branch."name",
        branch."business_id",
        business."name" AS "business_name",
        configuration."operating_model",
        configuration."timezone",
        configuration."closing_time"
      FROM "branches" AS branch
      JOIN "businesses" AS business
        ON business."id" = branch."business_id"
      LEFT JOIN "queue_branch_configurations" AS configuration
        ON configuration."branch_id" = branch."id"
      WHERE branch."id" = ${branchId}::uuid
        AND branch."is_active"
        AND business."status" = 'active'
        AND (business."verification_status" IS NULL OR business."verification_status" = 'APPROVED')
    ),
    queue_configuration AS (
      SELECT
        branch_data.*,
        (
          branch_data."operating_model" IS NOT NULL
          AND branch_data."timezone" IS NOT NULL
          AND btrim(branch_data."timezone") <> ''
          AND branch_data."closing_time" IS NOT NULL
          AND NOT EXISTS (
            SELECT 1
            FROM "queue_lanes" AS lane
            WHERE lane."branch_id" = branch_data."id"
              AND lane."is_active"
              AND (
                lane."name" IS NULL OR btrim(lane."name") = ''
                OR lane."capacity" IS NULL
                OR lane."token_prefix" IS NULL
                OR btrim(lane."token_prefix") = ''
              )
          )
          AND EXISTS (
            SELECT 1
            FROM "queue_lanes" AS lane
            WHERE lane."branch_id" = branch_data."id"
              AND lane."is_active"
              AND lane."name" IS NOT NULL
              AND btrim(lane."name") <> ''
              AND lane."capacity" IS NOT NULL
              AND lane."token_prefix" IS NOT NULL
              AND btrim(lane."token_prefix") <> ''
              AND (
                (
                  branch_data."operating_model" = 'VISIT'
                  AND lane."kind" = 'VISIT'
                  AND lane."branch_service_id" IS NULL
                )
                OR (
                  branch_data."operating_model" = 'TASK'
                  AND lane."kind" = 'TASK'
                  AND lane."branch_service_id" IS NOT NULL
                )
              )
          )
        ) AS "is_complete"
      FROM branch_data
    ),
    active_session AS (
      SELECT
        session."id",
        session."status",
        session."opened_at"
      FROM "queue_sessions" AS session
      JOIN queue_configuration AS configuration
        ON configuration."id" = session."branch_id"
      WHERE session."status" IN ('open', 'stopping_incoming')
    ),
    lane_source AS (
      SELECT
        lane."id",
        lane."kind",
        lane."name",
        lane."is_active",
        lane."branch_service_id",
        snapshot."id" AS "session_lane_id",
        snapshot."capacity" AS "session_capacity",
        snapshot."reserved_count",
        snapshot."is_paused",
        lane."capacity" AS "configured_capacity"
      FROM active_session AS session
      JOIN "queue_session_lanes" AS snapshot
        ON snapshot."session_id" = session."id"
      JOIN "queue_lanes" AS lane
        ON lane."id" = snapshot."lane_id"
       AND lane."branch_id" = snapshot."branch_id"
      JOIN queue_configuration AS configuration
        ON configuration."id" = lane."branch_id"
      WHERE lane."kind"::text = configuration."operating_model"::text
        AND (
          configuration."operating_model" <> 'TASK'
          OR lane."branch_service_id" IS NOT NULL
        )

      UNION ALL

      SELECT
        lane."id",
        lane."kind",
        lane."name",
        lane."is_active",
        lane."branch_service_id",
        NULL::uuid AS "session_lane_id",
        NULL::integer AS "session_capacity",
        NULL::integer AS "reserved_count",
        NULL::boolean AS "is_paused",
        lane."capacity" AS "configured_capacity"
      FROM queue_configuration AS configuration
      JOIN "queue_lanes" AS lane
        ON lane."branch_id" = configuration."id"
      WHERE NOT EXISTS (SELECT 1 FROM active_session)
        AND lane."kind"::text = configuration."operating_model"::text
        AND (
          configuration."operating_model" <> 'TASK'
          OR lane."branch_service_id" IS NOT NULL
        )
    ),
    lane_state AS (
      SELECT
        lane_source.*,
        session."status" AS "session_status",
        branch_service."id" AS "resolved_branch_service_id",
        branch_service."is_active" AS "service_active",
        branch_service."queue_enabled",
        service."id" AS "service_id",
        service."name" AS "service_name",
        CASE
          WHEN lane_source."session_lane_id" IS NULL THEN NULL
          ELSE entry_counts."waiting_count"
        END AS "waiting_count",
        CASE
          WHEN lane_source."session_lane_id" IS NULL THEN NULL
          ELSE entry_counts."called_count"
        END AS "called_count",
        COALESCE(entry_counts."currently_serving", '[]'::jsonb)
          AS "currently_serving",
        CASE
          WHEN lane_source."session_lane_id" IS NULL THEN NULL
          ELSE GREATEST(
            lane_source."session_capacity" - lane_source."reserved_count",
            0
          )
        END AS "available_capacity",
        COALESCE((
          configuration."is_complete"
          AND session."status" = 'open'
          AND lane_source."is_active"
          AND NOT COALESCE(lane_source."is_paused", FALSE)
          AND CASE
            WHEN configuration."operating_model" = 'VISIT' THEN EXISTS (
              SELECT 1
              FROM "branch_services" AS eligible_branch_service
              JOIN "services" AS eligible_service
                ON eligible_service."id" = eligible_branch_service."service_id"
              WHERE eligible_branch_service."branch_id" = configuration."id"
                AND eligible_branch_service."is_active"
                AND eligible_branch_service."queue_enabled"
                AND eligible_service."business_id" = configuration."business_id"
            )
            WHEN configuration."operating_model" = 'TASK' THEN
              COALESCE(
                branch_service."is_active"
                AND branch_service."queue_enabled"
                AND service."id" IS NOT NULL,
                FALSE
              )
            ELSE FALSE
          END
        ), FALSE) AS "accepts_new_requests"
      FROM lane_source
      CROSS JOIN queue_configuration AS configuration
      LEFT JOIN active_session AS session ON TRUE
      LEFT JOIN "branch_services" AS branch_service
        ON branch_service."branch_id" = configuration."id"
       AND branch_service."id" = lane_source."branch_service_id"
      LEFT JOIN "services" AS service
        ON service."id" = branch_service."service_id"
       AND service."business_id" = configuration."business_id"
      LEFT JOIN LATERAL (
        SELECT
          count(*) FILTER (WHERE entry."status" = 'WAITING')::integer
            AS "waiting_count",
          count(*) FILTER (WHERE entry."status" = 'CALLED')::integer
            AS "called_count",
          COALESCE(
            jsonb_agg(token."token_display" ORDER BY token."token_number")
              FILTER (
                WHERE entry."status" = 'IN_SERVICE'
                  AND token."token_display" IS NOT NULL
              ),
            '[]'::jsonb
          ) AS "currently_serving"
        FROM "queue_entries" AS entry
        LEFT JOIN "queue_tokens" AS token
          ON token."queue_entry_id" = entry."id"
         AND token."session_lane_id" = entry."session_lane_id"
        WHERE entry."session_lane_id" = lane_source."session_lane_id"
      ) AS entry_counts ON TRUE
    )
    SELECT jsonb_build_object(
      'branch', jsonb_build_object(
        'id', configuration."id",
        'name', configuration."name",
        'businessName', configuration."business_name",
        'operatingModel', configuration."operating_model"
      ),
      'configurationStatus',
        CASE WHEN configuration."is_complete"
          THEN 'CONFIGURED'
          ELSE 'NOT_CONFIGURED'
        END,
      'availability',
        CASE
          WHEN NOT configuration."is_complete" THEN 'NOT_CONFIGURED'
          WHEN session."id" IS NULL THEN 'NO_ACTIVE_SESSION'
          WHEN session."status" = 'stopping_incoming' THEN 'STOPPING_INCOMING'
          WHEN EXISTS (
            SELECT 1 FROM lane_state WHERE lane_state."accepts_new_requests"
          ) THEN 'OPEN'
          ELSE 'NO_AVAILABLE_LANES'
        END,
      'session',
        CASE
          WHEN session."id" IS NULL THEN NULL
          ELSE jsonb_build_object(
            'status', session."status",
            'openedAt', session."opened_at",
            'acceptsIncoming', COALESCE((
              SELECT bool_or(lane_state."accepts_new_requests")
              FROM lane_state
            ), FALSE)
          )
        END,
      'lanes', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'name', lane_state."name",
            'type', lane_state."kind",
            'active', lane_state."is_active",
            'service',
              CASE
                WHEN lane_state."kind" = 'TASK'
                  AND lane_state."service_id" IS NOT NULL
                THEN jsonb_build_object(
                  'id', lane_state."service_id",
                  'name', lane_state."service_name"
                )
                ELSE NULL
              END,
            'paused', lane_state."is_paused",
            'capacity', COALESCE(
              lane_state."session_capacity",
              lane_state."configured_capacity"
            ),
            'availableCapacity', lane_state."available_capacity",
            'waitingCount', lane_state."waiting_count",
            'calledCount', lane_state."called_count",
            'currentlyServing', lane_state."currently_serving",
            'acceptsNewRequests', lane_state."accepts_new_requests"
          )
          ORDER BY lane_state."kind", lane_state."name"
        )
        FROM lane_state
      ), '[]'::jsonb),
      'services', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', branch_service."service_id",
            'branchServiceId', branch_service."id",
            'name', service."name",
            'active', branch_service."is_active",
            'queueEnabled', branch_service."queue_enabled",
            'acceptsNewRequests',
              COALESCE(
                configuration."is_complete"
                AND session."status" = 'open'
                AND branch_service."is_active"
                AND branch_service."queue_enabled"
                AND EXISTS (
                  SELECT 1
                  FROM lane_state
                  WHERE lane_state."accepts_new_requests"
                    AND (
                      (
                        configuration."operating_model" = 'VISIT'
                        AND lane_state."kind" = 'VISIT'
                      )
                      OR (
                        configuration."operating_model" = 'TASK'
                        AND lane_state."branch_service_id" = branch_service."id"
                      )
                    )
                ),
                FALSE
              )
          )
          ORDER BY service."name", branch_service."id"
        )
        FROM "branch_services" AS branch_service
        JOIN "services" AS service
          ON service."id" = branch_service."service_id"
         AND service."business_id" = configuration."business_id"
        WHERE branch_service."branch_id" = configuration."id"
      ), '[]'::jsonb)
    ) AS "data"
    FROM queue_configuration AS configuration
    LEFT JOIN active_session AS session ON TRUE
  `;

  return rows[0]?.data ?? null;
};
