ALTER TABLE "user_devices"
ADD COLUMN "device_label" TEXT,
ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "revoked_at" TIMESTAMP(3),
ADD COLUMN "invalidated_reason" TEXT,
ADD COLUMN "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "user_devices_user_id_fcm_token_key"
ON "user_devices" ("user_id", "fcm_token");

CREATE INDEX "user_devices_user_id_is_active_idx"
ON "user_devices" ("user_id", "is_active");

CREATE INDEX "user_devices_fcm_token_idx"
ON "user_devices" ("fcm_token");

ALTER TABLE "notifications"
ADD COLUMN "recipient_role" TEXT NOT NULL DEFAULT 'CUSTOMER',
ADD COLUMN "recipient_branch_id" UUID,
ADD COLUMN "event_type" TEXT NOT NULL DEFAULT 'SYSTEM_NOTICE',
ADD COLUMN "payload" JSONB,
ADD COLUMN "business_id" UUID,
ADD COLUMN "branch_id" UUID,
ADD COLUMN "queue_entry_id" UUID,
ADD COLUMN "appointment_id" UUID,
ADD COLUMN "idempotency_key" TEXT;

CREATE UNIQUE INDEX "uq_notification_idempotency_key"
ON "notifications" ("idempotency_key");

CREATE INDEX "notifications_user_id_read_at_created_at_idx"
ON "notifications" ("user_id", "read_at", "created_at");

CREATE INDEX "notifications_user_id_category_created_at_idx"
ON "notifications" ("user_id", "category", "created_at");

ALTER TABLE "notifications"
ADD CONSTRAINT "notifications_business_id_fkey"
FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "notifications_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "notifications_queue_entry_id_fkey"
FOREIGN KEY ("queue_entry_id") REFERENCES "queue_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "notifications_appointment_id_fkey"
FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "notification_outbox" (
  "id" UUID NOT NULL,
  "notification_id" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_attempt_at" TIMESTAMP(3),
  "delivered_at" TIMESTAMP(3),
  "last_error" TEXT,
  "locked_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_outbox_notification_id_key" UNIQUE ("notification_id"),
  CONSTRAINT "chk_notification_outbox_attempts" CHECK ("attempts" >= 0 AND "max_attempts" > 0)
);

CREATE INDEX "notification_outbox_status_next_attempt_at_created_at_idx"
ON "notification_outbox" ("status", "next_attempt_at", "created_at");

ALTER TABLE "notification_outbox"
ADD CONSTRAINT "notification_outbox_notification_id_fkey"
FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "notification_preferences" (
  "user_id" UUID NOT NULL,
  "push_enabled" BOOLEAN NOT NULL DEFAULT true,
  "queue_enabled" BOOLEAN NOT NULL DEFAULT true,
  "appointment_enabled" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id")
);

ALTER TABLE "notification_preferences"
ADD CONSTRAINT "notification_preferences_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
