import type { PrismaClient } from "@prisma/client";

export type LegalSource = "signup_web" | "signup_app" | "accept_web" | "accept_app";

/**
 * Record that a person accepted a given version of the Terms and Privacy Policy (USCIS readiness
 * plan, H5): the version they were actually shown, where, and when, in a history kept for the life
 * of the account. If it isn't the current version, they're asked to accept the current one before
 * using the service (web /legal/accept, and the app's prompt).
 */
export async function recordLegalAcceptance(db: Pick<PrismaClient, "user" | "legalAcceptance" | "auditLog" | "$transaction">, userId: string, version: string, source: LegalSource, at = new Date()) {
  await db.$transaction([
    db.user.update({ where: { id: userId }, data: { legalAcceptedVersion: version, legalAcceptedAt: at } }),
    db.legalAcceptance.create({ data: { userId, version, source, acceptedAt: at } }),
    db.auditLog.create({ data: { actorUserId: userId, action: "legal.accepted", targetType: "User", targetId: userId, metadata: { version, source } } }),
  ]);
}

/** The version a sign-up form says it showed (Supabase user metadata), if it looks like one. */
export function shownVersion(metadata: Record<string, unknown> | undefined | null): string | null {
  const v = metadata?.terms_version;
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}
