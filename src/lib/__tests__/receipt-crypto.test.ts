import { createCipheriv, hkdfSync, randomBytes } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { isValidReceiptNumber, maskReceiptNumber, normalizeReceiptNumber } from "../receipt";
import { decrypt, decryptBytes, digest, encrypt, encryptBytes, isCurrentCiphertext, isCurrentFile, sign, verifySignature } from "../crypto";

describe("receipt numbers", () => {
  it("normalizes pasted input", () => {
    expect(normalizeReceiptNumber(" eac-999 9103402 ")).toBe("EAC9999103402");
  });
  it("validates 3 letters + 10 digits", () => {
    expect(isValidReceiptNumber("EAC9999103402")).toBe(true);
    expect(isValidReceiptNumber("IOE0912345678")).toBe(true);
    expect(isValidReceiptNumber("EAC999910340")).toBe(false);
    expect(isValidReceiptNumber("E1C9999103402")).toBe(false);
    expect(isValidReceiptNumber("INVALID")).toBe(false);
  });
  it("masks for logs", () => {
    expect(maskReceiptNumber("EAC9999103402")).toBe("EAC*******402");
  });
});

describe("crypto", () => {
  beforeAll(() => {
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });
  it("round-trips and uses a fresh IV each time", () => {
    const a = encrypt("EAC9999103402");
    expect(a).not.toBe(encrypt("EAC9999103402"));
    expect(decrypt(a)).toBe("EAC9999103402");
  });
  it("detects tampering", () => {
    const [iv, tag, ct] = encrypt("EAC9999103402").split(".");
    const flipped = Buffer.from(ct, "base64");
    flipped[0] ^= 1;
    expect(() => decrypt([iv, tag, flipped.toString("base64")].join("."))).toThrow();
  });
  it("digest is deterministic, keyed and not the plaintext", () => {
    expect(digest("EAC9999103402")).toBe(digest("EAC9999103402"));
    expect(digest("EAC9999103402")).not.toContain("9999103402");
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 8).toString("base64");
    const other = digest("EAC9999103402");
    process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    expect(other).not.toBe(digest("EAC9999103402"));
  });
});

describe("key rotation", () => {
  const A = Buffer.alloc(32, 11).toString("base64");
  const B = Buffer.alloc(32, 12).toString("base64");
  const saved = { ...process.env };
  const use = (env: { ENCRYPTION_KEY: string; ENCRYPTION_KEY_PREVIOUS?: string; DIGEST_KEY?: string }) => {
    process.env.ENCRYPTION_KEY = env.ENCRYPTION_KEY;
    if (env.ENCRYPTION_KEY_PREVIOUS === undefined) delete process.env.ENCRYPTION_KEY_PREVIOUS;
    else process.env.ENCRYPTION_KEY_PREVIOUS = env.ENCRYPTION_KEY_PREVIOUS;
    if (env.DIGEST_KEY === undefined) delete process.env.DIGEST_KEY;
    else process.env.DIGEST_KEY = env.DIGEST_KEY;
  };
  afterEach(() => {
    for (const k of ["ENCRYPTION_KEY", "ENCRYPTION_KEY_PREVIOUS", "DIGEST_KEY"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  // The format used before key ids: iv.tag.ciphertext (base64), and [iv][tag][ciphertext] for files.
  const subKey = (key: string, purpose: string) => Buffer.from(hkdfSync("sha256", Buffer.from(key, "base64"), Buffer.alloc(0), purpose, 32));
  const legacyText = (key: string, plain: string) => {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", subKey(key, "ict/encrypt/v1"), iv);
    const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
    return [iv, c.getAuthTag(), ct].map((b) => b.toString("base64")).join(".");
  };
  const legacyFile = (key: string, data: Buffer) => {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", subKey(key, "ict/files/v1"), iv);
    const ct = Buffer.concat([c.update(data), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]);
  };

  it("still reads values stored before key ids existed", () => {
    use({ ENCRYPTION_KEY: A });
    expect(decrypt(legacyText(A, "EAC9999103402"))).toBe("EAC9999103402");
    expect(decryptBytes(legacyFile(A, Buffer.from("file body"))).toString()).toBe("file body");
    expect(isCurrentCiphertext(legacyText(A, "x"))).toBe(false);
    expect(isCurrentFile(legacyFile(A, Buffer.from("x")))).toBe(false);
  });

  it("new values name their key and are current", () => {
    use({ ENCRYPTION_KEY: A });
    const t = encrypt("EAC9999103402");
    expect(t.startsWith("v2:")).toBe(true);
    expect(isCurrentCiphertext(t)).toBe(true);
    expect(isCurrentFile(encryptBytes(Buffer.from("x")))).toBe(true);
  });

  it("reads old-key data after a rotation, and refuses data from a key that's gone", () => {
    use({ ENCRYPTION_KEY: A });
    const oldNew = encrypt("EAC9999103402");
    const oldLegacy = legacyText(A, "IOE0912345678");
    const oldFile = encryptBytes(Buffer.from("scan"));
    const oldLegacyFile = legacyFile(A, Buffer.from("old scan"));

    use({ ENCRYPTION_KEY: B, ENCRYPTION_KEY_PREVIOUS: A });
    expect(decrypt(oldNew)).toBe("EAC9999103402");
    expect(decrypt(oldLegacy)).toBe("IOE0912345678");
    expect(decryptBytes(oldFile).toString()).toBe("scan");
    expect(decryptBytes(oldLegacyFile).toString()).toBe("old scan");
    expect(isCurrentCiphertext(oldNew)).toBe(false);
    expect(isCurrentCiphertext(encrypt("EAC9999103402"))).toBe(true);
    expect(isCurrentFile(oldFile)).toBe(false);

    use({ ENCRYPTION_KEY: B });
    expect(() => decrypt(oldNew)).toThrow();
    expect(() => decrypt(oldLegacy)).toThrow();
    expect(() => decryptBytes(oldFile)).toThrow();
  });

  it("keeps digests and signed links when DIGEST_KEY holds the old key", () => {
    use({ ENCRYPTION_KEY: A });
    const d = digest("receipt:EAC9999103402");
    const s = sign("ict/client-portal/v1", "abc.1");
    use({ ENCRYPTION_KEY: B, ENCRYPTION_KEY_PREVIOUS: A, DIGEST_KEY: A });
    expect(digest("receipt:EAC9999103402")).toBe(d);
    expect(sign("ict/client-portal/v1", "abc.1")).toBe(s);
  });

  it("accepts links signed with a previous key until that key is removed", () => {
    use({ ENCRYPTION_KEY: A });
    const s = sign("ict/doc-request/v1", "req.2");
    use({ ENCRYPTION_KEY: B, ENCRYPTION_KEY_PREVIOUS: A });
    expect(verifySignature("ict/doc-request/v1", "req.2", s)).toBe(true);
    expect(verifySignature("ict/doc-request/v1", "req.3", s)).toBe(false);
    use({ ENCRYPTION_KEY: B });
    expect(verifySignature("ict/doc-request/v1", "req.2", s)).toBe(false);
  });
});
