CREATE TYPE "SupportTicketStatus" AS ENUM (
  'OPEN',
  'IN_PROGRESS',
  'WAITING_FOR_CUSTOMER',
  'RESOLVED',
  'CLOSED'
);

CREATE TYPE "SupportTicketPriority" AS ENUM (
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT'
);

CREATE TYPE "SupportActorRole" AS ENUM (
  'CUSTOMER',
  'SUPPORT_STAFF',
  'SYSTEM'
);

CREATE TYPE "SupportTicketEventAction" AS ENUM (
  'CREATED',
  'MESSAGE_ADDED',
  'STATUS_CHANGED',
  'CLOSED',
  'REOPENED'
);

ALTER TABLE "support_tickets"
ALTER COLUMN "priority" DROP DEFAULT,
ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "support_tickets"
ADD COLUMN "subject" TEXT NOT NULL DEFAULT 'Support request',
ADD COLUMN "business_id" UUID,
ADD COLUMN "branch_id" UUID,
ADD COLUMN "queue_entry_id" UUID,
ADD COLUMN "appointment_id" UUID,
ADD COLUMN "review_id" UUID,
ADD COLUMN "idempotency_key" TEXT,
ADD COLUMN "resolved_at" TIMESTAMP(3),
ADD COLUMN "closed_at" TIMESTAMP(3),
ADD COLUMN "reopened_at" TIMESTAMP(3),
ADD COLUMN "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "priority" TYPE "SupportTicketPriority" USING (
  CASE UPPER(TRIM("priority"))
    WHEN 'LOW' THEN 'LOW'::"SupportTicketPriority"
    WHEN 'HIGH' THEN 'HIGH'::"SupportTicketPriority"
    WHEN 'URGENT' THEN 'URGENT'::"SupportTicketPriority"
    ELSE 'MEDIUM'::"SupportTicketPriority"
  END
),
ALTER COLUMN "status" TYPE "SupportTicketStatus" USING (
  CASE UPPER(REPLACE(TRIM("status"), ' ', '_'))
    WHEN 'IN_PROGRESS' THEN 'IN_PROGRESS'::"SupportTicketStatus"
    WHEN 'WAITING_FOR_CUSTOMER' THEN 'WAITING_FOR_CUSTOMER'::"SupportTicketStatus"
    WHEN 'RESOLVED' THEN 'RESOLVED'::"SupportTicketStatus"
    WHEN 'CLOSED' THEN 'CLOSED'::"SupportTicketStatus"
    ELSE 'OPEN'::"SupportTicketStatus"
  END
);

ALTER TABLE "support_tickets"
ALTER COLUMN "subject" DROP DEFAULT,
ALTER COLUMN "priority" SET DEFAULT 'MEDIUM'::"SupportTicketPriority",
ALTER COLUMN "status" SET DEFAULT 'OPEN'::"SupportTicketStatus";

ALTER TABLE "support_tickets"
ADD CONSTRAINT "support_tickets_business_id_fkey"
FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "support_tickets_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "support_tickets_queue_entry_id_fkey"
FOREIGN KEY ("queue_entry_id") REFERENCES "queue_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "support_tickets_appointment_id_fkey"
FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "support_tickets_review_id_fkey"
FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE SET NULL ON UPDATE CASCADE,
ADD CONSTRAINT "chk_support_tickets_single_related_entity" CHECK (
  (("queue_entry_id" IS NOT NULL)::int + ("appointment_id" IS NOT NULL)::int + ("review_id" IS NOT NULL)::int) <= 1
);

CREATE UNIQUE INDEX "uq_support_tickets_user_idempotency_key"
ON "support_tickets" ("user_id", "idempotency_key")
WHERE "idempotency_key" IS NOT NULL;

CREATE INDEX "support_tickets_user_id_status_last_message_at_idx"
ON "support_tickets" ("user_id", "status", "last_message_at");

CREATE INDEX "support_tickets_user_id_created_at_idx"
ON "support_tickets" ("user_id", "created_at");

CREATE INDEX "support_tickets_business_id_created_at_idx"
ON "support_tickets" ("business_id", "created_at");

CREATE INDEX "support_tickets_branch_id_created_at_idx"
ON "support_tickets" ("branch_id", "created_at");

ALTER TABLE "support_messages"
DROP CONSTRAINT "support_messages_sender_user_id_fkey";

ALTER TABLE "support_messages"
ALTER COLUMN "sender_user_id" DROP NOT NULL,
ADD COLUMN "sender_role" "SupportActorRole" NOT NULL DEFAULT 'CUSTOMER'::"SupportActorRole",
ADD COLUMN "is_internal_note" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "idempotency_key" TEXT;

ALTER TABLE "support_messages"
ADD CONSTRAINT "support_messages_sender_user_id_fkey"
FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "uq_support_messages_ticket_idempotency_key"
ON "support_messages" ("ticket_id", "idempotency_key")
WHERE "idempotency_key" IS NOT NULL;

CREATE INDEX "support_messages_ticket_id_created_at_id_idx"
ON "support_messages" ("ticket_id", "created_at", "id");

CREATE TABLE "support_ticket_events" (
  "id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "action" "SupportTicketEventAction" NOT NULL,
  "previous_status" "SupportTicketStatus",
  "new_status" "SupportTicketStatus",
  "actor_role" "SupportActorRole" NOT NULL,
  "actor_user_id" UUID,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_ticket_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "support_ticket_events_ticket_id_created_at_idx"
ON "support_ticket_events" ("ticket_id", "created_at");

ALTER TABLE "support_ticket_events"
ADD CONSTRAINT "support_ticket_events_ticket_id_fkey"
FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "support_ticket_events_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
