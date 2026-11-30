-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN     "category_id" TEXT,
ADD COLUMN     "category_name" TEXT,
ADD COLUMN     "claim_token" TEXT,
ADD COLUMN     "claimed_at" TIMESTAMP(3),
ADD COLUMN     "cursor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "owner_id" TEXT,
ADD COLUMN     "pause_reason" TEXT,
ADD COLUMN     "recipients" JSONB,
ADD COLUMN     "sender_label" TEXT,
ADD COLUMN     "sent_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "smtp_account_id" TEXT,
ADD COLUMN     "template_id" TEXT;

-- CreateTable
CREATE TABLE "smtp_accounts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "from_name" TEXT NOT NULL,
    "from_email" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "security" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "reply_to" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "test_status" TEXT NOT NULL DEFAULT 'unverified',
    "tested_at" TIMESTAMP(3),
    "test_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "smtp_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "smtp_deliveries" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "from_email" TEXT NOT NULL,
    "from_name" TEXT NOT NULL,
    "mail_log_id" TEXT,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "MailStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "smtp_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "smtp_deliveries_mail_log_id_key" ON "smtp_deliveries"("mail_log_id");

-- CreateIndex
CREATE INDEX "smtp_deliveries_created_at_idx" ON "smtp_deliveries"("created_at");

-- CreateIndex
CREATE INDEX "campaigns_smtp_account_id_status_idx" ON "campaigns"("smtp_account_id", "status");

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_smtp_account_id_fkey" FOREIGN KEY ("smtp_account_id") REFERENCES "smtp_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smtp_deliveries" ADD CONSTRAINT "smtp_deliveries_mail_log_id_fkey" FOREIGN KEY ("mail_log_id") REFERENCES "mail_logs"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Prevent older application instances from reintroducing plaintext during a rolling release.
ALTER TABLE "system_settings" ADD CONSTRAINT "integration_secrets_enveloped" CHECK (
  category <> 'smtp' AND (
    value = '' OR value LIKE 'enc1:%' OR NOT (
      (category = 'whatsapp' AND key IN ('token','webhookSecret')) OR
      (category = 'meta' AND key IN ('appSecret','pageToken','webhookVerifyToken')) OR
      (category = 'meta_capi' AND key = 'accessToken')
    )
  )
) NOT VALID;

ALTER TABLE "smtp_accounts" ADD CONSTRAINT "smtp_password_enveloped" CHECK (password = '' OR password LIKE 'enc1:%');
