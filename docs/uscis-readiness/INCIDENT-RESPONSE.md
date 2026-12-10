# Incident response, breach notification and continuity

> **Draft for owner and lawyer review.** State breach-notification laws differ: confirm the timelines with your lawyer.

**Owner:** TSN TECH & STRATEGY NETWORK LLC, operator of CasePingo.

**Contacts:**
- Security reports go to security@casepingo.com. It's published in `/.well-known/security.txt` and on `/security`, and forwarded by ImprovMX.
- USCIS developer support is developersupport@uscis.dhs.gov.

## 1. What counts as an incident

- **Unauthorized access to personal information:** accounts, receipt numbers, firm client records or documents.
- **Leaked credentials or keys:** USCIS client credentials, `ENCRYPTION_KEY`, Supabase, Stripe, Resend, Inngest or Cloudmersive keys.
- **USCIS API misuse:** calls for receipts without consent, quota abuse, or calls from an unexpected environment.
- **Data loss:** deletion or corruption beyond what backups can restore.

## 2. First hour: contain

1. **Stop USCIS calls if the integration is involved:** set `USCIS_CALLS_ENABLED=false` in Vercel (Production), then redeploy. Scheduled, manual and on-add checks all stop, and users see "Checks with USCIS are paused".
2. **Rotate any exposed secret:**
   - USCIS: request new client credentials in the developer portal and tell USCIS developer support.
   - Supabase: rotate the service-role key and the database password.
   - Stripe: roll the API keys and the webhook secret.
   - Resend, Inngest, Cloudmersive: roll their keys.
   - Update Vercel, then redeploy.
3. **Revoke sessions if accounts are affected:** sign out all users through Supabase Auth, and force a password reset for the affected accounts.
4. **Preserve evidence:**
   - Export the Vercel runtime logs (kept 1 hour on the Hobby plan, so export at once).
   - Keep the `AuditLog`, `UscisCall` and `CaseCheckRun` rows.
   - Don't delete anything that shows what happened.

## 3. Within 72 hours: assess and notify

- **Find out:**
  - what happened and when
  - which data was involved
  - how many people were affected
  - whether it's still happening
- **Notify affected users without undue delay.** Use the email on file and include:
  - what happened and what information was involved
  - what we're doing about it
  - what they can do (change their password, watch for phishing; we never ask for passwords by email)
  - how to reach us
- **Law firms:** notify each affected firm's Owners within 72 hours of confirming the incident, as the DPA (`/dpa`) promises.
- **Authorities, as the law requires:**
  - state attorneys general, for example California when more than 500 residents are affected
  - USCIS, if the incident involves the Case Status API or its credentials
- **Record the incident:** what happened, the decisions and the notices, kept 12 months or longer if the law requires.

## 4. Afterwards

- Write up the root cause and fix it, add a regression test, and update this plan.
- Post a short public note on `/system-status` if users noticed an outage. Keep customer data out of it.

## 5. Backups and continuity

- **Database:** managed Supabase Postgres with automatic daily backups.
  - **Owner, please check:** look up the plan's backup retention in the Supabase dashboard (Database → Backups). The Privacy Policy promises that deleted data leaves backups within **30 days**. If retention is longer, shorten it, or change the policy before the affidavit review.
  - **Restoring:** restore into a new project, check it, then switch `DATABASE_URL`/`DIRECT_URL`. After a restore, run account deletion again for everyone listed in `DeletedAccount` and in COMPLETED `DeletionRequest` rows newer than the backup, so restored data doesn't bring back deleted accounts.
- **Documents:** in Supabase Storage, encrypted before upload. Without `ENCRYPTION_KEY` the files can't be read, so keep a copy of the key in a password manager the owner controls.
- **Hosting:** Vercel. Roll back with "Instant Rollback" to the last good production deployment.
- **Background jobs:** Inngest. If it's down, scheduled checks catch up on their own. Nothing is lost, because due cases stay due.
- **Email:** Resend. If it's down, sends fail and are retried. Alerts aren't lost, because deliveries are recorded and retried.
- **USCIS API access revoked:** set `USCIS_CALLS_ENABLED=false`, post a note on `/system-status`, email users, and contact USCIS developer support.

## 6. Key rotation calendar

- **USCIS API keys:** rotate every 365 days, as USCIS requires. Record each rotation date here.
  - Production keys issued: _(date)_
  - Next rotation due: _(date + 365 days)_
- **`ENCRYPTION_KEY`:** rotation needs a re-encryption migration. See package 9 (key-id groundwork).
