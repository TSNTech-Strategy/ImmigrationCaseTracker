import type { PrismaClient } from "@prisma/client";

/**
 * Case Insights opt-in (USCIS readiness plan, C4). USCIS requires active consent before any use or
 * sharing of case data beyond the person's own status checks, anonymized totals included. So a
 * person's cases count toward Case Insights only after they turn this on; it's off by default, can
 * be turned off at any time without removing cases, and covers only their own cases ("my own
 * case"), never cases tracked for a family member or client.
 */
export const INSIGHTS_OPT_IN_VERSION = "2026-12-09";

export const INSIGHTS_OPT_IN_TEXT = {
  en: {
    label: "Let my own cases count toward Case Insights",
    detail:
      "Your own cases (not cases you track for someone else) are added, without your name, receipt number or anything that identifies you, to anonymous totals that other CasePingo users and law firms can see, such as typical times at an office. A total only appears when at least 10 cases are in it. Off unless you turn it on; turn it off any time and your cases stop counting at the next update, within minutes. Your cases stay in your account either way.",
  },
  es: {
    label: "Permitir que mis propios casos cuenten para Case Insights",
    detail:
      "Sus propios casos (no los que sigue para otra persona) se suman, sin su nombre, número de recibo ni nada que lo identifique, a totales anónimos que otros usuarios de CasePingo y despachos de abogados pueden ver, como los tiempos típicos en una oficina. Un total solo aparece cuando incluye al menos 10 casos. Desactivado salvo que usted lo active; desactívelo cuando quiera y sus casos dejan de contar en la siguiente actualización, en minutos. Sus casos siguen en su cuenta en ambos casos.",
  },
} as const;

/** Turn the opt-in on or off, recording when, which wording, and an audit entry. */
export async function setInsightsOptIn(db: Pick<PrismaClient, "user" | "auditLog" | "$transaction">, userId: string, on: boolean, source: "web" | "mobile") {
  const now = new Date();
  await db.$transaction([
    db.user.update({
      where: { id: userId },
      data: on ? { insightsOptIn: true, insightsOptInAt: now, insightsOptInVersion: INSIGHTS_OPT_IN_VERSION } : { insightsOptIn: false, insightsOptInAt: now },
    }),
    db.auditLog.create({
      data: { actorUserId: userId, action: on ? "insights.opted_in" : "insights.opted_out", targetType: "User", targetId: userId, metadata: { version: INSIGHTS_OPT_IN_VERSION, source } },
    }),
  ]);
}
