/**
 * Re-encrypt everything stored with an older key, after ENCRYPTION_KEY was replaced.
 * Follow docs/KEY-ROTATION.md; in short:
 *
 *   1. Set DIGEST_KEY to the old ENCRYPTION_KEY (keeps digests and sent links working),
 *      ENCRYPTION_KEY to the new key and ENCRYPTION_KEY_PREVIOUS to the old one. Deploy.
 *   2. npm run keys:rotate              (a dry run: counts what would change)
 *      npm run keys:rotate -- --apply   (re-encrypts)
 *   3. Remove ENCRYPTION_KEY_PREVIOUS once a dry run reports nothing left to do.
 *
 * Add --rotate-digests only when DIGEST_KEY itself was replaced (for example after a leak): it
 * recomputes receipt digests from the decrypted receipt numbers.
 *
 * Safe to re-run: values already on the current key are skipped. Needs DATABASE_URL and the keys
 * in .env, plus NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY for files (or FILE_STORE_DIR locally).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join, normalize } from "node:path";
import { PrismaClient } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";
import { decrypt, decryptBytes, encrypt, encryptBytes, isCurrentCiphertext, isCurrentFile, keyRing } from "../src/lib/crypto";
import { receiptDigestOf } from "../src/lib/cases/receipt-store";

const BUCKET = "firm-documents"; // same as src/lib/storage/file-store.ts
const BATCH = 200;
const apply = process.argv.includes("--apply");
const rotateDigests = process.argv.includes("--rotate-digests");
const prisma = new PrismaClient();

type Store = { get(key: string): Promise<Buffer>; put(key: string, data: Buffer): Promise<void> };

function fileStore(): Store | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const secret = process.env.SUPABASE_SECRET_KEY?.trim();
  if (url && secret && !/localhost|127\.0\.0\.1/.test(url)) {
    const bucket = createClient(url, secret, { auth: { persistSession: false } }).storage.from(BUCKET);
    return {
      async get(key) {
        const { data, error } = await bucket.download(key);
        if (error || !data) throw new Error(`download ${key}: ${error?.message ?? "missing"}`);
        return Buffer.from(await data.arrayBuffer());
      },
      async put(key, data) {
        const { error } = await bucket.upload(key, data, { contentType: "application/octet-stream", upsert: true });
        if (error) throw new Error(`upload ${key}: ${error.message}`);
      },
    };
  }
  const dir = process.env.FILE_STORE_DIR?.trim();
  if (dir) {
    const path = (key: string) => {
      const p = normalize(join(dir, key));
      if (!p.startsWith(normalize(dir))) throw new Error("Bad file key");
      return p;
    };
    return { get: (key) => readFile(path(key)), put: (key, data) => writeFile(path(key), data) };
  }
  return null;
}

/** Re-encrypt one text value, or null when it's already on the current key. Checks the result reads back. */
function reencrypt(value: string): string | null {
  if (isCurrentCiphertext(value)) return null;
  const plain = decrypt(value);
  const next = encrypt(plain);
  if (decrypt(next) !== plain) throw new Error("Re-encrypted value didn't read back");
  return next;
}

async function main() {
  const { current, previous } = keyRing();
  console.log(`${apply ? "Re-encrypting" : "Dry run (add --apply to write)"} with key ${current.id}; previous keys: ${previous.map((k) => k.id).join(", ") || "none"}.`);
  if (rotateDigests && !process.env.DIGEST_KEY?.trim()) {
    throw new Error("--rotate-digests needs DIGEST_KEY set to the new digest key (see docs/KEY-ROTATION.md).");
  }
  const counts = { receipts: 0, digests: 0, consentDigests: 0, clientFields: 0, documents: 0, logos: 0, failed: 0 };

  // Receipt numbers (and, with --rotate-digests, their digests).
  for (let cursor: string | undefined; ; ) {
    const rows = await prisma.trackedCase.findMany({
      take: BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: "asc" },
      select: { id: true, receiptEncrypted: true, receiptDigest: true },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1]!.id;
    for (const r of rows) {
      try {
        const data: { receiptEncrypted?: string; receiptDigest?: string } = {};
        const next = reencrypt(r.receiptEncrypted);
        if (next) data.receiptEncrypted = next;
        if (rotateDigests) {
          const d = receiptDigestOf(decrypt(r.receiptEncrypted));
          if (d !== r.receiptDigest) {
            data.receiptDigest = d;
            counts.digests++;
            if (apply) {
              const consents = await prisma.caseConsent.updateMany({ where: { caseId: r.id }, data: { receiptDigest: d } });
              counts.consentDigests += consents.count;
            }
          }
        }
        if (data.receiptEncrypted) counts.receipts++;
        if (apply && Object.keys(data).length) await prisma.trackedCase.update({ where: { id: r.id }, data });
      } catch (err) {
        counts.failed++;
        console.error(`case ${r.id}: ${(err as Error).message}`);
      }
    }
  }

  // Clients' A-Numbers and dates of birth.
  for (let cursor: string | undefined; ; ) {
    const rows = await prisma.client.findMany({
      take: BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      orderBy: { id: "asc" },
      where: { OR: [{ aNumberEnc: { not: null } }, { dateOfBirthEnc: { not: null } }] },
      select: { id: true, aNumberEnc: true, dateOfBirthEnc: true },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1]!.id;
    for (const r of rows) {
      try {
        const data: { aNumberEnc?: string; dateOfBirthEnc?: string } = {};
        const a = r.aNumberEnc ? reencrypt(r.aNumberEnc) : null;
        const b = r.dateOfBirthEnc ? reencrypt(r.dateOfBirthEnc) : null;
        if (a) data.aNumberEnc = a;
        if (b) data.dateOfBirthEnc = b;
        counts.clientFields += Object.keys(data).length;
        if (apply && Object.keys(data).length) await prisma.client.update({ where: { id: r.id }, data });
      } catch (err) {
        counts.failed++;
        console.error(`client ${r.id}: ${(err as Error).message}`);
      }
    }
  }

  // Files: documents and firm logos.
  const store = fileStore();
  if (!store) {
    console.log("No file store configured (NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SECRET_KEY, or FILE_STORE_DIR): files skipped.");
  } else {
    const rewrite = async (key: string, what: "documents" | "logos") => {
      try {
        const blob = await store.get(key);
        if (isCurrentFile(blob)) return;
        const plain = decryptBytes(blob);
        const next = encryptBytes(plain);
        if (!decryptBytes(next).equals(plain)) throw new Error("re-encrypted file didn't read back");
        counts[what]++;
        if (apply) await store.put(key, next);
      } catch (err) {
        counts.failed++;
        console.error(`${what} ${key}: ${(err as Error).message}`);
      }
    };
    for (let cursor: string | undefined; ; ) {
      const rows = await prisma.firmDocument.findMany({
        take: BATCH,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        orderBy: { id: "asc" },
        select: { id: true, storageKey: true },
      });
      if (rows.length === 0) break;
      cursor = rows[rows.length - 1]!.id;
      for (const r of rows) await rewrite(r.storageKey, "documents");
    }
    const firms = await prisma.firm.findMany({ where: { logoKey: { not: null } }, select: { logoKey: true } });
    for (const f of firms) await rewrite(f.logoKey!, "logos");
  }

  console.log(
    `${apply ? "Updated" : "Would update"}: ${counts.receipts} receipt numbers, ${counts.clientFields} client fields, ${counts.documents} documents, ${counts.logos} logos` +
      (rotateDigests ? `, ${counts.digests} receipt digests${apply ? ` (${counts.consentDigests} consent records)` : ""}` : "") +
      `. Failed: ${counts.failed}.`,
  );
  if (counts.failed > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
