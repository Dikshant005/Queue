CREATE TABLE "queue_configuration_events" (
  "id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "actor_type" "QueueAuditActorType" NOT NULL,
  "actor_user_id" UUID,
  "actor_staff_id" UUID,
  "reason" TEXT,
  "previous_config" JSONB,
  "new_config" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "queue_configuration_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_queue_configuration_event_actor" CHECK (
    ("actor_type" = 'BRANCH_STAFF' AND "actor_staff_id" IS NOT NULL AND "actor_user_id" IS NULL)
    OR
    ("actor_type" IN ('BUSINESS_OWNER', 'OTHER_USER') AND "actor_user_id" IS NOT NULL AND "actor_staff_id" IS NULL)
    OR
    ("actor_type" = 'SYSTEM' AND "actor_user_id" IS NULL AND "actor_staff_id" IS NULL)
  )
);

CREATE INDEX "queue_configuration_events_branch_id_created_at_idx"
ON "queue_configuration_events" ("branch_id", "created_at");

ALTER TABLE "queue_configuration_events"
ADD CONSTRAINT "queue_configuration_events_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "queue_configuration_events"
ADD CONSTRAINT "queue_configuration_events_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "queue_configuration_events"
ADD CONSTRAINT "queue_configuration_events_actor_staff_id_fkey"
FOREIGN KEY ("actor_staff_id") REFERENCES "branch_staff"("id")
ON DELETE RESTRICT ON UPDATE RESTRICT;
