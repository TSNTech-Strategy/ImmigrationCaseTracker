-- AlterEnum
ALTER TYPE "ConsentBasis" ADD VALUE 'LEGAL_GUARDIAN';

-- DropForeignKey
ALTER TABLE "CaseConsent" DROP CONSTRAINT "CaseConsent_caseId_fkey";

-- AlterTable
ALTER TABLE "CaseConsent" ADD COLUMN     "accountKey" TEXT,
ADD COLUMN     "receiptDigest" TEXT,
ADD COLUMN     "statementId" TEXT,
ALTER COLUMN "caseId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ConsentStatement" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "basis" "ConsentBasis" NOT NULL,
    "version" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentStatement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CaseConsent_accountKey_idx" ON "CaseConsent"("accountKey");

-- AddForeignKey
ALTER TABLE "CaseConsent" ADD CONSTRAINT "CaseConsent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "TrackedCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseConsent" ADD CONSTRAINT "CaseConsent_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "ConsentStatement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing consents: record which account and receipt they belong to, so they stay findable after
-- the case is removed (and can be deleted with the account or firm).
UPDATE "CaseConsent" c
SET "accountKey" = CASE WHEN t."firmId" IS NOT NULL THEN 'f:' || t."firmId" ELSE 'u:' || t."ownerUserId" END,
    "receiptDigest" = t."receiptDigest"
FROM "TrackedCase" t
WHERE c."caseId" = t."id";

-- Same as every table: no access through Supabase's public API.
ALTER TABLE "ConsentStatement" ENABLE ROW LEVEL SECURITY;
