-- AlterTable
ALTER TABLE "otp_requests" ADD COLUMN "purpose" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_refresh_token_hash_key" ON "auth_sessions"("refresh_token_hash");
