import "server-only";
import { recordLegalAcceptance, shownVersion } from "@/lib/legal/acceptance";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { prisma } from "@/lib/db";
import { createSupabaseServerClient, createSupabaseTokenClient } from "@/lib/supabase/server";
import { bearerToken } from "./paths";
import { ensureProfile, isAdminEmail, needsSecondFactor, type AuthClaims, AccountDeletedError } from "./profile";
import { createTrialService } from "@/lib/billing/trial";
import { SITE } from "@/lib/site";
import { lastSeenUpdate } from "./dormant";

export type AppUser = {
  id: string;
  email: string;
  name: string | null;
  locale: string;
  isAdmin: boolean;
  mfaEnabled: boolean;
  /** "aal2" once the user has passed their second factor this session. */
  aal: string;
  /** Has accepted the current Terms and Privacy Policy (SITE.legalVersion). */
  legalAccepted: boolean;
};

/**
 * none         — not signed in
 * mfa_required — password accepted, but this user has two-factor on and
 *                hasn't entered a code this session: NOT signed in for any
 *                purpose except the /login/mfa page
 * ok           — fully signed in
 */
export type SessionState =
  | { state: "none" }
  | { state: "mfa_required"; user: AppUser }
  | { state: "ok"; user: AppUser };

type Claims = AuthClaims & { aal?: string };

async function stateFromClaims(claims: Claims): Promise<SessionState> {
  try {
    return await stateFromProfile(claims);
  } catch (err) {
    // The account was deleted: a leftover session token signs nobody in.
    if (err instanceof AccountDeletedError) return { state: "none" };
    throw err;
  }
}

async function stateFromProfile(claims: Claims): Promise<SessionState> {
  const u = await ensureProfile(prisma, claims, async (created) => {
    // Both sign-up forms (web and app) require agreeing to the Terms and Privacy Policy. Record the
    // version the form actually showed; if it isn't the current one (an old app build), the person
    // is asked to accept the current version before going on.
    const version = shownVersion(claims.user_metadata);
    if (version) await recordLegalAcceptance(prisma, created.id, version, claims.user_metadata?.terms_source === "app" ? "signup_app" : "signup_web");
    await createTrialService({ db: prisma }).grantNewAccountTrial(created.id, created.email);
  });
  // Accounts made while USCIS access was pending get their trial at go-live (no-op before that).
  if (u.plan === "FREE" && !u.trialEndsAt) await createTrialService({ db: prisma }).grantDeferredTrial(u);
  // Dormant-account clean-up needs the last sign-in; written at most once a day.
  const seen = lastSeenUpdate(u, new Date());
  if (seen) await prisma.user.update({ where: { id: u.id }, data: seen });
  const user: AppUser = {
    id: u.id,
    email: u.email,
    name: u.name,
    locale: u.locale,
    isAdmin: isAdminEmail(u.email),
    mfaEnabled: Boolean(u.mfaEnrolledAt),
    aal: claims.aal ?? "aal1",
    legalAccepted: u.legalAcceptedVersion === SITE.legalVersion,
  };
  return needsSecondFactor(u, claims.aal) ? { state: "mfa_required", user } : { state: "ok", user };
}

/** Session for this request (cookie). getClaims() verifies the JWT signature. Cached per request. */
export const getSessionState = cache(async (): Promise<SessionState> => {
  // Who's signed in is per request: never part of a prerender.
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return { state: "none" };
  return stateFromClaims(data.claims as Claims);
});

/** The fully signed-in user, or null (including while a two-factor code is still owed). */
export async function getCurrentUser(): Promise<AppUser | null> {
  const s = await getSessionState();
  return s.state === "ok" ? s.user : null;
}

/**
 * For pages: the signed-in user, or a redirect to sign-in / the two-factor
 * step / accepting updated Terms and Privacy Policy. `allowLegalPending` lets
 * a user who hasn't accepted reach the page anyway (Settings, so they can
 * delete their account instead of accepting).
 */
export async function requireUser(nextPath?: string, opts: { allowLegalPending?: boolean } = {}): Promise<AppUser> {
  const s = await getSessionState();
  const next = nextPath ? `?next=${encodeURIComponent(nextPath)}` : "";
  if (s.state === "none") redirect(`/login${next}`);
  if (s.state === "mfa_required") redirect(`/login/mfa${next}`);
  if (!s.user.legalAccepted && !opts.allowLegalPending) redirect(`/legal/accept${next}`);
  return s.user;
}

/**
 * For API routes: a Bearer access token (the mobile app signs in with
 * Supabase directly) or, failing that, the web cookie session.
 */
export async function getApiUser(request: Request): Promise<AppUser | null> {
  const token = bearerToken(request.headers.get("authorization"));
  if (token) {
    const { data, error } = await createSupabaseTokenClient().auth.getClaims(token);
    if (error || !data?.claims?.sub) return null;
    const s = await stateFromClaims(data.claims as Claims);
    return s.state === "ok" ? s.user : null;
  }
  return getCurrentUser();
}
