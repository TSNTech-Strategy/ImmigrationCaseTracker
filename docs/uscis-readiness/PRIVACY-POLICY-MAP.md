# Privacy policy and Terms against the USCIS affidavit review

This document maps each item USCIS checks on the business website and its policies to where CasePingo meets it. The list was read on 2026-12-10 from https://developer.uscis.gov/get-started/production-access/affidavit.

- **Policies:** `/privacy` (`src/app/(public)/privacy/page.tsx`), `/terms` (`src/app/(public)/terms/page.tsx`) and `/dpa`.
- **Policy version:** `2026-12-10` (`SITE.legalVersion`). Every signed-in user is asked to accept it, with the plain-language summary in `SITE.legalChanges`.

> **Draft for lawyer review.** This is a working map, not legal advice. Have a lawyer review the policies before the affidavit is signed.

## Readability (desktop and mobile)

| USCIS check | Status | Where / evidence |
|---|---|---|
| Reading grade 12 or below | Meets | Flesch-Kincaid estimates (2026-12-10): Privacy ≈ 7.0, Terms ≈ 6.9, DPA ≈ 9.7 |
| No obvious typographical errors | To check | Proofread by a person before the review |
| Contrast at least 4.5:1 | Meets | Body text on the background is about 16:1; muted text is 5.4–6.1:1 |
| Text 14px or larger | Meets on the legal pages | Body text is 16px and "Last updated" is 14px. Small text elsewhere is package 10. |
| No long unbroken paragraphs, no ALL-CAPS paragraphs, no run-on sentences, no narrow columns | Meets | Short sections with headings and lists. The longest sentence was split on 2026-12-10. |

## Data retention and deletion

| USCIS check | Where in the Privacy Policy |
|---|---|
| Easy way to request permanent deletion | "Deleting your data and closing your account": Settings → Delete account (web and app), or email |
| How soon deletion happens | Immediately in the app or on the website. Within 30 days by email. Backups are overwritten within 30 days. |
| CCPA, if applicable | "California residents": the rights to know, access, correct, delete and not be sold; sensitive personal information; authorized agents; how to ask for a decision to be looked at again |

## Privacy and data practices

| USCIS check | Where in the Privacy Policy |
|---|---|
| Specific types of data collected | "What we collect": account, cases, USCIS status, checklists, firm clients, choices and agreements, billing, push token, cookies, operational records. Also what isn't collected (location, health, financial accounts, contacts, biometrics). |
| How data is used, including de-identified data | "How we use it", including Case Insights (opt-in, anonymous totals) |
| Entities data is shared with, and how they use it | "Who we share it with": USCIS and every subprocessor, generated from `src/lib/legal/subprocessors.ts`, with what each one receives. Also the `/subprocessors` page. |
| No data is sold | "We do not sell, rent or trade personal information … including de-identified, anonymized or pseudonymized data" |
| Data-sharing choices, risks, benefits, limits | "Your choices about sharing" |
| Impact of sharing on others | "Sharing a case with others": cases can concern family members |
| Third parties may not use or disclose data without active consent | "No third party may use or disclose your information, including de-identified, anonymized or pseudonymized data, for any other purpose without your active consent" |
| Third parties bound by the policy | "Every provider is bound by a written contract to protect your information as this policy requires" |
| Breach notification and instructions | "Data breaches" |
| Retention, including dormant accounts | "How long we keep it", with the dormant-account rule. The periods are enforced by `src/lib/jobs/retention.ts`. |
| Instructions to permanently delete | "Deleting your data and closing your account" |
| Transfer of ownership, or the company closing | "Changes of ownership": the new owner must follow this policy; notice before the transfer; deletion before it; everything deleted if the company closes |
| How to close an account | "Deleting your data and closing your account" |
| Notify users of changes in ownership | "Changes of ownership": "We will notify you before the transfer" |
| Active consent to policy changes | "Changes to this policy"; enforced in code: `/legal/accept` on the web and the prompt in the app, recorded in `LegalAcceptance` |
| How active consent is obtained, with plain-language summaries | "Changes to this policy"; the summary is in `SITE.legalChanges`, shown on `/legal/accept` and in the app |

## Other affidavit items (owner)

| Item | Status |
|---|---|
| Legal entity name in the policies | Meets: "operated by TSN TECH & STRATEGY NETWORK LLC" (`SITE.company`) on Privacy, Terms and DPA, and in every email footer |
| Trade name "CasePingo": proof of DBA registration | **Owner (B1)** |
| Primary contact can legally bind the company and attends the demo | **Owner (B2)** |
| DHS Terms of Use accepted | **Owner (B3)** |
| Company postal address in email footers (CAN-SPAM, promotional emails) | **Owner:** set `COMPANY_POSTAL_ADDRESS` in Vercel. Needed before trials start at go-live. |
