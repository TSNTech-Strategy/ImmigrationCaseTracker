// Public facts used across the site and legal pages.

export const SITE = {
  /** Public brand. (The USCIS developer app and the repo keep the name ImmigrationCaseTracker.) */
  name: "CasePingo",
  /** Official tagline (brand kit v1). */
  tagline: "Never Miss a Case Update",
  /** Primary domain once purchased; the live address comes from NEXT_PUBLIC_SITE_URL. */
  domain: "casepingo.com",
  company: "TSN TECH & STRATEGY NETWORK LLC",
  /** Shown on legal pages. NEXT_PUBLIC_CONTACT_EMAIL overrides it. */
  contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || "support@casepingo.com",
  /** Where security reports go (security.txt, the Security page). Forwarded by ImprovMX. */
  securityEmail: "security@casepingo.com",
  /** Date the current Terms and Privacy Policy were published. */
  legalUpdated: "December 10, 2026",
  /**
   * Version users accept (at sign-up, or on /legal/accept). Change it, and
   * legalChanges, only for a material change: every signed-in user is then
   * asked to accept again before using the app.
   */
  legalVersion: "2026-12-10",
  /** Plain-language summary of the latest material change, shown on /legal/accept. */
  legalChanges: [
    "Case Insights is now off unless you turn it on. If you do, only your own cases count, and you can turn it off any time without removing them.",
    "The Privacy Policy now lists everything we collect, including billing details, phone alert codes and the few cookies the site needs. We don't use advertising or tracking cookies.",
    "We keep a record of each consent and each acceptance of these policies. When you remove a case, its consent record is kept for 12 months, then deleted.",
    "How long we keep things is now spelled out, including records of checks with USCIS (90 days).",
    "New: how to close your account, how soon deletion happens, and more on your California privacy rights.",
    "Until USCIS approves our live connection, CasePingo uses USCIS's test system, and trials and paid plans wait until then.",
  ],

  disclaimer:
    "CasePingo is an independent service. It is not affiliated with or endorsed by U.S. Citizenship and Immigration Services (USCIS) or the Department of Homeland Security (DHS), and it does not provide legal advice.",
  uscisStatusUrl: "https://egov.uscis.gov/",
} as const;
