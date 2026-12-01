/*
  Warnings:

  - You are about to drop the column `otp_code` on the `otp_requests` table. All the data in the column will be lost.
  - Added the required column `otp_hash` to the `otp_requests` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "otp_requests" DROP COLUMN "otp_code",
ADD COLUMN     "otp_hash" TEXT NOT NULL;
