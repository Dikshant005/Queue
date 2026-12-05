CREATE TYPE "QueueOperatingModel" AS ENUM ('VISIT', 'TASK');
CREATE TYPE "QueueSessionStatus" AS ENUM ('open', 'stopping_incoming', 'closed');
CREATE TYPE "QueueTokenOrigin" AS ENUM ('LEGACY', 'QUEUE_ENTRY');
CREATE TYPE "QueueLaneKind" AS ENUM ('VISIT', 'TASK');
CREATE TYPE "QueueAuditActorType" AS ENUM ('BUSINESS_OWNER', 'BRANCH_STAFF', 'SYSTEM', 'OTHER_USER');
CREATE TYPE "QueueEntryType" AS ENUM ('CUSTOMER_VISIT', 'CUSTOMER_TASK', 'APPOINTMENT_SERVICE');
CREATE TYPE "QueueEntryStatus" AS ENUM (
  'PENDING_APPROVAL',
  'WAITING',
  'CALLED',
  'IN_SERVICE',
  'COMPLETED',
  'CANCELLED',
  'DECLINED',
  'NO_SHOW'
);
CREATE TYPE "QueueEntryAction" AS ENUM (
  'CREATED',
  'APPROVED',
  'DECLINED',
  'TOKEN_ALLOCATED',
  'CALLED',
  'SKIPPED',
  'PRESENCE_CONFIRMED',
  'ASSIGNED',
  'REASSIGNED',
  'SERVICE_STARTED',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW'
);
CREATE TYPE "QueueSessionEventType" AS ENUM ('OPENED', 'INCOMING_STOPPED', 'INCOMING_RESUMED', 'CLOSED');
CREATE TYPE "QueueLaneEventType" AS ENUM ('PAUSED', 'RESUMED');
CREATE TYPE "QueueStaffRole" AS ENUM ('BRANCH_MANAGER', 'QUEUE_OPERATOR', 'SERVICE_STAFF');
CREATE TYPE "QueuePermission" AS ENUM (
  'MANAGE_SESSIONS',
  'MANAGE_LANES',
  'MANAGE_CAPACITY',
  'REVIEW_REQUESTS',
  'APPROVE_REQUESTS',
  'DECLINE_REQUESTS',
  'CALL_TOKENS',
  'SKIP_TOKENS',
  'CONFIRM_PRESENCE',
  'ASSIGN_STAFF',
  'REASSIGN_STAFF',
  'EXECUTE_SERVICE',
  'CANCEL_ENTRIES',
  'CHECK_IN_APPOINTMENTS'
);

ALTER TABLE "branch_services"
ADD CONSTRAINT "branch_services_branch_id_id_key" UNIQUE ("branch_id", "id");

ALTER TABLE "appointment_services"
ADD COLUMN "id" UUID;

UPDATE "appointment_services"
SET "id" = gen_random_uuid()
WHERE "id" IS NULL;

ALTER TABLE "appointment_services"
ALTER COLUMN "id" SET NOT NULL;

ALTER TABLE "appointment_services"
DROP CONSTRAINT "appointment_services_pkey";

ALTER TABLE "appointment_services"
ADD CONSTRAINT "appointment_services_pkey" PRIMARY KEY ("id");

ALTER TABLE "appointment_services"
ADD CONSTRAINT "appointment_services_appointment_id_branch_service_id_key"
UNIQUE ("appointment_id", "branch_service_id");

ALTER TABLE "queue_sessions"
ALTER COLUMN "branch_service_id" DROP NOT NULL;

ALTER TABLE "queue_sessions"
ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "queue_sessions"
ALTER COLUMN "status" TYPE "QueueSessionStatus"
USING lower("status")::"QueueSessionStatus";

ALTER TABLE "queue_sessions"
ALTER COLUMN "status" SET DEFAULT 'open';

ALTER TABLE "queue_sessions"
ADD COLUMN "branch_id" UUID,
ADD COLUMN "branch_close_at" TIMESTAMP(3),
ADD COLUMN "branch_close_processed_at" TIMESTAMP(3),
ADD COLUMN "opened_at" TIMESTAMP(3),
ADD COLUMN "lane_snapshots_locked_at" TIMESTAMP(3),
ADD COLUMN "stopped_incoming_at" TIMESTAMP(3),
ADD COLUMN "closed_at" TIMESTAMP(3);

ALTER TABLE "queue_sessions"
ADD CONSTRAINT "queue_sessions_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_sessions"
ADD CONSTRAINT "queue_sessions_branch_id_branch_service_id_fkey"
FOREIGN KEY ("branch_id", "branch_service_id")
REFERENCES "branch_services"("branch_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_sessions"
ADD CONSTRAINT "queue_sessions_id_branch_id_key" UNIQUE ("id", "branch_id");

ALTER TABLE "queue_tokens"
ADD COLUMN "queue_entry_id" UUID,
ADD COLUMN "session_lane_id" UUID,
ADD COLUMN "origin" "QueueTokenOrigin" NOT NULL DEFAULT 'LEGACY';

ALTER TABLE "queue_tokens"
ALTER COLUMN "origin" SET DEFAULT 'QUEUE_ENTRY';

ALTER TABLE "queue_tokens"
ADD CONSTRAINT "queue_tokens_queue_entry_id_session_lane_id_key"
UNIQUE ("queue_entry_id", "session_lane_id"),
ADD CONSTRAINT "chk_queue_token_entry_session_lane_pair" CHECK (
  ("origin" = 'LEGACY'
    AND "queue_entry_id" IS NULL
    AND "session_lane_id" IS NULL)
  OR
  ("origin" = 'QUEUE_ENTRY'
    AND "queue_entry_id" IS NOT NULL
    AND "session_lane_id" IS NOT NULL)
);

CREATE FUNCTION "enforce_queue_token_origin"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW."origin" = 'LEGACY' THEN
    RAISE EXCEPTION 'new queue tokens must be queue-entry backed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE'
    AND OLD."origin" <> 'LEGACY'
    AND NEW."origin" = 'LEGACY' THEN
    RAISE EXCEPTION 'queue tokens cannot be changed back to legacy'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "queue_tokens_require_entry_origin"
BEFORE INSERT OR UPDATE OF "origin" ON "queue_tokens"
FOR EACH ROW
EXECUTE FUNCTION "enforce_queue_token_origin"();

DROP INDEX "queue_tokens_queue_session_id_token_number_key";

CREATE INDEX "queue_tokens_queue_session_id_token_number_idx"
ON "queue_tokens" ("queue_session_id", "token_number");

ALTER TABLE "queue_tokens"
DROP CONSTRAINT "queue_tokens_queue_session_id_fkey";

ALTER TABLE "queue_tokens"
ADD CONSTRAINT "queue_tokens_queue_session_id_fkey"
FOREIGN KEY ("queue_session_id") REFERENCES "queue_sessions"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_tokens"
DROP CONSTRAINT "queue_tokens_user_id_fkey";

ALTER TABLE "queue_tokens"
ADD CONSTRAINT "queue_tokens_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_token_events"
DROP CONSTRAINT "queue_token_events_queue_token_id_fkey";

ALTER TABLE "queue_token_events"
ADD CONSTRAINT "queue_token_events_queue_token_id_fkey"
FOREIGN KEY ("queue_token_id") REFERENCES "queue_tokens"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "business_ownerships" (
  "business_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "business_ownerships_pkey" PRIMARY KEY ("business_id", "user_id")
);

CREATE TABLE "queue_branch_configurations" (
  "id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "operating_model" "QueueOperatingModel" NOT NULL,
  "timezone" TEXT,
  "closing_time" TIME(0),
  "appointment_early_check_in_minutes" INTEGER NOT NULL DEFAULT 0,
  "appointment_late_grace_minutes" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "queue_branch_configurations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "queue_branch_configurations_branch_id_key" UNIQUE ("branch_id"),
  CONSTRAINT "chk_queue_branch_timezone_not_blank"
    CHECK ("timezone" IS NULL OR btrim("timezone") <> '')
);

CREATE TABLE "queue_lanes" (
  "id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "kind" "QueueLaneKind" NOT NULL,
  "branch_service_id" UUID,
  "name" TEXT,
  "capacity" INTEGER,
  "token_prefix" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "queue_lanes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "queue_lanes_id_branch_id_key" UNIQUE ("id", "branch_id"),
  CONSTRAINT "chk_queue_lane_service_type" CHECK (
    ("kind" = 'VISIT' AND "branch_service_id" IS NULL)
    OR
    ("kind" = 'TASK' AND "branch_service_id" IS NOT NULL)
  ),
  CONSTRAINT "chk_queue_lane_capacity"
    CHECK ("capacity" IS NULL OR "capacity" >= 0),
  CONSTRAINT "chk_queue_lane_name_not_blank"
    CHECK ("name" IS NULL OR btrim("name") <> ''),
  CONSTRAINT "chk_queue_lane_token_prefix_not_blank"
    CHECK ("token_prefix" IS NULL OR btrim("token_prefix") <> '')
);

CREATE TABLE "queue_session_lanes" (
  "id" UUID NOT NULL,
  "session_id" UUID NOT NULL,
  "lane_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "capacity" INTEGER NOT NULL,
  "reserved_count" INTEGER NOT NULL DEFAULT 0,
  "last_token_number" INTEGER NOT NULL DEFAULT 0,
  "last_waiting_sequence" INTEGER NOT NULL DEFAULT 0,
  "token_prefix" TEXT NOT NULL,
  "is_paused" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "queue_session_lanes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_session_lane_capacity" CHECK ("capacity" >= 0),
  CONSTRAINT "chk_session_lane_token_prefix_not_blank"
    CHECK (btrim("token_prefix") <> ''),
  CONSTRAINT "chk_session_lane_reservations"
    CHECK ("reserved_count" >= 0 AND "reserved_count" <= "capacity"),
  CONSTRAINT "chk_session_lane_counters_nonnegative"
    CHECK ("last_token_number" >= 0 AND "last_waiting_sequence" >= 0),
  CONSTRAINT "queue_session_lanes_id_branch_id_lane_id_key"
    UNIQUE ("id", "branch_id", "lane_id"),
  CONSTRAINT "queue_session_lanes_session_id_lane_id_key"
    UNIQUE ("session_id", "lane_id"),
  CONSTRAINT "queue_session_lanes_session_id_id_key"
    UNIQUE ("session_id", "id")
);

CREATE TABLE "queue_entries" (
  "id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "queue_lane_id" UUID NOT NULL,
  "session_lane_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "entry_type" "QueueEntryType" NOT NULL,
  "status" "QueueEntryStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "idempotency_key" TEXT,
  "request_fingerprint" TEXT,
  "approved_at" TIMESTAMP(3),
  "approved_by_staff_id" UUID,
  "declined_at" TIMESTAMP(3),
  "declined_by_staff_id" UUID,
  "decline_reason" TEXT,
  "decline_note" TEXT,
  "capacity_reserved" BOOLEAN NOT NULL DEFAULT false,
  "capacity_released_at" TIMESTAMP(3),
  "waiting_sequence" INTEGER,
  "skip_count" INTEGER NOT NULL DEFAULT 0,
  "called_at" TIMESTAMP(3),
  "presence_confirmation_deadline_at" TIMESTAMP(3),
  "presence_confirmed_at" TIMESTAMP(3),
  "presence_confirmed_by_staff_id" UUID,
  "assigned_staff_id" UUID,
  "assigned_at" TIMESTAMP(3),
  "service_started_at" TIMESTAMP(3),
  "completed_at" TIMESTAMP(3),
  "cancelled_at" TIMESTAMP(3),
  "cancelled_by_user_id" UUID,
  "cancellation_reason" TEXT,
  "no_show_at" TIMESTAMP(3),
  "appointment_service_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "queue_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "queue_entries_id_branch_id_key" UNIQUE ("id", "branch_id"),
  CONSTRAINT "queue_entries_id_session_lane_id_key" UNIQUE ("id", "session_lane_id"),
  CONSTRAINT "uq_appointment_service_queue_entry" UNIQUE ("appointment_service_id"),
  CONSTRAINT "chk_queue_entry_appointment_service" CHECK (
    ("entry_type" = 'APPOINTMENT_SERVICE' AND "appointment_service_id" IS NOT NULL)
    OR
    ("entry_type" IN ('CUSTOMER_VISIT', 'CUSTOMER_TASK') AND "appointment_service_id" IS NULL)
  ),
  CONSTRAINT "chk_queue_entry_idempotency_fingerprint" CHECK (
    ("idempotency_key" IS NULL AND "request_fingerprint" IS NULL)
    OR
    ("idempotency_key" IS NOT NULL AND "request_fingerprint" IS NOT NULL)
  ),
  CONSTRAINT "chk_queue_entry_capacity_release" CHECK (
    ("capacity_reserved" AND "capacity_released_at" IS NULL)
    OR
    (NOT "capacity_reserved")
  ),
  CONSTRAINT "chk_queue_entry_reserved_status" CHECK (
    "status" NOT IN ('WAITING', 'CALLED', 'IN_SERVICE')
    OR "capacity_reserved"
  ),
  CONSTRAINT "chk_queue_entry_terminal_unreserved" CHECK (
    "status" NOT IN ('COMPLETED', 'CANCELLED', 'DECLINED', 'NO_SHOW')
    OR NOT "capacity_reserved"
  )
);

CREATE TABLE "queue_entry_services" (
  "id" UUID NOT NULL,
  "queue_entry_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "branch_service_id" UUID NOT NULL,
  "service_name_snapshot" TEXT NOT NULL,
  "service_price_snapshot" DECIMAL(10,2) NOT NULL,
  "duration_minutes_snapshot" INTEGER NOT NULL,
  "service_order" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "queue_entry_services_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "queue_entry_services_queue_entry_id_service_order_key"
    UNIQUE ("queue_entry_id", "service_order"),
  CONSTRAINT "queue_entry_services_queue_entry_id_branch_service_id_key"
    UNIQUE ("queue_entry_id", "branch_service_id"),
  CONSTRAINT "chk_queue_entry_service_duration"
    CHECK ("duration_minutes_snapshot" > 0)
);

CREATE TABLE "queue_entry_events" (
  "id" UUID NOT NULL,
  "queue_entry_id" UUID NOT NULL,
  "previous_status" "QueueEntryStatus",
  "new_status" "QueueEntryStatus",
  "action" "QueueEntryAction" NOT NULL,
  "actor_type" "QueueAuditActorType" NOT NULL,
  "actor_user_id" UUID,
  "actor_staff_id" UUID,
  "reason" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "queue_entry_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_queue_entry_event_actor" CHECK (
    ("actor_type" = 'BRANCH_STAFF' AND "actor_staff_id" IS NOT NULL AND "actor_user_id" IS NULL)
    OR
    ("actor_type" IN ('BUSINESS_OWNER', 'OTHER_USER') AND "actor_user_id" IS NOT NULL AND "actor_staff_id" IS NULL)
    OR
    ("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL AND "actor_staff_id" IS NULL)
  )
);

CREATE TABLE "queue_session_events" (
  "id" UUID NOT NULL,
  "queue_session_id" UUID NOT NULL,
  "event_type" "QueueSessionEventType" NOT NULL,
  "actor_type" "QueueAuditActorType" NOT NULL,
  "actor_user_id" UUID,
  "actor_staff_id" UUID,
  "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "queue_session_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_queue_session_event_actor" CHECK (
    ("actor_type" = 'BRANCH_STAFF' AND "actor_staff_id" IS NOT NULL AND "actor_user_id" IS NULL)
    OR
    ("actor_type" IN ('BUSINESS_OWNER', 'OTHER_USER') AND "actor_user_id" IS NOT NULL AND "actor_staff_id" IS NULL)
    OR
    ("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL AND "actor_staff_id" IS NULL)
  )
);

CREATE TABLE "queue_lane_events" (
  "id" UUID NOT NULL,
  "session_lane_id" UUID NOT NULL,
  "event_type" "QueueLaneEventType" NOT NULL,
  "actor_type" "QueueAuditActorType" NOT NULL,
  "actor_user_id" UUID,
  "actor_staff_id" UUID,
  "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "queue_lane_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_queue_lane_event_actor" CHECK (
    ("actor_type" = 'BRANCH_STAFF' AND "actor_staff_id" IS NOT NULL AND "actor_user_id" IS NULL)
    OR
    ("actor_type" IN ('BUSINESS_OWNER', 'OTHER_USER') AND "actor_user_id" IS NOT NULL AND "actor_staff_id" IS NULL)
    OR
    ("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL AND "actor_staff_id" IS NULL)
  )
);

CREATE TABLE "queue_lane_capacity_history" (
  "id" UUID NOT NULL,
  "session_lane_id" UUID NOT NULL,
  "previous_capacity" INTEGER NOT NULL,
  "new_capacity" INTEGER NOT NULL,
  "actor_type" "QueueAuditActorType" NOT NULL,
  "actor_user_id" UUID,
  "actor_staff_id" UUID,
  "reason" TEXT NOT NULL,
  "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "queue_lane_capacity_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_queue_capacity_history_actor" CHECK (
    ("actor_type" = 'BRANCH_STAFF' AND "actor_staff_id" IS NOT NULL AND "actor_user_id" IS NULL)
    OR
    ("actor_type" = 'BUSINESS_OWNER' AND "actor_user_id" IS NOT NULL AND "actor_staff_id" IS NULL)
  )
);

CREATE TABLE "branch_staff_roles" (
  "id" UUID NOT NULL,
  "branch_staff_id" UUID NOT NULL,
  "role" "QueueStaffRole" NOT NULL,
  "granted_by_staff_id" UUID,
  "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMP(3),
  CONSTRAINT "branch_staff_roles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branch_staff_roles_branch_staff_id_role_key"
    UNIQUE ("branch_staff_id", "role")
);

CREATE TABLE "branch_permission_overrides" (
  "id" UUID NOT NULL,
  "branch_staff_id" UUID NOT NULL,
  "permission" "QueuePermission" NOT NULL,
  "granted" BOOLEAN NOT NULL,
  "configured_by_staff_id" UUID,
  "configured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMP(3),
  CONSTRAINT "branch_permission_overrides_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branch_permission_overrides_branch_staff_id_permission_key"
    UNIQUE ("branch_staff_id", "permission"),
  CONSTRAINT "chk_capacity_permission_role_only"
    CHECK ("permission" <> 'MANAGE_CAPACITY')
);

CREATE UNIQUE INDEX "uq_visit_customer_branch_active"
ON "queue_entries" ("customer_id", "branch_id")
WHERE "entry_type" = 'CUSTOMER_VISIT'
  AND "status" IN ('PENDING_APPROVAL', 'WAITING', 'CALLED', 'IN_SERVICE');

CREATE UNIQUE INDEX "uq_task_customer_branch_lane_active"
ON "queue_entries" ("customer_id", "branch_id", "queue_lane_id")
WHERE "entry_type" = 'CUSTOMER_TASK'
  AND "status" IN ('PENDING_APPROVAL', 'WAITING', 'CALLED', 'IN_SERVICE');

CREATE UNIQUE INDEX "uq_customer_queue_request_idempotency"
ON "queue_entries" ("customer_id", "branch_id", "idempotency_key")
WHERE "idempotency_key" IS NOT NULL
  AND "entry_type" IN ('CUSTOMER_VISIT', 'CUSTOMER_TASK');

CREATE UNIQUE INDEX "uq_visit_lane_per_branch"
ON "queue_lanes" ("branch_id")
WHERE "kind" = 'VISIT';

CREATE UNIQUE INDEX "uq_task_lane_per_branch_service"
ON "queue_lanes" ("branch_id", "branch_service_id")
WHERE "kind" = 'TASK' AND "branch_service_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_queue_session_one_active_per_branch"
ON "queue_sessions" ("branch_id")
WHERE "branch_id" IS NOT NULL AND "status" IN ('open', 'stopping_incoming');

CREATE UNIQUE INDEX "uq_queue_token_lane_number"
ON "queue_tokens" ("session_lane_id", "token_number");

CREATE INDEX "queue_sessions_branch_id_status_idx"
ON "queue_sessions" ("branch_id", "status");

CREATE INDEX "queue_lanes_branch_id_is_active_idx"
ON "queue_lanes" ("branch_id", "is_active");

CREATE INDEX "queue_session_lanes_session_id_idx"
ON "queue_session_lanes" ("session_id");

CREATE INDEX "queue_entries_branch_id_status_created_at_idx"
ON "queue_entries" ("branch_id", "status", "created_at");

CREATE INDEX "queue_entries_session_lane_id_status_waiting_sequence_idx"
ON "queue_entries" ("session_lane_id", "status", "waiting_sequence");

CREATE INDEX "queue_entries_status_presence_confirmation_deadline_at_idx"
ON "queue_entries" ("status", "presence_confirmation_deadline_at");

CREATE INDEX "queue_entry_events_queue_entry_id_created_at_idx"
ON "queue_entry_events" ("queue_entry_id", "created_at");

CREATE INDEX "queue_session_events_queue_session_id_created_at_idx"
ON "queue_session_events" ("queue_session_id", "created_at");

CREATE INDEX "queue_lane_events_session_lane_id_created_at_idx"
ON "queue_lane_events" ("session_lane_id", "created_at");

CREATE INDEX "queue_lane_capacity_history_session_lane_id_changed_at_idx"
ON "queue_lane_capacity_history" ("session_lane_id", "changed_at");

ALTER TABLE "business_ownerships"
ADD CONSTRAINT "business_ownerships_business_id_fkey"
FOREIGN KEY ("business_id") REFERENCES "businesses"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "business_ownerships"
ADD CONSTRAINT "business_ownerships_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_branch_configurations"
ADD CONSTRAINT "queue_branch_configurations_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_lanes"
ADD CONSTRAINT "queue_lanes_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_lanes"
ADD CONSTRAINT "queue_lanes_branch_id_branch_service_id_fkey"
FOREIGN KEY ("branch_id", "branch_service_id")
REFERENCES "branch_services"("branch_id", "id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_session_lanes"
ADD CONSTRAINT "queue_session_lanes_session_id_branch_id_fkey"
FOREIGN KEY ("session_id", "branch_id")
REFERENCES "queue_sessions"("id", "branch_id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_session_lanes"
ADD CONSTRAINT "queue_session_lanes_lane_id_branch_id_fkey"
FOREIGN KEY ("lane_id", "branch_id")
REFERENCES "queue_lanes"("id", "branch_id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_queue_lane_id_branch_id_fkey"
FOREIGN KEY ("queue_lane_id", "branch_id")
REFERENCES "queue_lanes"("id", "branch_id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_session_lane_id_branch_id_queue_lane_id_fkey"
FOREIGN KEY ("session_lane_id", "branch_id", "queue_lane_id")
REFERENCES "queue_session_lanes"("id", "branch_id", "lane_id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_customer_id_fkey"
FOREIGN KEY ("customer_id") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_approved_by_staff_id_fkey"
FOREIGN KEY ("approved_by_staff_id") REFERENCES "branch_staff"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_declined_by_staff_id_fkey"
FOREIGN KEY ("declined_by_staff_id") REFERENCES "branch_staff"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_assigned_staff_id_fkey"
FOREIGN KEY ("assigned_staff_id") REFERENCES "branch_staff"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_presence_confirmed_by_staff_id_fkey"
FOREIGN KEY ("presence_confirmed_by_staff_id") REFERENCES "branch_staff"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_cancelled_by_user_id_fkey"
FOREIGN KEY ("cancelled_by_user_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "queue_entries"
ADD CONSTRAINT "queue_entries_appointment_service_id_fkey"
FOREIGN KEY ("appointment_service_id") REFERENCES "appointment_services"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_entry_services"
ADD CONSTRAINT "queue_entry_services_queue_entry_id_branch_id_fkey"
FOREIGN KEY ("queue_entry_id", "branch_id")
REFERENCES "queue_entries"("id", "branch_id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_entry_services"
ADD CONSTRAINT "queue_entry_services_branch_id_branch_service_id_fkey"
FOREIGN KEY ("branch_id", "branch_service_id")
REFERENCES "branch_services"("branch_id", "id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_tokens"
ADD CONSTRAINT "queue_tokens_queue_session_id_session_lane_id_fkey"
FOREIGN KEY ("queue_session_id", "session_lane_id")
REFERENCES "queue_session_lanes"("session_id", "id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_tokens"
ADD CONSTRAINT "queue_tokens_queue_entry_id_session_lane_id_fkey"
FOREIGN KEY ("queue_entry_id", "session_lane_id")
REFERENCES "queue_entries"("id", "session_lane_id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_entry_events"
ADD CONSTRAINT "queue_entry_events_queue_entry_id_fkey"
FOREIGN KEY ("queue_entry_id") REFERENCES "queue_entries"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_entry_events"
ADD CONSTRAINT "queue_entry_events_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "queue_entry_events"
ADD CONSTRAINT "queue_entry_events_actor_staff_id_fkey"
FOREIGN KEY ("actor_staff_id") REFERENCES "branch_staff"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "queue_session_events"
ADD CONSTRAINT "queue_session_events_queue_session_id_fkey"
FOREIGN KEY ("queue_session_id") REFERENCES "queue_sessions"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_session_events"
ADD CONSTRAINT "queue_session_events_actor_staff_id_fkey"
FOREIGN KEY ("actor_staff_id") REFERENCES "branch_staff"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "queue_session_events"
ADD CONSTRAINT "queue_session_events_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "queue_lane_events"
ADD CONSTRAINT "queue_lane_events_session_lane_id_fkey"
FOREIGN KEY ("session_lane_id") REFERENCES "queue_session_lanes"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_lane_events"
ADD CONSTRAINT "queue_lane_events_actor_staff_id_fkey"
FOREIGN KEY ("actor_staff_id") REFERENCES "branch_staff"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "queue_lane_events"
ADD CONSTRAINT "queue_lane_events_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "queue_lane_capacity_history"
ADD CONSTRAINT "queue_lane_capacity_history_session_lane_id_fkey"
FOREIGN KEY ("session_lane_id") REFERENCES "queue_session_lanes"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "queue_lane_capacity_history"
ADD CONSTRAINT "queue_lane_capacity_history_actor_staff_id_fkey"
FOREIGN KEY ("actor_staff_id") REFERENCES "branch_staff"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "queue_lane_capacity_history"
ADD CONSTRAINT "queue_lane_capacity_history_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "branch_staff_roles"
ADD CONSTRAINT "branch_staff_roles_branch_staff_id_fkey"
FOREIGN KEY ("branch_staff_id") REFERENCES "branch_staff"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "branch_permission_overrides"
ADD CONSTRAINT "branch_permission_overrides_branch_staff_id_fkey"
FOREIGN KEY ("branch_staff_id") REFERENCES "branch_staff"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

CREATE FUNCTION "validate_queue_session_configuration"() RETURNS trigger AS $$
DECLARE
  branch_operating_model "QueueOperatingModel";
  branch_timezone TEXT;
  branch_closing_time TIME(0);
  has_configured_lane BOOLEAN;
BEGIN
  IF TG_OP = 'UPDATE'
    AND OLD."lane_snapshots_locked_at" IS NOT NULL
    AND NEW."lane_snapshots_locked_at" IS NULL THEN
    RAISE EXCEPTION 'queue session lane snapshot seal cannot be cleared'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."branch_id" IS NULL THEN
    IF NEW."status" <> 'closed' THEN
      IF TG_OP = 'INSERT' THEN
        RAISE EXCEPTION 'new active queue sessions require a branch'
          USING ERRCODE = 'check_violation';
      ELSIF OLD."branch_id" IS NOT NULL OR OLD."status" = 'closed' THEN
        RAISE EXCEPTION 'legacy branchless sessions cannot transition into an active state'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(NEW."branch_id"::TEXT, 0)
  );

  IF NEW."status" = 'closed' THEN
    RETURN NEW;
  END IF;

  SELECT "operating_model", "timezone", "closing_time"
  INTO branch_operating_model, branch_timezone, branch_closing_time
  FROM "queue_branch_configurations"
  WHERE "branch_id" = NEW."branch_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'queue branch % has no queue configuration', NEW."branch_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF branch_timezone IS NULL
    OR btrim(branch_timezone) = ''
    OR branch_closing_time IS NULL THEN
    RAISE EXCEPTION 'queue branch % has incomplete operating settings', NEW."branch_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "queue_lanes"
    WHERE "branch_id" = NEW."branch_id"
      AND "is_active"
      AND (
        "name" IS NULL OR btrim("name") = ''
        OR "capacity" IS NULL
        OR "token_prefix" IS NULL OR btrim("token_prefix") = ''
      )
  ) THEN
    RAISE EXCEPTION 'queue branch % has an active lane with incomplete settings', NEW."branch_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF branch_operating_model = 'VISIT' THEN
    SELECT EXISTS (
      SELECT 1
      FROM "queue_lanes"
      WHERE "branch_id" = NEW."branch_id"
        AND "kind" = 'VISIT'
        AND "branch_service_id" IS NULL
        AND "is_active"
        AND "name" IS NOT NULL AND btrim("name") <> ''
        AND "capacity" IS NOT NULL
        AND "token_prefix" IS NOT NULL AND btrim("token_prefix") <> ''
    ) INTO has_configured_lane;
  ELSE
    SELECT EXISTS (
      SELECT 1
      FROM "queue_lanes"
      WHERE "branch_id" = NEW."branch_id"
        AND "kind" = 'TASK'
        AND "branch_service_id" IS NOT NULL
        AND "is_active"
        AND "name" IS NOT NULL AND btrim("name") <> ''
        AND "capacity" IS NOT NULL
        AND "token_prefix" IS NOT NULL AND btrim("token_prefix") <> ''
    ) INTO has_configured_lane;
  END IF;

  IF NOT has_configured_lane THEN
    RAISE EXCEPTION 'queue branch % has no complete active lane for its operating model', NEW."branch_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "queue_sessions_require_complete_configuration"
BEFORE INSERT OR UPDATE ON "queue_sessions"
FOR EACH ROW
EXECUTE FUNCTION "validate_queue_session_configuration"();

CREATE FUNCTION "validate_queue_session_lane_snapshots"() RETURNS trigger AS $$
DECLARE
  session_row "queue_sessions"%ROWTYPE;
  branch_operating_model "QueueOperatingModel";
  required_lane_count BIGINT;
  snapshot_count BIGINT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" IN ('open', 'stopping_incoming')
      AND NEW."status" IN ('open', 'stopping_incoming')
      AND OLD."branch_id" IS NOT DISTINCT FROM NEW."branch_id" THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT *
  INTO session_row
  FROM "queue_sessions"
  WHERE "id" = NEW."id";

  IF NOT FOUND
    OR session_row."branch_id" IS NULL
    OR session_row."status" = 'closed' THEN
    RETURN NULL;
  END IF;

  SELECT "operating_model"
  INTO branch_operating_model
  FROM "queue_branch_configurations"
  WHERE "branch_id" = session_row."branch_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'queue branch % has no queue configuration',
      session_row."branch_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF branch_operating_model = 'VISIT' THEN
    SELECT COUNT(*)
    INTO required_lane_count
    FROM "queue_lanes"
    WHERE "branch_id" = session_row."branch_id"
      AND "kind" = 'VISIT'
      AND "branch_service_id" IS NULL
      AND "is_active";

    SELECT COUNT(*)
    INTO snapshot_count
    FROM "queue_session_lanes" session_lane
    JOIN "queue_lanes" lane
      ON lane."id" = session_lane."lane_id"
     AND lane."branch_id" = session_lane."branch_id"
    WHERE session_lane."session_id" = session_row."id"
      AND lane."kind" = 'VISIT'
      AND lane."branch_service_id" IS NULL
      AND lane."is_active"
      AND session_lane."capacity" = lane."capacity"
      AND session_lane."token_prefix" = lane."token_prefix";
  ELSE
    SELECT COUNT(*)
    INTO required_lane_count
    FROM "queue_lanes"
    WHERE "branch_id" = session_row."branch_id"
      AND "kind" = 'TASK'
      AND "branch_service_id" IS NOT NULL
      AND "is_active";

    SELECT COUNT(*)
    INTO snapshot_count
    FROM "queue_session_lanes" session_lane
    JOIN "queue_lanes" lane
      ON lane."id" = session_lane."lane_id"
     AND lane."branch_id" = session_lane."branch_id"
    WHERE session_lane."session_id" = session_row."id"
      AND lane."kind" = 'TASK'
      AND lane."branch_service_id" IS NOT NULL
      AND lane."is_active"
      AND session_lane."capacity" = lane."capacity"
      AND session_lane."token_prefix" = lane."token_prefix";
  END IF;

  IF required_lane_count = 0 OR snapshot_count <> required_lane_count THEN
    RAISE EXCEPTION 'active queue session % is missing complete lane snapshots',
      session_row."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "queue_session_lanes" session_lane
    JOIN "queue_lanes" lane
      ON lane."id" = session_lane."lane_id"
     AND lane."branch_id" = session_lane."branch_id"
    WHERE session_lane."session_id" = session_row."id"
      AND (
        NOT lane."is_active"
        OR (
          branch_operating_model = 'VISIT'
          AND lane."kind" <> 'VISIT'
        )
        OR (
          branch_operating_model = 'TASK'
          AND lane."kind" <> 'TASK'
        )
        OR (branch_operating_model = 'VISIT' AND lane."branch_service_id" IS NOT NULL)
        OR (branch_operating_model = 'TASK' AND lane."branch_service_id" IS NULL)
      )
  ) THEN
    RAISE EXCEPTION 'active queue session % contains a lane snapshot outside its operating model',
      session_row."id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "queue_session_lanes"
    WHERE "session_id" = session_row."id"
      AND (
        "reserved_count" <> 0
        OR "last_token_number" <> 0
        OR "last_waiting_sequence" <> 0
        OR "is_paused"
      )
  ) THEN
    RAISE EXCEPTION 'new active queue session % must start with zeroed lane counters',
      session_row."id"
      USING ERRCODE = 'check_violation';
  END IF;

  UPDATE "queue_sessions"
  SET "lane_snapshots_locked_at" = COALESCE(
    "lane_snapshots_locked_at",
    CURRENT_TIMESTAMP
  )
  WHERE "id" = session_row."id"
    AND "status" IN ('open', 'stopping_incoming');

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "queue_sessions_require_lane_snapshots"
AFTER INSERT OR UPDATE ON "queue_sessions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "validate_queue_session_lane_snapshots"();

CREATE FUNCTION "validate_queue_session_lane_insert"() RETURNS trigger AS $$
DECLARE
  session_branch_id UUID;
  session_status "QueueSessionStatus";
  snapshots_locked_at TIMESTAMP(3);
  branch_operating_model "QueueOperatingModel";
  lane "queue_lanes"%ROWTYPE;
  required_lane_count BIGINT;
  existing_snapshot_count BIGINT;
BEGIN
  SELECT "branch_id", "status", "lane_snapshots_locked_at"
  INTO session_branch_id, session_status, snapshots_locked_at
  FROM "queue_sessions"
  WHERE "id" = NEW."session_id"
  FOR UPDATE;

  IF NOT FOUND OR session_branch_id IS NULL
    OR session_branch_id IS DISTINCT FROM NEW."branch_id" THEN
    RAISE EXCEPTION 'session lane must reference a branch-bound queue session'
      USING ERRCODE = 'check_violation';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(session_branch_id::TEXT, 0)
  );

  IF snapshots_locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'lane snapshots are sealed for queue session %',
      NEW."session_id"
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT "operating_model"
  INTO branch_operating_model
  FROM "queue_branch_configurations"
  WHERE "branch_id" = session_branch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'queue branch % has no queue configuration',
      session_branch_id
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT *
  INTO lane
  FROM "queue_lanes"
  WHERE "id" = NEW."lane_id"
    AND "branch_id" = NEW."branch_id"
    AND "is_active";

  IF NOT FOUND
    OR (branch_operating_model = 'VISIT'
      AND (lane."kind" <> 'VISIT' OR lane."branch_service_id" IS NOT NULL))
    OR (branch_operating_model = 'TASK'
      AND (lane."kind" <> 'TASK' OR lane."branch_service_id" IS NULL)) THEN
    RAISE EXCEPTION 'session lane does not match an active lane in the branch operating model'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."capacity" IS DISTINCT FROM lane."capacity"
    OR NEW."token_prefix" IS DISTINCT FROM lane."token_prefix" THEN
    RAISE EXCEPTION 'initial session lane capacity and token prefix must match its persistent lane'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW."reserved_count" <> 0
    OR NEW."last_token_number" <> 0
    OR NEW."last_waiting_sequence" <> 0
    OR NEW."is_paused" THEN
    RAISE EXCEPTION 'initial session lane counters must be zero and the lane unpaused'
      USING ERRCODE = 'check_violation';
  END IF;

  IF branch_operating_model = 'VISIT' THEN
    SELECT COUNT(*)
    INTO required_lane_count
    FROM "queue_lanes"
    WHERE "branch_id" = session_branch_id
      AND "kind" = 'VISIT'
      AND "branch_service_id" IS NULL
      AND "is_active";
  ELSE
    SELECT COUNT(*)
    INTO required_lane_count
    FROM "queue_lanes"
    WHERE "branch_id" = session_branch_id
      AND "kind" = 'TASK'
      AND "branch_service_id" IS NOT NULL
      AND "is_active";
  END IF;

  SELECT COUNT(*)
  INTO existing_snapshot_count
  FROM "queue_session_lanes"
  WHERE "session_id" = NEW."session_id";

  IF required_lane_count = 0 OR existing_snapshot_count >= required_lane_count THEN
    RAISE EXCEPTION 'queue session % already has all required lane snapshots or no active lanes are configured',
      NEW."session_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "queue_session_lanes_validate_insert"
BEFORE INSERT ON "queue_session_lanes"
FOR EACH ROW
EXECUTE FUNCTION "validate_queue_session_lane_insert"();

CREATE FUNCTION "protect_queue_configuration_during_active_sessions"() RETURNS trigger AS $$
DECLARE
  target_branch_id UUID;
BEGIN
  IF TG_OP = 'INSERT' THEN
    target_branch_id := NEW."branch_id";
    PERFORM pg_advisory_xact_lock(
      hashtextextended(target_branch_id::TEXT, 0)
    );
    IF EXISTS (
      SELECT 1
      FROM "queue_sessions"
      WHERE "branch_id" = target_branch_id
        AND "status" IN ('open', 'stopping_incoming')
    ) THEN
      RAISE EXCEPTION 'persistent queue configuration cannot change while branch % has an active session',
        target_branch_id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    target_branch_id := OLD."branch_id";
    PERFORM pg_advisory_xact_lock(
      hashtextextended(target_branch_id::TEXT, 0)
    );
    IF EXISTS (
      SELECT 1
      FROM "queue_sessions"
      WHERE "branch_id" = target_branch_id
        AND "status" IN ('open', 'stopping_incoming')
    ) THEN
      RAISE EXCEPTION 'persistent queue configuration cannot change while branch % has an active session',
        target_branch_id
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;

  FOR target_branch_id IN
    SELECT DISTINCT branch_id
    FROM unnest(ARRAY[OLD."branch_id", NEW."branch_id"]) AS branch_ids(branch_id)
    ORDER BY branch_id
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtextextended(target_branch_id::TEXT, 0)
    );
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM "queue_sessions"
    WHERE "branch_id" IN (OLD."branch_id", NEW."branch_id")
      AND "status" IN ('open', 'stopping_incoming')
  ) THEN
    RAISE EXCEPTION 'persistent queue configuration cannot change while branch % has an active session',
      OLD."branch_id"
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "queue_lanes_protect_active_session_configuration"
BEFORE INSERT OR UPDATE OR DELETE ON "queue_lanes"
FOR EACH ROW
EXECUTE FUNCTION "protect_queue_configuration_during_active_sessions"();

CREATE TRIGGER "queue_branch_configurations_protect_active_sessions"
BEFORE INSERT OR UPDATE OR DELETE ON "queue_branch_configurations"
FOR EACH ROW
EXECUTE FUNCTION "protect_queue_configuration_during_active_sessions"();

CREATE FUNCTION "protect_active_queue_session_lane_snapshots"() RETURNS trigger AS $$
DECLARE
  session_branch_id UUID;
  session_status "QueueSessionStatus";
BEGIN
  IF TG_OP = 'UPDATE'
    AND NEW."id" IS DISTINCT FROM OLD."id" THEN
    RAISE EXCEPTION 'queue session lane id cannot be changed'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE'
    AND NEW."id" IS NOT DISTINCT FROM OLD."id"
    AND NEW."session_id" IS NOT DISTINCT FROM OLD."session_id"
    AND NEW."lane_id" IS NOT DISTINCT FROM OLD."lane_id"
    AND NEW."branch_id" IS NOT DISTINCT FROM OLD."branch_id" THEN
    IF NEW."token_prefix" IS DISTINCT FROM OLD."token_prefix" THEN
      SELECT "branch_id", "status"
      INTO session_branch_id, session_status
      FROM "queue_sessions"
      WHERE "id" = OLD."session_id";

      IF FOUND
        AND session_branch_id IS NOT NULL
        AND session_status IN ('open', 'stopping_incoming') THEN
        RAISE EXCEPTION 'token prefix snapshot cannot change while session % is active',
          OLD."session_id"
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  SELECT "branch_id", "status"
  INTO session_branch_id, session_status
  FROM "queue_sessions"
  WHERE "id" = OLD."session_id";

  IF FOUND
    AND session_branch_id IS NOT NULL
    AND session_status IN ('open', 'stopping_incoming') THEN
    RAISE EXCEPTION 'lane snapshots cannot be removed or reassigned while session % is active',
      OLD."session_id"
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "queue_session_lanes_protect_active_snapshots"
BEFORE DELETE OR UPDATE ON "queue_session_lanes"
FOR EACH ROW
EXECUTE FUNCTION "protect_active_queue_session_lane_snapshots"();

CREATE FUNCTION "record_queue_lane_capacity_change"() RETURNS trigger AS $$
DECLARE
  actor_type "QueueAuditActorType";
  actor_user_id UUID;
  actor_staff_id UUID;
  change_reason TEXT;
  context_row_count BIGINT;
  authorized_actor BOOLEAN;
BEGIN
  IF NEW."capacity" IS NOT DISTINCT FROM OLD."capacity" THEN
    RETURN NEW;
  END IF;

  IF to_regclass('pg_temp.queue_capacity_actor_context') IS NULL THEN
    RAISE EXCEPTION 'capacity changes require transaction-local actor context'
      USING ERRCODE = 'check_violation';
  END IF;

  EXECUTE
    'SELECT actor_type, actor_user_id, actor_staff_id, reason ' ||
    'FROM pg_temp.queue_capacity_actor_context ' ||
    'WHERE context_key'
    INTO actor_type, actor_user_id, actor_staff_id, change_reason;
  GET DIAGNOSTICS context_row_count = ROW_COUNT;

  IF context_row_count <> 1
    OR change_reason IS NULL
    OR btrim(change_reason) = ''
    OR actor_type IS NULL
    OR (
      actor_type = 'BUSINESS_OWNER'
      AND (actor_user_id IS NULL OR actor_staff_id IS NOT NULL)
    )
    OR (
      actor_type = 'BRANCH_STAFF'
      AND (actor_staff_id IS NULL OR actor_user_id IS NOT NULL)
    )
    OR actor_type NOT IN ('BUSINESS_OWNER', 'BRANCH_STAFF') THEN
    RAISE EXCEPTION 'capacity changes require an attributed owner or branch-staff actor and a reason'
      USING ERRCODE = 'check_violation';
  END IF;

  IF actor_type = 'BUSINESS_OWNER' THEN
    SELECT EXISTS (
      SELECT 1
      FROM "branches" branch
      JOIN "business_ownerships" ownership
        ON ownership."business_id" = branch."business_id"
      WHERE branch."id" = OLD."branch_id"
        AND ownership."user_id" = actor_user_id
    )
    INTO authorized_actor;
  ELSIF actor_type = 'BRANCH_STAFF' THEN
    SELECT EXISTS (
      SELECT 1
      FROM "branch_staff" staff
      JOIN "branch_staff_roles" staff_role
        ON staff_role."branch_staff_id" = staff."id"
      WHERE staff."id" = actor_staff_id
        AND staff."branch_id" = OLD."branch_id"
        AND staff."status" = 'active'
        AND staff_role."role" = 'BRANCH_MANAGER'
        AND staff_role."revoked_at" IS NULL
    )
    INTO authorized_actor;
  ELSE
    authorized_actor := false;
  END IF;

  IF NOT authorized_actor THEN
    RAISE EXCEPTION 'capacity changes require a branch owner or active branch manager'
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO "queue_lane_capacity_history" (
    "id",
    "session_lane_id",
    "previous_capacity",
    "new_capacity",
    "actor_type",
    "actor_user_id",
    "actor_staff_id",
    "reason",
    "changed_at"
  )
  VALUES (
    gen_random_uuid(),
    OLD."id",
    OLD."capacity",
    NEW."capacity",
    actor_type,
    actor_user_id,
    actor_staff_id,
    change_reason,
    CURRENT_TIMESTAMP
  );

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "queue_session_lanes_record_capacity_history"
BEFORE UPDATE OF "capacity" ON "queue_session_lanes"
FOR EACH ROW
EXECUTE FUNCTION "record_queue_lane_capacity_change"();

CREATE FUNCTION "set_queue_capacity_actor_context"(
  p_actor_type "QueueAuditActorType",
  p_actor_user_id UUID,
  p_actor_staff_id UUID,
  p_reason TEXT
) RETURNS VOID AS $$
BEGIN
  IF p_reason IS NULL OR btrim(p_reason) = ''
    OR p_actor_type IS NULL
    OR (
      p_actor_type = 'BUSINESS_OWNER'
      AND (p_actor_user_id IS NULL OR p_actor_staff_id IS NOT NULL)
    )
    OR (
      p_actor_type = 'BRANCH_STAFF'
      AND (p_actor_staff_id IS NULL OR p_actor_user_id IS NOT NULL)
    )
    OR p_actor_type NOT IN ('BUSINESS_OWNER', 'BRANCH_STAFF') THEN
    RAISE EXCEPTION 'capacity context requires an owner or branch-manager actor and a reason'
      USING ERRCODE = 'check_violation';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS queue_capacity_actor_context (
    context_key BOOLEAN PRIMARY KEY DEFAULT true CHECK (context_key),
    actor_type public."QueueAuditActorType" NOT NULL,
    actor_user_id UUID,
    actor_staff_id UUID,
    reason TEXT NOT NULL
  ) ON COMMIT DELETE ROWS;

  DELETE FROM pg_temp.queue_capacity_actor_context;

  INSERT INTO pg_temp.queue_capacity_actor_context (
    context_key,
    actor_type,
    actor_user_id,
    actor_staff_id,
    reason
  )
  VALUES (
    true,
    p_actor_type,
    p_actor_user_id,
    p_actor_staff_id,
    btrim(p_reason)
  );
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION "reject_queue_session_lanes_truncate"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE is prohibited on queue_session_lanes; use protected row operations'
    USING ERRCODE = 'check_violation';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "queue_session_lanes_reject_truncate"
BEFORE TRUNCATE ON "queue_session_lanes"
FOR EACH STATEMENT
EXECUTE FUNCTION "reject_queue_session_lanes_truncate"();
