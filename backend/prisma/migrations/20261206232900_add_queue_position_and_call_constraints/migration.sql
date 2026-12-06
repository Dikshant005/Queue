ALTER TABLE "queue_session_lanes"
ADD COLUMN "last_queue_position_sequence" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "queue_entries"
ADD COLUMN "queue_position_sequence" INTEGER;

WITH ordered_entries AS (
  SELECT
    "id",
    "session_lane_id",
    ROW_NUMBER() OVER (
      PARTITION BY "session_lane_id"
      ORDER BY
        CASE WHEN "waiting_sequence" IS NULL THEN 0 ELSE 1 END,
        "waiting_sequence" ASC NULLS LAST,
        COALESCE("approved_at", "created_at") ASC,
        "created_at" ASC,
        "id" ASC
    ) AS position
  FROM "queue_entries"
  WHERE "status" IN ('WAITING', 'CALLED', 'READY_FOR_SERVICE', 'IN_SERVICE')
)
UPDATE "queue_entries" AS entry
SET "queue_position_sequence" = ordered."position"
FROM ordered_entries AS ordered
WHERE entry."id" = ordered."id";

UPDATE "queue_session_lanes" AS session_lane
SET "last_queue_position_sequence" = positions.last_position
FROM (
  SELECT "session_lane_id", MAX("queue_position_sequence") AS last_position
  FROM "queue_entries"
  WHERE "queue_position_sequence" IS NOT NULL
  GROUP BY "session_lane_id"
) AS positions
WHERE session_lane."id" = positions."session_lane_id";

ALTER TABLE "queue_session_lanes"
ADD CONSTRAINT "chk_session_lane_queue_position_sequence_nonnegative"
CHECK ("last_queue_position_sequence" >= 0);

ALTER TABLE "queue_entries"
DROP CONSTRAINT "chk_queue_entry_reserved_status";

ALTER TABLE "queue_entries"
ADD CONSTRAINT "chk_queue_entry_reserved_status" CHECK (
  "status" NOT IN ('WAITING', 'CALLED', 'READY_FOR_SERVICE', 'IN_SERVICE')
  OR "capacity_reserved"
);

DROP INDEX "uq_visit_customer_branch_active";
CREATE UNIQUE INDEX "uq_visit_customer_branch_active"
ON "queue_entries" ("customer_id", "branch_id")
WHERE "entry_type" = 'CUSTOMER_VISIT'
  AND "status" IN (
    'PENDING_APPROVAL', 'WAITING', 'CALLED', 'READY_FOR_SERVICE', 'IN_SERVICE'
  );

DROP INDEX "uq_task_customer_branch_lane_active";
CREATE UNIQUE INDEX "uq_task_customer_branch_lane_active"
ON "queue_entries" ("customer_id", "branch_id", "queue_lane_id")
WHERE "entry_type" = 'CUSTOMER_TASK'
  AND "status" IN (
    'PENDING_APPROVAL', 'WAITING', 'CALLED', 'READY_FOR_SERVICE', 'IN_SERVICE'
  );

CREATE UNIQUE INDEX "uq_queue_entry_lane_position_sequence"
ON "queue_entries" ("session_lane_id", "queue_position_sequence")
WHERE "queue_position_sequence" IS NOT NULL;

CREATE INDEX "queue_entries_session_lane_id_status_queue_position_sequence_idx"
ON "queue_entries" ("session_lane_id", "status", "queue_position_sequence");
