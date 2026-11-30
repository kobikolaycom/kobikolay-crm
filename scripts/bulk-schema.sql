-- AlterTable
ALTER TABLE "smtp_accounts" ADD COLUMN     "daily_limit" INTEGER NOT NULL DEFAULT 150,
ADD COLUMN     "dkim_selector" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "last_bulk_at" TIMESTAMP(3),
ADD COLUMN     "warm_started" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "bulk_policy" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "paused" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT NOT NULL DEFAULT 'İlk güvenlik kontrolü',
    "dailyLimit" INTEGER NOT NULL DEFAULT 150,
    "minSeconds" INTEGER NOT NULL DEFAULT 60,
    "maxSeconds" INTEGER NOT NULL DEFAULT 180,
    "startHour" INTEGER NOT NULL DEFAULT 9,
    "endHour" INTEGER NOT NULL DEFAULT 18,
    "weekends" BOOLEAN NOT NULL DEFAULT false,
    "nextAt" TIMESTAMP(3),

    CONSTRAINT "bulk_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_runs" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "categoryName" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "templateName" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "accountIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bulk_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_jobs" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "agencyId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'QUEUED',
    "accountId" TEXT,
    "sender" TEXT,
    "attemptedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "detail" TEXT,

    CONSTRAINT "bulk_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_audit" (
    "id" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bulk_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bulk_suppression" (
    "email" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bulk_suppression_pkey" PRIMARY KEY ("email")
);

-- CreateIndex
CREATE INDEX "bulk_jobs_state_categoryId_idx" ON "bulk_jobs"("state", "categoryId");

-- CreateIndex
CREATE INDEX "bulk_jobs_attemptedAt_categoryId_idx" ON "bulk_jobs"("attemptedAt", "categoryId");

-- CreateIndex
CREATE INDEX "bulk_jobs_accountId_attemptedAt_idx" ON "bulk_jobs"("accountId", "attemptedAt");

-- CreateIndex
CREATE INDEX "bulk_jobs_email_idx" ON "bulk_jobs"("email");

-- CreateIndex
CREATE UNIQUE INDEX "bulk_jobs_agencyId_templateId_key" ON "bulk_jobs"("agencyId", "templateId");

-- AddForeignKey
ALTER TABLE "bulk_jobs" ADD CONSTRAINT "bulk_jobs_runId_fkey" FOREIGN KEY ("runId") REFERENCES "bulk_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO bulk_policy (id) VALUES (1);
