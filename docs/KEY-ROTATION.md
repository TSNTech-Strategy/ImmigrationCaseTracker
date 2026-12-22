# Replacing the encryption key

Receipt numbers, clients' A-Numbers and dates of birth, uploaded documents and firm logos are encrypted with `ENCRYPTION_KEY` (AES-256-GCM, `src/lib/crypto.ts`). Every value encrypted since key ids were added names the key that encrypted it; older values are read by trying each configured key. Nothing already stored had to change.

Three settings are involved:

| Variable | What it does |
|---|---|
| `ENCRYPTION_KEY` | The key new data is encrypted with. |
| `ENCRYPTION_KEY_PREVIOUS` | Older keys, comma-separated, still accepted for reading. Only needed during a change. |
| `DIGEST_KEY` | Key for digests (finding duplicate receipts, one free trial per email) and signed client links. Empty means `ENCRYPTION_KEY`. |

Generate a key with `openssl rand -base64 32`. Keep keys only in Vercel (Production, marked **Sensitive**) and your local `.env`. Never paste one into chat.

## Routine change (no leak)

1. In Vercel → casepingo → Settings → Environment Variables (Production):
   - `DIGEST_KEY` = the **current** `ENCRYPTION_KEY` value (so digests and links sent to clients don't change),
   - `ENCRYPTION_KEY_PREVIOUS` = the current `ENCRYPTION_KEY` value,
   - `ENCRYPTION_KEY` = the **new** key.
2. Redeploy. New data uses the new key; old data still opens.
3. With the same three values in your local `.env` (plus `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`):
   ```bash
   npm run keys:rotate              # dry run: counts what would change
   npm run keys:rotate -- --apply   # re-encrypts, checking each value reads back first
   npm run keys:rotate              # should now report 0 everywhere, Failed: 0
   ```
4. Remove `ENCRYPTION_KEY_PREVIOUS` in Vercel and redeploy.

## After a leak

Do the routine change, but give `DIGEST_KEY` a **new** key too (not the old one), and run the script with `--rotate-digests`:

```bash
npm run keys:rotate -- --apply --rotate-digests
```

This recomputes receipt digests from the decrypted receipt numbers. Some things can't be recomputed and simply start fresh: the USCIS call and added-case ledgers (daily limits and per-receipt cooldowns reset), and free-trial email fingerprints (someone could get a second trial). Client status and upload links keep working while the old key is in `ENCRYPTION_KEY_PREVIOUS`; once you remove it, links sent before the change stop working, and firms can send new ones from the client's page.
