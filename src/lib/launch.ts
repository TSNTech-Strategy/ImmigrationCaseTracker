/**
 * Whether CasePingo's live USCIS connection is approved and switched on (USCIS_ENV=production).
 * Until then the site says so (wording from the USCIS readiness plan), no trials start and checkout
 * is closed. Everything switches back automatically when USCIS_ENV=production is set.
 */
export function isUscisLive(env: Record<string, string | undefined> = process.env): boolean {
  return (env.USCIS_ENV?.trim() || "sandbox") === "production";
}

/** The required statement while production access is pending (USCIS readiness plan, C2). */
export const PENDING_STATEMENT =
  "CasePingo is designed to integrate with the official USCIS Case Status API. Live API integration is pending USCIS production access approval.";
export const PENDING_STATEMENT_ES =
  "CasePingo está diseñado para integrarse con la API oficial de estado de casos de USCIS. La integración en vivo está pendiente de la aprobación de acceso de producción de USCIS.";

/** Shown wherever a paid plan or trial would start. */
export const PLANS_PENDING = "Paid plans and free trials open once USCIS approves our live connection. Everyone can use the Free plan today.";
