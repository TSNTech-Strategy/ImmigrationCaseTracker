// Test defaults. Many tests reuse USCIS's few sample receipts across accounts within seconds, and
// the call ledger outlives each test; the anti-abuse limits (lib/cases/quota.ts) are therefore
// generous here and tested on their own in quota.test.ts with explicit values.
process.env.RECEIPT_COOLDOWN_MINUTES ??= "0";
process.env.INSTANT_CHECKS_PER_USER_PER_DAY ??= "100000";
process.env.INSTANT_CHECKS_PER_FIRM_PER_DAY ??= "100000";
process.env.ADDS_PER_USER_PER_DAY ??= "100000";
process.env.ADDS_PER_FIRM_PER_DAY ??= "100000";
