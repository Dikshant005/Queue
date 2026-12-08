-- CreateEnum
CREATE TYPE "BusinessVerificationStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "StaffInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');

-- AlterTable
ALTER TABLE "branches" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "created_by_user_id" UUID,
ADD COLUMN     "registration_fingerprint" TEXT,
ADD COLUMN     "registration_idempotency_key" TEXT,
ADD COLUMN     "rejection_reason" TEXT,
ADD COLUMN     "reviewed_at" TIMESTAMP(3),
ADD COLUMN     "submitted_for_review_at" TIMESTAMP(3),
ADD COLUMN     "suspension_reason" TEXT,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "verification_status" "BusinessVerificationStatus";

-- AlterTable
ALTER TABLE "services" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "branch_staff_invitations" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "invited_phone" TEXT NOT NULL,
    "invited_user_id" UUID,
    "business_role" TEXT NOT NULL DEFAULT 'staff',
    "roles" "QueueStaffRole"[] DEFAULT ARRAY[]::"QueueStaffRole"[],
    "permission_overrides" JSONB,
    "token_hash" TEXT NOT NULL,
    "status" "StaffInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "accepted_by_user_id" UUID,
    "revoked_at" TIMESTAMP(3),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branch_staff_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_management_events" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "branch_id" UUID,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "actor_type" "QueueAuditActorType" NOT NULL,
    "actor_user_id" UUID,
    "actor_staff_id" UUID,
    "target_user_id" UUID,
    "reason" TEXT,
    "previous_state" JSONB,
    "new_state" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_management_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "branch_staff_invitations_token_hash_key" ON "branch_staff_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "branch_staff_invitations_branch_id_status_created_at_idx" ON "branch_staff_invitations"("branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "branch_staff_invitations_invited_phone_status_idx" ON "branch_staff_invitations"("invited_phone", "status");

-- CreateIndex
CREATE INDEX "business_management_events_business_id_created_at_idx" ON "business_management_events"("business_id", "created_at");

-- CreateIndex
CREATE INDEX "business_management_events_branch_id_created_at_idx" ON "business_management_events"("branch_id", "created_at");

-- CreateIndex
CREATE INDEX "branches_business_id_is_active_idx" ON "branches"("business_id", "is_active");

-- CreateIndex
CREATE INDEX "businesses_status_verification_status_idx" ON "businesses"("status", "verification_status");

-- CreateIndex
CREATE INDEX "services_business_id_name_idx" ON "services"("business_id", "name");

-- AddForeignKey
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_staff_invitations" ADD CONSTRAINT "branch_staff_invitations_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_staff_invitations" ADD CONSTRAINT "branch_staff_invitations_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_staff_invitations" ADD CONSTRAINT "branch_staff_invitations_invited_user_id_fkey" FOREIGN KEY ("invited_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_staff_invitations" ADD CONSTRAINT "branch_staff_invitations_accepted_by_user_id_fkey" FOREIGN KEY ("accepted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_staff_invitations" ADD CONSTRAINT "branch_staff_invitations_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_management_events" ADD CONSTRAINT "business_management_events_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_management_events" ADD CONSTRAINT "business_management_events_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_management_events" ADD CONSTRAINT "business_management_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_management_events" ADD CONSTRAINT "business_management_events_actor_staff_id_fkey" FOREIGN KEY ("actor_staff_id") REFERENCES "branch_staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_management_events" ADD CONSTRAINT "business_management_events_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreatePartialUniqueIndex
CREATE UNIQUE INDEX "uq_businesses_creator_idempotency_key"
ON "businesses" ("created_by_user_id", "registration_idempotency_key")
WHERE "created_by_user_id" IS NOT NULL AND "registration_idempotency_key" IS NOT NULL;

-- CreatePartialUniqueIndex
CREATE UNIQUE INDEX "uq_branch_staff_invitations_pending_branch_phone"
ON "branch_staff_invitations" ("branch_id", "invited_phone")
WHERE "status" = 'PENDING';
