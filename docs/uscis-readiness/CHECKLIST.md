# USCIS production readiness: plan and progress

**Status:** the audit was done on Dec 1, 2026 (read-only, against `main` at `f02b16a`). The plan was approved on Dec 9, 2026, with the recommended answers to all seven decisions.

- **Sources:** official requirements read on developer.uscis.gov on 2026-12-01 (16 pages plus `swagger_3.yaml`). The full report went to the owner as `USCIS-readiness-audit-and-plan.md`.
- **Severity:** C = critical, H = high, M = medium, L = low, B = business or process (outside the code).
- **Each item lists:** the finding, the fix and the acceptance test. Tick it off with the PR that closes it.

## Decisions (approved 2026-12-09)

1. Plan approved as written.
2. While on the USCIS test system (`USCIS_ENV` ≠ `production`), no trials start and checkout is closed. Sign-ups stay free.
3. Case Insights pooling is off until an opt-in exists. The opt-in is off by default and can be withdrawn without removing cases.
4. Two-factor sign-in is required for firm Owners and Admins.
5. Client status links expire after 90 days and can be renewed.
6. Receipt fingerprints for trials are dropped.
7. Minimum text size is 14px, except tiny non-essential labels such as badges.

## Packages

### 1. Stop the abuse path and add quota controls: C1, H1, H2, H3, M3, M4, M14

- [x] **C1: unlimited lookups through add, remove, add again.**
  - A USCIS call ledger that is never deleted with a case.
  - A daily limit on cases added per account.
  - A cooldown per receipt across all accounts.
  - *Test:* an add/remove loop is refused after the limit, and the ledger keeps every call.
- [x] **H1: kill switch.** `USCIS_CALLS_ENABLED=false` stops every call, and the site shows a "checks paused" message. `USCIS_DAILY_BUDGET=0` means zero.
- [x] **H2: the budget counts every real HTTP call.** That covers token and retry calls, timeouts and network errors. Slots are reserved atomically, and the day resets when USCIS's does (midnight Eastern).
- [x] **H3: preview deployments never call USCIS or write statuses**, unless `USCIS_PREVIEW_CHECKS=true`.
- [x] **M3: queued scheduled checks respect the circuit breaker and the test-system hours.**
- [x] **M4: a scheduled check is claimed atomically**, so no double checks.
- [x] **M14: a check that races a deletion ends quietly**, with no retries.

### 2. Honest test-system mode: C2, C3, H15, H16

- [x] **C2: wording.** While pending, use "designed to integrate with the official USCIS Case Status API; live API integration is pending USCIS production access approval". Add a site-wide notice and an in-app notice.
- [x] **C3 / H15: on the test system,** no trials, checkout closed, and the paid features are labelled.
- [x] **H16: test-system notice on the mobile case screens.**

### 3. Case Insights opt-in: C4

- [x] **Pooling off now.**
- [x] **Opt-in on web and app**, off by default, can be withdrawn. Only opted-in users' own cases count.
- [x] **Firm views limited to opted-in data.**
- [x] **Disclosed in the privacy policy.**

### 4. Consent records: H4, H11 (part), M13, M19, M23, M24

- [x] **Consent wording:**
  - Store the exact text and version of each consent.
  - Add a guardian or legal-representative basis.
  - Nothing pre-selected.
  - Record the true source (web, app or import).
- [x] **Consent history kept after a case is removed.** Consent enforced in the service layer.

### 5. Terms acceptance: H5, M22

- [x] **Record the version actually accepted**, keep the history, and ask for consent again when the terms change.

### 6. Deletion and retention: H6–H10, M15, M16

- [x] **Deleted accounts:** a tombstone, and every session revoked.
- [x] **Stripe:** cancel through Stripe and redact the customer.
- [x] **Account deletion can resume** after a partial failure.
- [x] **Firm file deletion retries** and stays open until storage is empty.
- [x] **Retention job** that enforces the documented periods.
- [x] **Trial receipt fingerprints removed** (decision 6).
- [x] **A firm's checks pause** during its 14-day deletion grace period.

### 7. Legal drafts for lawyer review: C5, M17, M20, M21, B5

- [x] **Privacy policy:**
  - Map every statement the official affidavit requires.
  - CCPA sensitive personal information, authorized agents and appeals.
- [x] **Terms and DPA updates**, plus the legal entity name everywhere.
- [x] **CAN-SPAM postal address in emails.**
- [x] **Backup and incident-response documents.**

### 8. Firm security: H11–H13, M25–M29

- [x] **Firm authorization:**
  - Only Owners and Admins attest.
  - A G-28 reference for each case, including bulk import.
  - Store the attester's role and the exact statement.
- [x] **Two-factor sign-in required for Owners and Admins**, and for exports.
- [x] **Status links:** expire after 90 days and can be renewed; views are logged. Rate-limiting is still open (M28).
- [ ] **A-Number and date-of-birth views:** log them and mask them for Staff. Trim the personal data kept in the audit log.
  - Done: masked for Staff; views by Owners and Admins are logged.
  - Still open: trimming client names out of the audit log (M25), rate limits on public link pages (M28), and a separate link-signing key (M29).
- **Bulk import, a change from the plan:** a G-28 column on every row would make Docketwise and Clio exports fail. Instead, each case records the row's own evidence when the file has it, otherwise the firm's statement plus that client's matter or client reference. Only Owners and Admins can import, and their role is recorded.

### 9. API correctness: H17, M1, M2, M5–M7, M9–M12

- [x] **H17: asterisk receipts** (`[a-zA-Z]{3}\*[0-9]{9}`).
- [x] **M1, M2: responses and backoff.**
  - Messages for 400, 403 and unreadable responses.
  - Honour Retry-After.
  - Jitter on backoff.
- [x] **M5, M10: production settings and request timing.**
  - Production URL validation.
  - Bounded manual-refresh time.
- [x] **M6, M7, M9: email logging, admin email and CSP.** Done: no email contents in deployed logs; security headers (CSP frame-ancestors/base-uri/object-src/form-action, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy). Admin email: mitigated, because the admin area already requires two-factor at aal2 and Supabase confirms email before sign-in.
  - Guard against logging email bodies.
  - Verified admin email.
  - Content-Security-Policy.
- [ ] **M11, M12: key rotation.** The USCIS key-rotation calendar is in `INCIDENT-RESPONSE.md`. Still open: an encryption key id, which needs a re-encryption migration, so it's planned separately.
  - Groundwork for an encryption key id.
  - A record and reminder for rotating the USCIS API key every 365 days.

### 10. Accessibility: H14, H18, M30, L1, L2

- [x] **Contrast:**
  - Field borders at 3:1 or more.
  - The two badges.
- [x] **Errors:**
  - Field errors announced, with focus moved to the first one.
  - Errors linked to their inputs.
- [x] **Page structure:** a skip link, `<main>` on every page, and a `lang` that follows the language shown.
- [x] **H18: 14px minimum text** (decision 7).
- [x] **M30: keyboard and motion.**
  - Arrow keys on the import tabs.
  - Reduced motion respected.
  - Upload page labels.
  - Account menu focus.
- [x] **Automated axe checks**, plus a manual pass with a keyboard and a screen reader.
- [x] **Evidence:** `npm run a11y` (axe-core, WCAG 2.1 A/AA) passes on 10 public pages in light and dark mode against a production build (2026-12-10). The logo's red now uses the 4.5:1 text shade.
  - Not covered by the script: signed-in pages (they need a live sign-in). They share the same layouts, form components and tokens; check them by hand during the demo rehearsal.
  - Deferred: Spanish wording for server-side upload errors (they are English today).

### 11. Tests and docs: L3–L6

- [x] **Tests for 403 and 504.**
- [x] **Cross-tenant tests at the route level.**
- [x] **Deletion tests.**
- [x] **Update `docs/USCIS-PRODUCTION-ACCESS.md`:**
  - Demos booked through May 2027 (next openings June 2027, checked Dec 22, 2026).
  - Reply within 5 business days.
  - The website review.
  - DBA proof and who must attend the demo.
  - The page on demos for AI-assisted code.
  - Key rotation and re-demos.
- [x] **Evidence:**
  - `src/lib/uscis/__tests__/response-codes.test.ts`: 400, 401 (fresh token, one retry), 403, 404, 422, 429, 500, 502, 503, 504 and an unreadable 200: error type, retry rule, USCIS's own words kept, and the message people see.
  - `src/app/__tests__/cross-tenant-routes.test.ts`: the real route handlers. Another person gets 404 on read, rename, refresh and delete of a case (and no USCIS call is made); another firm or a personal account can't download a firm document; exports refuse outsiders, Staff, and Owners without two-factor; one firm's export holds nothing of another's.
  - `src/lib/auth/__tests__/delete-account.test.ts`: account, cases and every consent record deleted with a tombstone left; nothing deleted if Stripe or the sign-in provider fails, and a retry finishes.

## Phases 7 and 8

- [x] **Testing:**
  - Full suite.
  - Security tests: abuse loop, cross-tenant, deletion and retention.
  - Every response code against the test system.
  - Accessibility: axe plus a manual pass.
  - Regression: the end-to-end scripts.
- [x] **Readiness report** with evidence for each requirement.
- [x] **Demo:**
  - A 30-minute script with staging receipts only.
  - A rehearsal checklist.
  - A Q&A sheet for the person who signs the affidavit and the technical lead.
- Results: `READINESS-REPORT.md` §4. Demo script, rehearsal checklist and Q&A: `DEMO.md`.

## USCIS and business (owner)

- [ ] **USCIS follow-up:** reply in the Nov 13 thread from support@tsntech.org. Draft in the report.
- [ ] **Affidavit:** received, signed with a wet signature and returned. Then get the demo ID and book the demo (earliest May 2027).
- [ ] **B1: DBA proof** for "CasePingo".
- [ ] **B2: LLC documents.** The person who signs the affidavit must attend the demo.
- [ ] **B3: DHS Terms of Use** read and accepted.
- [ ] **B4: provider DPAs accepted.**
- [ ] **Postal address:** set `COMPANY_POSTAL_ADDRESS` in Vercel (email footer, CAN-SPAM) before trials start at go-live.
- [ ] **Backups:** confirm Supabase backup retention is 30 days or less (the Privacy Policy promises it). See `INCIDENT-RESPONSE.md`.
- [ ] **B6: lawyer review** of the privacy policy, Terms and DPA.
