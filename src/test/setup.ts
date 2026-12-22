// Test defaults. Many tests reuse USCIS's few sample receipts across accounts within seconds, and
// the call ledger outlives each test; the anti-abuse limits (lib/cases/quota.ts) are therefore
// generous here and tested on their own in quota.test.ts with explicit values.
process.env.RECEIPT_COOLDOWN_MINUTES ??= "0";
process.env.INSTANT_CHECKS_PER_USER_PER_DAY ??= "100000";
process.env.INSTANT_CHECKS_PER_FIRM_PER_DAY ??= "100000";
process.env.ADDS_PER_USER_PER_DAY ??= "100000";
process.env.ADDS_PER_FIRM_PER_DAY ??= "100000";
// A test-only encryption key, for tests that store receipts or files without setting their own
// (a developer's .env usually provides one; CI has none). Never a real key.
process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 1).toString("base64");

// The USCIS call ledger is permanent by design, and many tests use fixed simulated dates; without a
// reset, repeated runs would fill those days' budgets. Test files run one at a time (fileParallelism:
// false) and each test only relies on rows it makes, so start every file with empty ledgers.
if (process.env.TEST_DATABASE_URL) {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  await db.$executeRawUnsafe('TRUNCATE "UscisCall", "CaseAddition"');
  await db.$disconnect();
}
export {};
