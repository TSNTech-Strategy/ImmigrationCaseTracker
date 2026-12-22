-- Request counts for traffic limits on public pages and alert throttling. Additive only.
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key","windowStart")
);
CREATE INDEX "RateLimitBucket_windowStart_idx" ON "RateLimitBucket"("windowStart");
ALTER TABLE "RateLimitBucket" ADD CONSTRAINT "RateLimitBucket_count" CHECK ("count" >= 0);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON "RateLimitBucket" FROM anon, authenticated';
  END IF;
END $$;
ALTER TABLE "RateLimitBucket" ENABLE ROW LEVEL SECURITY;
