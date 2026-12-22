import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

// AES-256-GCM for sensitive values at rest (receipt numbers, A-Numbers, dates of birth, files), same
// scheme as Scanvio. Keys are base64-encoded 32-byte values (openssl rand -base64 32), held only as
// server-side environment variables:
//
//   ENCRYPTION_KEY           the key new data is encrypted with.
//   ENCRYPTION_KEY_PREVIOUS  optional, comma-separated older keys. Data encrypted with them can still
//                            be read while `npm run keys:rotate` re-encrypts it with ENCRYPTION_KEY.
//   DIGEST_KEY               optional key for digests (duplicate detection) and signed links.
//                            Defaults to ENCRYPTION_KEY. Set it to the old ENCRYPTION_KEY before a
//                            routine rotation so digests and links don't change. See docs/KEY-ROTATION.md.
//
// New values carry the id of the key that encrypted them ("v2:<kid>:..." for text, "ICT2<kid>..." for
// files), so a key can be replaced without guessing. Values written before key ids existed have no
// id; they're read by trying each configured key, so nothing already stored needs to change.

type Env = Record<string, string | undefined>;
type Key = { id: string; idBytes: Buffer; master: Buffer };

function parseKey(raw: string, name: string): Buffer {
  const buf = Buffer.from(raw.trim(), "base64");
  if (buf.length !== 32) throw new Error(`${name} must be 32 bytes (base64)`);
  return buf;
}

function toKey(master: Buffer): Key {
  const idBytes = createHash("sha256").update("ict/key-id/v1").update(master).digest().subarray(0, 4);
  return { id: idBytes.toString("hex"), idBytes, master };
}

/** The current key and the older ones still accepted for reading. Read on each call (tests change the env). */
export function keyRing(env: Env = process.env): { current: Key; previous: Key[] } {
  const raw = env.ENCRYPTION_KEY;
  if (!raw) throw new Error("ENCRYPTION_KEY is not set");
  const current = toKey(parseKey(raw, "ENCRYPTION_KEY"));
  const previous = (env.ENCRYPTION_KEY_PREVIOUS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => toKey(parseKey(s, "ENCRYPTION_KEY_PREVIOUS")))
    .filter((k) => k.id !== current.id);
  return { current, previous };
}

function digestMaster(env: Env = process.env): Buffer {
  const raw = env.DIGEST_KEY?.trim();
  return raw ? parseKey(raw, "DIGEST_KEY") : keyRing(env).current.master;
}

/** Separate sub-keys per purpose, so the digest key is never the cipher key. */
function subKey(master: Buffer, purpose: string): Buffer {
  return Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), purpose, 32));
}

const TEXT_PURPOSE = "ict/encrypt/v1";
const FILE_PURPOSE = "ict/files/v1";
const TEXT_PREFIX = "v2:";
const FILE_MAGIC = Buffer.from("ICT2", "latin1");

function openText(master: Buffer, body: string): string {
  const [iv, tag, ciphertext] = body.split(".").map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", subKey(master, TEXT_PURPOSE), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

function openBytes(master: Buffer, blob: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", subKey(master, FILE_PURPOSE), blob.subarray(0, 12));
  decipher.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([decipher.update(blob.subarray(28)), decipher.final()]);
}

/** Try each key in turn; the first that authenticates wins. GCM's tag makes a wrong key fail, never mis-decrypt. */
function tryKeys<T>(keys: Key[], open: (k: Key) => T): T {
  let last: unknown = new Error("No key could decrypt this value");
  for (const k of keys) {
    try {
      return open(k);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

// DEMO 9d: receipt numbers encrypted (AES-256-GCM) before they're stored.
export function encrypt(plaintext: string): string {
  const { current } = keyRing();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", subKey(current.master, TEXT_PURPOSE), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${TEXT_PREFIX}${current.id}:${[iv, tag, ciphertext].map((b) => b.toString("base64")).join(".")}`;
}

export function decrypt(token: string): string {
  const { current, previous } = keyRing();
  const all = [current, ...previous];
  if (token.startsWith(TEXT_PREFIX)) {
    const rest = token.slice(TEXT_PREFIX.length);
    const sep = rest.indexOf(":");
    const key = sep > 0 ? all.find((k) => k.id === rest.slice(0, sep)) : undefined;
    if (!key) throw new Error("This value was encrypted with a key that isn't configured (ENCRYPTION_KEY / ENCRYPTION_KEY_PREVIOUS)");
    return openText(key.master, rest.slice(sep + 1));
  }
  // Written before key ids existed.
  return tryKeys(all, (k) => openText(k.master, token));
}

/** True when a stored value is already encrypted with the current key (nothing for `keys:rotate` to do). */
export function isCurrentCiphertext(token: string): boolean {
  return token.startsWith(`${TEXT_PREFIX}${keyRing().current.id}:`);
}

/**
 * Keyed, deterministic digest — lets us find duplicates ("is this receipt
 * already tracked by this account?") without storing or indexing the raw
 * receipt number. Callers should normalize the input first.
 */
export function digest(value: string): string {
  return createHmac("sha256", subKey(digestMaster(), "ict/digest/v1")).update(value).digest("hex");
}

const mac = (master: Buffer, purpose: string, value: string) =>
  createHmac("sha256", subKey(master, purpose)).update(value).digest().subarray(0, 24).toString("base64url");

/** A keyed signature for links that must not be guessable or editable (base64url, 24 bytes). */
export function sign(purpose: string, value: string): string {
  return mac(digestMaster(), purpose, value);
}

/**
 * Checks a signature made by `sign`, in constant time. Also accepts ENCRYPTION_KEY and the previous
 * keys, so links already sent keep working while keys are replaced (until the old key is removed).
 */
export function verifySignature(purpose: string, value: string, given: string): boolean {
  const { current, previous } = keyRing();
  const masters = [digestMaster(), current.master, ...previous.map((k) => k.master)];
  const got = Buffer.from(given);
  let ok = false;
  for (const m of masters) {
    const expected = Buffer.from(mac(m, purpose, value));
    if (expected.length === got.length && timingSafeEqual(expected, got)) ok = true;
  }
  return ok;
}

/** Files at rest: ["ICT2"][4-byte key id][12-byte IV][16-byte tag][ciphertext], AES-256-GCM with its own sub-key. */
export function encryptBytes(data: Buffer): Buffer {
  const { current } = keyRing();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", subKey(current.master, FILE_PURPOSE), iv);
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([FILE_MAGIC, current.idBytes, iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptBytes(blob: Buffer): Buffer {
  const { current, previous } = keyRing();
  const all = [current, ...previous];
  if (blob.length >= 36 && blob.subarray(0, 4).equals(FILE_MAGIC)) {
    const key = all.find((k) => k.idBytes.equals(blob.subarray(4, 8)));
    if (key) {
      try {
        return openBytes(key.master, blob.subarray(8));
      } catch {
        // A file from before key ids that happens to start with these bytes: read it the old way below.
      }
    }
  }
  // Written before key ids existed: [12-byte IV][16-byte tag][ciphertext].
  return tryKeys(all, (k) => openBytes(k.master, blob));
}

/** True when a stored file is already encrypted with the current key. */
export function isCurrentFile(blob: Buffer): boolean {
  return blob.length >= 36 && blob.subarray(0, 4).equals(FILE_MAGIC) && blob.subarray(4, 8).equals(keyRing().current.idBytes);
}
