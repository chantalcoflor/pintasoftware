-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "dateHiredEstimated" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PayProfile" ADD COLUMN     "hourlyRateExact" DECIMAL(12,4);
