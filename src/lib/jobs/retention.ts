import type { PrismaClient } from "@prisma/client";

/**
 * Daily retention (USCIS readiness plan, H8): deletes what the Privacy Policy says we keep only for
 * a while. Periods here and in the policy ("How long we keep it") must match.
 */
export const RETENTION_DAYS = {
  /** Security and activity logs. */
  auditLog: 365,
  /** Finished deletion requests (they hold the requester's email). */
  deletionRequests: 365,
  /** Consent records of removed cases (evidence of authorization), after the consent ended. */
  endedConsents: 365,
  /** The USCIS call ledger and the added-cases log (quota and anti-abuse limits). */
  callLogs: 90,
  /** Deleted-account markers (stop a leftover session from recreating an account). */
  deletedAccounts: 90,
  /** Traffic-limit counters for public links and alert throttling (no IP addresses, only daily-keyed hashes). */
  rateLimits: 1,
} as const;

const DAY = 86_400_000;

export async function runRetention(db: PrismaClient, now = new Date()) {
  const before = (days: number) => new Date(now.getTime() - days * DAY);
  const [audit, requests, consents, calls, additions, tombstones, rateLimits] = await db.$transaction([
    db.auditLog.deleteMany({ where: { createdAt: { lt: before(RETENTION_DAYS.auditLog) } } }),
    db.deletionRequest.deleteMany({ where: { status: { in: ["COMPLETED", "REJECTED"] }, completedAt: { lt: before(RETENTION_DAYS.deletionRequests) } } }),
    db.caseConsent.deleteMany({ where: { caseId: null, withdrawnAt: { lt: before(RETENTION_DAYS.endedConsents) } } }),
    db.uscisCall.deleteMany({ where: { at: { lt: before(RETENTION_DAYS.callLogs) } } }),
    db.caseAddition.deleteMany({ where: { at: { lt: before(RETENTION_DAYS.callLogs) } } }),
    db.deletedAccount.deleteMany({ where: { deletedAt: { lt: before(RETENTION_DAYS.deletedAccounts) } } }),
    db.rateLimitBucket.deleteMany({ where: { windowStart: { lt: before(RETENTION_DAYS.rateLimits) } } }),
  ]);
  return { auditLog: audit.count, deletionRequests: requests.count, endedConsents: consents.count, uscisCalls: calls.count, caseAdditions: additions.count, deletedAccounts: tombstones.count, rateLimits: rateLimits.count };
}
