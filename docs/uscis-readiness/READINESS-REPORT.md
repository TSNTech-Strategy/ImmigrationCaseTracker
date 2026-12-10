# CasePingo: USCIS production readiness report

**As of:** December 10, 2026, `main` after PR #107.
**Scope:** the Case Status API production-access requirements on developer.uscis.gov (read Dec 1 and Dec 10, 2026) and every section of the owner's handoff document.
**Plan and progress:** `CHECKLIST.md`. **Demo pack:** `DEMO.md`.

## 1. Verdict

**The code is ready for the website review and the demo.** All 5 critical and 18 high findings from the Dec 1 audit are fixed, tested and live on casepingo.com. Four medium items remain open; none is a USCIS pass/fail criterion (§5).

**What still blocks approval is outside the code** (§6): the affidavit and demo ID from USCIS, the DBA certificate, the signer's attendance, the DHS Terms of Use, and the lawyer review of the legal pages.

## 2. USCIS requirements and evidence

| Requirement (official site) | Status | Evidence |
|---|---|---|
| Registered developer account and sandbox app | Met | Sandbox credentials in Vercel server settings only |
| At least 5 consecutive days of sandbox traffic | Met | `docs/uscis-evidence/`: daily runs on every weekday from Nov 9 to Dec 10, 2026 (the sandbox is closed on weekends) |
| 200 and 4xx responses tested against the sandbox | Met | Real sandbox answers recorded: 200, 401, 404, 422, 429, 503 |
| OAuth 2.0 client credentials, server-side only | Met | `src/lib/uscis/token.ts`: token cached in server memory, refreshed 60 s before expiry, never stored or logged |
| Bearer token on each case-status call; `demo_id` header during the demo | Met | `src/lib/uscis/client.ts` |
| Every documented error handled, USCIS's own message shown | Met | `src/lib/uscis/__tests__/response-codes.test.ts` (400, 401, 403, 404, 422, 429, 500, 502, 503, 504, unreadable 200) |
| Respect rate limits (sandbox 5 TPS / 1,000 a day; production 10 TPS / 400,000 a day) | Met | Permanent call ledger, daily budget counting every HTTP call, Retry-After honoured, kill switch `USCIS_CALLS_ENABLED` |
| No bulk or speculative lookups | Met | Daily add limits, 10-minute cooldown per receipt across accounts, add/remove loop closed (`src/lib/cases/quota.ts`) |
| Case owner's consent before any lookup | Met | Exact consent text and version stored per case; guardian/representative basis; nothing pre-selected; enforced in the service layer |
| Data use limited to what the user consented to | Met | Case Insights pooling only with an opt-in, off by default |
| Honest description while access is pending | Met | Required "pending USCIS production access approval" wording site-wide and in the app; no trials or checkout on the test system |
| Privacy policy with the required statements | Met, pending lawyer review | `PRIVACY-POLICY-MAP.md` maps each required statement to its place in the policy |
| Website readability: grade 12 or below, 14px text, 4.5:1 contrast | Met | `npm run a11y`: 0 WCAG 2.1 AA violations on 10 public pages, light and dark; 14px minimum text |
| Deletion on request | Met | Account and firm deletion with tombstone, Stripe cancellation, retry on failure (`src/lib/auth/__tests__/delete-account.test.ts`) |
| Security of stored data | Met | Receipts encrypted, database row-level security, security headers, two-factor for firm Owners and Admins and for exports |
| API key rotation every 365 days | Process in place | Calendar in `INCIDENT-RESPONSE.md` §6; start it from the production key's issue date |
| DBA proof for the trade name | Owner | B1 |
| Affidavit signer attends the demo | Owner | B2 |

## 3. Handoff document, section by section

| Handoff section | Covered by |
|---|---|
| Context: current requirements, quotas, appointment availability | §2 above; `docs/USCIS-PRODUCTION-ACCESS.md` §1 and §1a |
| P0 Marketing and privacy (live-access claims, legal pages, Case Insights, receipt fingerprints) | Packages 2, 3, 6, 7 |
| P0 Authorization and deletion | Packages 4, 5, 6 |
| P0 API integration and security | Packages 1, 9; response-code tests |
| P1 Law firms and accessibility | Packages 8, 10 |
| P1 Business records (LLC, DBA, API terms, incident response, continuity) | `INCIDENT-RESPONSE.md`; owner items in §6 |
| P1 Sandbox demonstration | `DEMO.md` |
| Outreach and scheduling | Follow-up email draft in the Dec 1 audit report (§7), for the owner to send |

## 4. Test results (Phase 7)

| Area | Result |
|---|---|
| Full automated suite | 437 of 437 tests pass (79 files); typecheck, lint and production build clean |
| Security: abuse loop, quota, kill switch, preview isolation | Covered in the quota and service tests |
| Security: cross-tenant | Service-level tests plus `src/app/__tests__/cross-tenant-routes.test.ts` through the real route handlers |
| Deletion and retention | `delete-account.test.ts`, `retention.test.ts`, firm `data.test.ts`, billing cancellation test |
| Every response code | Unit table test, plus live sandbox answers in the evidence log |
| Accessibility | axe-core on a production build, 20 page/theme combinations, 0 violations; keyboard pass: skip link, import tabs, account menu |
| Regression | Daily sandbox smoke run (`npm run uscis:smoke:publish`) green on every weekday since Nov 9 |

**Not covered automatically:** signed-in pages in the axe script (they need a live sign-in; they share the tested components). Check them by hand in the rehearsal.

## 5. Open items in the code (none is a demo criterion)

| Item | Why it can wait | Plan |
|---|---|---|
| M25: trim client names from the audit log | Audit log is firm-only and already access-controlled | Next maintenance PR |
| M28: rate limits on public status and upload links | Links are long random tokens, expire in 90 days, views are logged | Next maintenance PR |
| M29: separate signing key for links | Shares the encryption key today | With M11 |
| M11: encryption key id for key rotation | Needs a re-encryption migration | Planned separately; ask before running on production data |
| Spanish wording for upload-page server errors | Page is otherwise Spanish | Small follow-up |

## 6. What only the owner can do

1. **Send the USCIS follow-up** in the Nov 13 thread from support@tsntech.org (USCIS now promises a reply within 5 business days).
2. **Affidavit:** sign with a wet signature and return; then the 4-digit demo ID and the booking link. Book the earliest slot (May 2027).
3. **B1 DBA** certificate for "CasePingo".
4. **B2** LLC documents; the person who signs the affidavit attends the demo.
5. **B3** read and accept the DHS Terms of Use.
6. **B4** accept each provider's DPA (Vercel, Supabase, Inngest, Resend, Stripe, Cloudmersive, Expo).
7. **B6** lawyer review of the Privacy Policy, Terms and DPA.
8. Set `COMPANY_POSTAL_ADDRESS` in Vercel before go-live.
9. Confirm Supabase backup retention is 30 days or less.
10. Run `npm run stripe:setup` once, so the billing portal stops offering Firm Plus.

## 7. Go-live steps after approval

1. Set `USCIS_ENV=production` and the production credentials in Vercel; remove `USCIS_DEMO_ID`.
2. Set `USCIS_DAILY_BUDGET` to the quota in USCIS's approval letter; set `FIRM_PLUS_OPEN=true` only if the quota supports it.
3. Add Stripe live keys. Trials start and checkout opens automatically once `USCIS_ENV=production`.
4. Start the 365-day key rotation calendar.
5. Watch `/system-status` and `/api/health` for the first week.
