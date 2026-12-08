-- CreateEnum
CREATE TYPE "PlatformAdminRole" AS ENUM ('SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "PlatformAdminAuditAction" AS ENUM ('ADMIN_PROVISIONED', 'ADMIN_REVOKED', 'VERIFICATION_APPROVED', 'VERIFICATION_REJECTED', 'BUSINESS_SUSPENDED', 'BUSINESS_REINSTATED');

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "reinstated_at" TIMESTAMP(3),
ADD COLUMN     "reinstated_by_admin_id" UUID,
ADD COLUMN     "reviewed_by_admin_id" UUID,
ADD COLUMN     "suspended_at" TIMESTAMP(3),
ADD COLUMN     "suspended_by_admin_id" UUID;

-- CreateTable
CREATE TABLE "platform_admins" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "PlatformAdminRole" NOT NULL DEFAULT 'SUPER_ADMIN',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "granted_by_user_id" UUID,
    "revoked_at" TIMESTAMP(3),
    "revoked_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_admins_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_admin_audit_events" (
    "id" UUID NOT NULL,
    "actor_admin_id" UUID,
    "actor_user_id" UUID,
    "target_user_id" UUID,
    "business_id" UUID,
    "action" "PlatformAdminAuditAction" NOT NULL,
    "previous_verification_status" "BusinessVerificationStatus",
    "new_verification_status" "BusinessVerificationStatus",
    "previous_operational_status" TEXT,
    "new_operational_status" TEXT,
    "reason" TEXT,
    "correlation_id" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_admin_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_admins_user_id_key" ON "platform_admins"("user_id");

-- CreateIndex
CREATE INDEX "platform_admins_is_active_revoked_at_idx" ON "platform_admins"("is_active", "revoked_at");

-- CreateIndex
CREATE INDEX "platform_admin_audit_events_business_id_created_at_idx" ON "platform_admin_audit_events"("business_id", "created_at");

-- CreateIndex
CREATE INDEX "platform_admin_audit_events_actor_admin_id_created_at_idx" ON "platform_admin_audit_events"("actor_admin_id", "created_at");

-- CreateIndex
CREATE INDEX "platform_admin_audit_events_action_created_at_idx" ON "platform_admin_audit_events"("action", "created_at");

-- CreateIndex
CREATE INDEX "businesses_verification_status_submitted_for_review_at_crea_idx" ON "businesses"("verification_status", "submitted_for_review_at", "created_at");

-- AddForeignKey
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_reviewed_by_admin_id_fkey" FOREIGN KEY ("reviewed_by_admin_id") REFERENCES "platform_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_suspended_by_admin_id_fkey" FOREIGN KEY ("suspended_by_admin_id") REFERENCES "platform_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_reinstated_by_admin_id_fkey" FOREIGN KEY ("reinstated_by_admin_id") REFERENCES "platform_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admins" ADD CONSTRAINT "platform_admins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admins" ADD CONSTRAINT "platform_admins_granted_by_user_id_fkey" FOREIGN KEY ("granted_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admins" ADD CONSTRAINT "platform_admins_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admin_audit_events" ADD CONSTRAINT "platform_admin_audit_events_actor_admin_id_fkey" FOREIGN KEY ("actor_admin_id") REFERENCES "platform_admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admin_audit_events" ADD CONSTRAINT "platform_admin_audit_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admin_audit_events" ADD CONSTRAINT "platform_admin_audit_events_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_admin_audit_events" ADD CONSTRAINT "platform_admin_audit_events_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
