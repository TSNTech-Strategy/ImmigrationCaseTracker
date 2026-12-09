import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Guards around every USCIS call (see docs/uscis-readiness/CHECKLIST.md, package 1):
 * - a ledger of every HTTP call (UscisCall), never deleted with a case, so the daily quota can't be
 *   reset by removing and re-adding cases;
 * - slots reserved atomically (one at a time across all servers), counted per USCIS day;
 * - a kill switch (USCIS_CALLS_ENABLED=false) and no calls from preview deployments;
 * - daily limits on adding cases, a daily limit on immediate lookups when adding, and a per-receipt
 *   cooldown across all accounts, so nobody can use CasePingo to look up receipts in bulk.
 */

type Env = Record<string, string | undefined>;
type Db = PrismaClient | Prisma.TransactionClient;

/** USCIS's daily quota resets at midnight Eastern. */
export function startOfQuotaDay(now: Date): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offsetMs = asUtc - Math.floor(now.getTime() / 1000) * 1000; // Eastern minus UTC (e.g. -5 h)
  return new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day) - offsetMs);
}

const nonNegInt = (v: string | undefined, fallback: number) => {
  if (v === undefined || v.trim() === "") return fallback;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

/** Kill switch: USCIS_CALLS_ENABLED=false stops every call (scheduled, manual and on add). */
export function uscisCallsEnabled(env: Env = process.env): boolean {
  return env.USCIS_CALLS_ENABLED?.trim().toLowerCase() !== "false";
}

/**
 * Preview deployments share the production database, so by default they never call USCIS or
 * write statuses. USCIS_PREVIEW_CHECKS=true allows it on a preview that has its own database.
 */
export function blockedOnThisDeployment(env: Env = process.env): boolean {
  return env.VERCEL_ENV === "preview" && env.USCIS_PREVIEW_CHECKS?.trim() !== "true";
}

export const PAUSED_MESSAGE = "Checks with USCIS are paused right now. Your cases are safe, and checks will resume automatically.";
export const PREVIEW_MESSAGE = "Checks with USCIS are turned off on preview deployments.";

/** Limits on adding cases. Each can be raised with an environment variable. */
export function addLimits(given: Env = process.env) {
  // A partial env (tests) falls back to the process environment for limits it doesn't set.
  const env: Env = given === process.env ? given : { ...process.env, ...given };
  return {
    /** Cases a person may add per day (removing a case doesn't give the add back). */
    personalAddsPerDay: nonNegInt(env.ADDS_PER_USER_PER_DAY, 10),
    /** Cases a firm may add per day, imports included. */
    firmAddsPerDay: nonNegInt(env.ADDS_PER_FIRM_PER_DAY, 600),
    /** Immediate USCIS lookups when adding; beyond this, a new case waits for a scheduled check. */
    personalInstantChecksPerDay: nonNegInt(env.INSTANT_CHECKS_PER_USER_PER_DAY, 5),
    firmInstantChecksPerDay: nonNegInt(env.INSTANT_CHECKS_PER_FIRM_PER_DAY, 50),
    /** A receipt looked up by anyone in this window isn't looked up again on add. */
    receiptCooldownMs: nonNegInt(env.RECEIPT_COOLDOWN_MINUTES, 10) * 60_000,
  };
}

export const accountKeyOf = (c: { firmId: string | null; ownerUserId: string | null }) => (c.firmId ? `f:${c.firmId}` : `u:${c.ownerUserId}`);

export async function addsToday(db: Db, accountKey: string, now: Date): Promise<number> {
  return db.caseAddition.count({ where: { accountKey, at: { gte: startOfQuotaDay(now) } } });
}

export async function recordAddition(db: Db, accountKey: string, receiptDigest: string, source: string, now: Date) {
  await db.caseAddition.create({ data: { accountKey, receiptDigest, source, at: now } });
}

/** Should a just-added case be looked up right away, or wait for a scheduled check? */
export async function instantCheckAllowed(db: Db, c: { firmId: string | null; ownerUserId: string | null; receiptDigest: string }, now: Date, env: Env = process.env): Promise<boolean> {
  const limits = addLimits(env);
  const accountKey = accountKeyOf(c);
  const [instantToday, recent] = await Promise.all([
    db.uscisCall.count({ where: { accountKey, trigger: "INITIAL", kind: "case_status", at: { gte: startOfQuotaDay(now) } } }),
    limits.receiptCooldownMs > 0
      ? db.uscisCall.count({ where: { receiptDigest: c.receiptDigest, kind: "case_status", at: { gte: new Date(now.getTime() - limits.receiptCooldownMs) } } })
      : Promise.resolve(0),
  ]);
  const cap = c.firmId ? limits.firmInstantChecksPerDay : limits.personalInstantChecksPerDay;
  return instantToday < cap && recent === 0;
}

/** USCIS calls counted against today's quota (every HTTP call: case status, retries, tokens). */
export async function callsToday(db: Db, now: Date): Promise<number> {
  return db.uscisCall.count({ where: { at: { gte: startOfQuotaDay(now) } } });
}

export type CallMeta = { env: string; trigger: string; caseId: string; accountKey: string; receiptDigest: string };

/**
 * Reserve one call under today's budget. Runs under a Postgres advisory lock so two servers can't
 * both take the last slot. Returns the ledger row id, or null when the budget is used up.
 */
export async function reserveCall(db: PrismaClient, now: Date, budget: number, meta: CallMeta): Promise<string | null> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(724001)`;
    if ((await callsToday(tx, now)) >= budget) return null;
    const row = await tx.uscisCall.create({ data: { ...meta, kind: "case_status", at: now, outcome: "pending" }, select: { id: true } });
    return row.id;
  });
}

export type HttpCall = { kind: "case_status" | "token"; httpStatus: number | null };

/**
 * Settle a reservation with what actually happened. The first case-status call fills the reserved
 * row; every other HTTP call (token requests, the retry after a 401, retries after 5xx or timeouts)
 * gets its own row, so the ledger counts real calls. In mock mode there are no HTTP calls and the
 * reserved row stands for the check.
 */
export async function settleCall(db: PrismaClient, reservationId: string, calls: HttpCall[], outcome: string, meta: CallMeta, now: Date) {
  const firstCase = calls.findIndex((c) => c.kind === "case_status");
  const main = firstCase >= 0 ? calls[firstCase]! : null;
  const others = calls.filter((_, i) => i !== firstCase);
  await db.$transaction([
    db.uscisCall.update({ where: { id: reservationId }, data: { httpStatus: main?.httpStatus ?? null, outcome } }),
    ...(others.length
      ? [
          db.uscisCall.createMany({
            // Extra case-status calls within one check are "retry": they count toward the daily
            // budget like every call, but not as another lookup for per-account limits.
            data: others.map((c) => ({ ...meta, kind: c.kind === "case_status" ? "retry" : c.kind, httpStatus: c.httpStatus, outcome: c.httpStatus && c.httpStatus < 400 ? "ok" : "error", at: now })),
          }),
        ]
      : []),
  ]);
}
