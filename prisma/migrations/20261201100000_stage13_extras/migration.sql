-- AlterTable
ALTER TABLE "AutomationRule" ADD COLUMN     "key" TEXT;

-- AlterTable
ALTER TABLE "JobOrder" ADD COLUMN     "clientSignedOffAt" TIMESTAMP(3),
ADD COLUMN     "clientSignedOffName" TEXT,
ADD COLUMN     "requiredCertifications" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Position" ADD COLUMN     "kpis" JSONB;

-- CreateTable
CREATE TABLE "AutomationRun" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "result" TEXT,
    "ranAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutomationRun_status_dueAt_idx" ON "AutomationRun"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationRun_ruleId_dedupeKey_key" ON "AutomationRun"("ruleId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationRule_key_key" ON "AutomationRule"("key");

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "AutomationRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

