# Database changes (migrations)

Migrations run on every **production** deploy (`scripts/migrate-on-deploy.mjs`), before the new code goes live. Vercel's **Instant Rollback** puts back the previous *code*, but never the previous *database*. So every migration has to work with the code that's live before it, or a rollback leaves old code on a database it doesn't understand.

## The rule: expand, then contract

1. **Expand** (one deploy): only add. New tables, new nullable columns or columns with a default, new indexes, new enum values. Old code ignores them, so a rollback is safe.
2. **Move the code** (same or next deploy): write to the new shape and read from it. Copy old data across in the migration or a script if needed.
3. **Contract** (a later deploy, once you're sure you won't roll back past step 2): drop or rename the old shape.

Examples:

| Instead of | Do |
|---|---|
| Renaming a column | Add the new column, copy the data, switch the code, drop the old column later |
| Making a column required | Backfill it, deploy code that always writes it, then `SET NOT NULL` later |
| Changing a column's type | Add a new column of the new type, backfill, switch the code, drop the old one later |
| Dropping a table | Stop using it in code first; drop it in a later deploy |

## The safety check

`npm run db:check-migrations` (also run in CI and before every production migration) refuses migrations newer than its baseline that drop, rename, truncate, delete rows, change a column's type or make a column required. A failing check fails the production build, so the live deployment stays as it is and the database isn't touched.

For a deliberate contract step, add this line to that `migration.sql`, with the reason:

```sql
-- migration-safety: reviewed old "nickname" column unused since the 2027-01 release
```

## If a migration goes wrong

1. **Code problem, database fine:** Vercel → Deployments → the previous production deployment → **Instant Rollback**. Safe as long as the migration followed the rule above.
2. **Data problem:** restore from a Supabase backup (Supabase → Database → Backups). With **Point-in-Time Recovery** you can restore to the minute before the deploy; daily backups lose up to a day. Restoring replaces the whole database, so note anything written since.
3. Write a new migration that fixes forward. Never edit or delete a migration that already ran in production.

## Backups (manual setting, outside the code)

Check Supabase → Project Settings → **Add-ons**: daily backups come with paid plans; **Point-in-Time Recovery** is an add-on and is what makes step 2 above precise. The Privacy Policy says deleted data stays in encrypted backups for up to 30 days, so keep the backup window at 30 days or less.
