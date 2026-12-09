-- CreateTable
CREATE TABLE "UscisCall" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "env" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "trigger" TEXT,
    "httpStatus" INTEGER,
    "outcome" TEXT NOT NULL DEFAULT 'pending',
    "caseId" TEXT,
    "accountKey" TEXT,
    "receiptDigest" TEXT,

    CONSTRAINT "UscisCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseAddition" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accountKey" TEXT NOT NULL,
    "receiptDigest" TEXT NOT NULL,
    "source" TEXT NOT NULL,

    CONSTRAINT "CaseAddition_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UscisCall_at_idx" ON "UscisCall"("at");

-- CreateIndex
CREATE INDEX "UscisCall_receiptDigest_at_idx" ON "UscisCall"("receiptDigest", "at");

-- CreateIndex
CREATE INDEX "UscisCall_accountKey_at_idx" ON "UscisCall"("accountKey", "at");

-- CreateIndex
CREATE INDEX "CaseAddition_accountKey_at_idx" ON "CaseAddition"("accountKey", "at");

-- CreateIndex
CREATE INDEX "CaseAddition_receiptDigest_at_idx" ON "CaseAddition"("receiptDigest", "at");

-- Same as every table: no access through Supabase's public API (the app connects as the owner).
ALTER TABLE "UscisCall" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CaseAddition" ENABLE ROW LEVEL SECURITY;
