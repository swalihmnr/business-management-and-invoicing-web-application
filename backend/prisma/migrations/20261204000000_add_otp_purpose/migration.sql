-- AlterTable
ALTER TABLE "password_reset_otps" ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT 'password_reset';

-- CreateIndex
CREATE INDEX IF NOT EXISTS "password_reset_otps_email_purpose_consumed_at_expires_at_idx" ON "password_reset_otps"("email", "purpose", "consumed_at", "expires_at");

