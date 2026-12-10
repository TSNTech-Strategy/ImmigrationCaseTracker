-- AlterTable
ALTER TABLE "CaseConsent" ADD COLUMN     "grantedByRole" TEXT;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "portalIssuedAt" TIMESTAMP(3);

-- Links already on get their 90 days from today, rather than stopping at once.
UPDATE "Client" SET "portalIssuedAt" = CURRENT_TIMESTAMP WHERE "portalEnabled" = true;
