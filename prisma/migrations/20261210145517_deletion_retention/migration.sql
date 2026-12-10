-- CreateTable
CREATE TABLE "DeletedAccount" (
    "id" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeletedAccount_deletedAt_idx" ON "DeletedAccount"("deletedAt");

-- Same as every table: no access through Supabase's public API.
ALTER TABLE "DeletedAccount" ENABLE ROW LEVEL SECURITY;

-- Trial receipt fingerprints are no longer used (USCIS readiness plan, decision 6): they were the
-- same keyed hash as a tracked case's receipt digest, so they could be linked to a case.
DELETE FROM "TrialLedger" WHERE "kind" = 'receipt';
DELETE FROM "AuditLog" WHERE "action" = 'trial.receipt';
