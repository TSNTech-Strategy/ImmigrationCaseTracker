-- AlterTable
ALTER TABLE "User" ADD COLUMN     "insightsOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "insightsOptInAt" TIMESTAMP(3),
ADD COLUMN     "insightsOptInVersion" TEXT;
