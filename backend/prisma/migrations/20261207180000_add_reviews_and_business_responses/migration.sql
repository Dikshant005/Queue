ALTER TYPE "QueuePermission" ADD VALUE 'MANAGE_REVIEWS' AFTER 'MANAGE_APPOINTMENTS';

CREATE TYPE "ReviewModerationStatus" AS ENUM ('PUBLISHED', 'FLAGGED', 'HIDDEN');

CREATE TYPE "ReviewEventAction" AS ENUM (
  'CREATED',
  'UPDATED',
  'DELETED',
  'RESPONSE_ADDED',
  'RESPONSE_UPDATED',
  'RESPONSE_REMOVED',
  'REPORTED',
  'MODERATION_UPDATED'
);

ALTER TABLE "reviews"
ADD COLUMN "queue_entry_id" UUID,
ADD COLUMN "moderation_status" "ReviewModerationStatus" NOT NULL DEFAULT 'PUBLISHED',
ADD COLUMN "business_response_text" TEXT,
ADD COLUMN "business_response_by_user_id" UUID,
ADD COLUMN "business_response_by_staff_id" UUID,
ADD COLUMN "business_response_created_at" TIMESTAMP(3),
ADD COLUMN "business_response_updated_at" TIMESTAMP(3),
ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "deleted_at" TIMESTAMP(3);

ALTER TABLE "reviews"
ADD CONSTRAINT "reviews_queue_entry_id_fkey"
FOREIGN KEY ("queue_entry_id") REFERENCES "queue_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "reviews_business_response_by_user_id_fkey"
FOREIGN KEY ("business_response_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "reviews_business_response_by_staff_id_fkey"
FOREIGN KEY ("business_response_by_staff_id") REFERENCES "branch_staff"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "chk_reviews_rating_range" CHECK ("rating" BETWEEN 1 AND 5),
ADD CONSTRAINT "chk_reviews_single_source" CHECK (
  ("appointment_id" IS NULL OR "queue_entry_id" IS NULL)
  AND ("appointment_id" IS NULL OR "queue_token_id" IS NULL)
);

CREATE UNIQUE INDEX "uq_reviews_active_appointment_id"
ON "reviews" ("appointment_id")
WHERE "appointment_id" IS NOT NULL AND "deleted_at" IS NULL;

CREATE UNIQUE INDEX "uq_reviews_active_queue_entry_id"
ON "reviews" ("queue_entry_id")
WHERE "queue_entry_id" IS NOT NULL AND "deleted_at" IS NULL;

CREATE UNIQUE INDEX "uq_reviews_active_queue_token_id"
ON "reviews" ("queue_token_id")
WHERE "queue_token_id" IS NOT NULL AND "deleted_at" IS NULL;

CREATE INDEX "reviews_branch_id_moderation_status_deleted_at_created_at_idx"
ON "reviews" ("branch_id", "moderation_status", "deleted_at", "created_at");

CREATE INDEX "reviews_user_id_deleted_at_created_at_idx"
ON "reviews" ("user_id", "deleted_at", "created_at");

CREATE TABLE "review_events" (
  "id" UUID NOT NULL,
  "review_id" UUID NOT NULL,
  "action" "ReviewEventAction" NOT NULL,
  "actor_type" "QueueAuditActorType" NOT NULL,
  "actor_user_id" UUID,
  "actor_staff_id" UUID,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "review_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "review_events_review_id_created_at_idx"
ON "review_events" ("review_id", "created_at");

ALTER TABLE "review_events"
ADD CONSTRAINT "review_events_review_id_fkey"
FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "review_events_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "review_events_actor_staff_id_fkey"
FOREIGN KEY ("actor_staff_id") REFERENCES "branch_staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "review_reports" (
  "id" UUID NOT NULL,
  "review_id" UUID NOT NULL,
  "reporter_user_id" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "details" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "review_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "uq_review_reports_review_reporter"
ON "review_reports" ("review_id", "reporter_user_id");

CREATE INDEX "review_reports_review_id_created_at_idx"
ON "review_reports" ("review_id", "created_at");

ALTER TABLE "review_reports"
ADD CONSTRAINT "review_reports_review_id_fkey"
FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "review_reports_reporter_user_id_fkey"
FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
