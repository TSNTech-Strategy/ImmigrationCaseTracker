# CasePingo: USCIS demo pack

For the 30-minute Case Status API demo. **Sandbox and USCIS staging receipts only: no real receipt numbers, no real people.**
Slots: Wednesdays 1:00–2:00 PM ET and Thursdays 2:00–3:00 PM ET. The person who signed the affidavit must attend.

## 1. Roles

- **Affidavit signer:** introductions, business purpose, consent and privacy answers.
- **Technical lead:** drives the screen, answers integration questions.
- USCIS expects the team to explain every part of the integration in its own words, without help (the official page on AI-assisted code). Rehearse the Q&A in §4 until neither person needs notes.

## 2. Script (30 minutes)

| Min | Step | Show | USCIS criterion |
|---|---|---|---|
| 0–3 | Introductions | Name, title, TSN Tech & Strategy Network LLC (DBA CasePingo), one-line use case: applicants and their attorneys track their own cases, with consent | Business purpose |
| 3–6 | Architecture | The TORCH OAuth diagram: browser and app → CasePingo server → TORCH token → case-status API. Secrets live only in server settings | Authentication |
| 6–12 | **Add a case** | Sign in to casepingo.com with the test account. Show the "pending USCIS production access" notice. Add `EAC9999103403` (with history): a typo rejected by our format check, the consent statement with nothing pre-selected, then the live result: status, history, dates | Successful call, consent |
| 12–14 | Second case | `EAC9999103402` (no history): "Case Approval Was Affirmed" | Successful call |
| 14–20 | **Errors, live from the sandbox** | Run `npm run uscis:smoke -- --with-auth-error` in a terminal: 200 with and without history, 422 (`INVALID`), 404 (`EAC0000000001`), 401 (bad secret). Then the case page message for the 404, with USCIS's own words | Error handling |
| 20–23 | Errors that can't be produced on demand | Local run with `MOCK_USCIS=true`: receipts ending `0429` (rate limited) and `0500` (503). Show the message, the backoff with Retry-After, and the `uscis.check_failed` log line | Error handling |
| 23–26 | Responsible use | Admin capacity card (daily budget, call ledger), kill switch `USCIS_CALLS_ENABLED`, add limits and receipt cooldown, checks paused outside sandbox hours | Rate limits, no bulk lookups |
| 26–30 | Privacy and questions | Privacy policy, consent record, account deletion, Case Insights opt-in. Then questions | Privacy |

**Demo ID:** before the demo, set `USCIS_DEMO_ID` in Vercel and redeploy; it is sent as the `demo_id` header on every case-status call (`src/lib/uscis/client.ts`). Remove it after approval.

## 3. Rehearsal checklist

Two days before:
- [ ] `USCIS_DEMO_ID` set in Vercel; production redeployed; `/api/health` shows the database, jobs and email operational.
- [ ] Test account signs in; it has no real receipts. Remove leftover demo cases so the "add" step starts clean.
- [ ] `npm run uscis:smoke -- --with-auth-error` passes locally with the sandbox credentials.
- [ ] Local mock build runs (`MOCK_USCIS=true npx next dev`) and shows the 429 and 503 messages.
- [ ] Keyboard-only and screen-reader pass on the signed-in pages used in the script (case list, add case, case page, settings).
- [ ] Full dry run against the clock, both presenters, no notes.

On the day:
- [ ] Join from the time slot's link 10 minutes early; screen sharing works; notifications off.
- [ ] The sandbox is open (weekdays 7 AM–8 PM ET). If it fails mid-demo, switch to the mock build and say so.
- [ ] Close every window that shows a secret: no `.env`, no Vercel environment page.

## 4. Q&A sheet

**Authentication**
- *How do you get a token?* `POST /oauth/accesstoken`, `grant_type=client_credentials`, from our server only. 10-second timeout.
- *Where is the token kept?* In server memory, refreshed 60 seconds before it expires. Never stored in the database, logged, or sent to a browser or phone.
- *What happens on a 401?* We drop the token, get a new one and retry once. If it fails again we show "couldn't sign in to USCIS" and log it.
- *Where are the client ID and secret?* Vercel server environment variables. Not in the code, the app or the browser. Rotated at least every 365 days.

**Calls and limits**
- *How often do you call?* Moving cases about twice a day, steady ones daily, long waits every 2 days, finished cases weekly. A status change resets to twice a day.
- *How do you stay within the quota?* Every real HTTP call (tokens and retries included) is recorded in a permanent ledger and counted against a daily budget that resets at midnight Eastern. 20% is kept for user-requested checks. A kill switch stops all calls at once.
- *Can someone look up receipts that aren't theirs?* No bulk path: 10 adds a day per person, 600 per firm, 5 immediate lookups a day, a 10-minute cooldown per receipt across all accounts, and removing a case doesn't give the add back.
- *What about 429 and 503?* We stop, honour Retry-After, add jitter, and retry later. A circuit breaker pauses checks if USCIS keeps failing.

**Data and privacy**
- *Whose cases can be tracked?* Your own, a family member's or a client's with their consent (guardian or legal representative basis available). We store the exact consent text and version for each case. Firms attest with a G-28 reference, and only Owners and Admins can.
- *How is the receipt stored?* Encrypted; a one-way digest for duplicate checks; masked on screen.
- *Do you share data?* No sale. Case Insights pools statistics only from people who opt in, off by default, withdrawable.
- *How do people delete their data?* Settings → delete account: cases, consent records and billing are removed; a tombstone stops a stale session from recreating it.
- *What do you claim before approval?* Only that CasePingo is "designed to integrate with the official USCIS Case Status API; live API integration is pending USCIS production access approval".

**Business**
- *Who are you?* TSN Tech & Strategy Network LLC, doing business as CasePingo (DBA certificate on file).
- *Who are your users?* Applicants and families, and immigration law firms tracking their clients' cases.
