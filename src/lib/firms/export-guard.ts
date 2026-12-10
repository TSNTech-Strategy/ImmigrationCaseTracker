import "server-only";
import type { AppUser } from "@/lib/auth/session";
import { firmService } from "@/lib/firms";

/**
 * Exports carry client names and details out of CasePingo, so only an Owner or Admin with
 * two-factor sign-in may download them (USCIS readiness plan, H12 and M27). Null when allowed,
 * otherwise the response to send.
 */
export async function exportRefusal(user: AppUser): Promise<Response | null> {
  const ctx = await firmService().getContext(user.id);
  if (!ctx) return new Response("You're not part of a firm workspace.", { status: 403 });
  if (ctx.membership.role === "STAFF") return new Response("Only an Owner or Admin can export firm data.", { status: 403 });
  if (!user.mfaEnabled) return new Response("Turn on two-factor sign-in (Settings) to export firm data.", { status: 403 });
  return null;
}
