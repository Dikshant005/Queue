-- AlterTable
ALTER TABLE "otp_requests" ADD COLUMN     "delivery_status" TEXT NOT NULL DEFAULT 'pending';

-- CreateTable
CREATE TABLE "sms_trial_usage" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "reserved_sends" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sms_trial_usage_pkey" PRIMARY KEY ("id")
);
