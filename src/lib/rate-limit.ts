import type { PrismaClient } from "@prisma/client";
import { createHmac } from "node:crypto";

/**
 * Fixed-window counters in Postgres: no extra service, shared by every server. Used for the public
 * pages anyone with a link can open (client status pages, document upload links) and to throttle
 * operator alerts. IP addresses are never stored: keys hold a keyed hash that changes every day.
 * The daily retention job deletes counters older than a day (src/lib/jobs/retention.ts).
 *
 * A database error never blocks a visitor ("fail open"): the limit is a guard against floods, not
 * an access control. Signed links are the access control.
 */

type Db = Pick<PrismaClient, "$queryRaw" | "rateLimitBucket">;

export type Limit = { limit: number; windowSeconds: number };
export type RateResult = { ok: boolean; count: number; retryAfterSeconds: number };

/** Limits per visitor (IP address). Generous for a client on a phone, low for a script. */
export const LIMITS = {
  /** Opening a client status page. */
  statusPage: { limit: 60, windowSeconds: 600 },
  /** Downloading a file shared on a status page. */
  statusFile: { limit: 60, windowSeconds: 600 },
  /** Opening a document upload page. */
  uploadPage: { limit: 60, windowSeconds: 600 },
  /** Uploading a file through an upload link. */
  upload: { limit: 30, windowSeconds: 600 },
} as const satisfies Record<string, Limit>;

export function windowStart(now: Date, windowSeconds: number): Date {
  const ms = windowSeconds * 1000;
  return new Date(Math.floor(now.getTime() / ms) * ms);
}

/** Count one request under `key`; ok is false once the window already holds `limit` requests. Atomic. */
export async function hit(db: Db, key: string, { limit, windowSeconds }: Limit, now = new Date()): Promise<RateResult> {
  const start = windowStart(now, windowSeconds);
  const retryAfterSeconds = Math.max(1, Math.ceil((start.getTime() + windowSeconds * 1000 - now.getTime()) / 1000));
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "RateLimitBucket" ("key", "windowStart", "count", "updatedAt")
    VALUES (${key}, ${start}, 1, ${now})
    ON CONFLICT ("key", "windowStart") DO UPDATE SET "count" = "RateLimitBucket"."count" + 1, "updatedAt" = ${now}
    WHERE "RateLimitBucket"."count" < ${limit}
    RETURNING "count"`;
  if (rows.length === 0) return { ok: false, count: limit, retryAfterSeconds };
  return { ok: true, count: Number(rows[0]!.count), retryAfterSeconds };
}

/** The visitor's IP address as Vercel reports it (x-real-ip, else the first x-forwarded-for hop). */
export function clientIp(headers: Pick<Headers, "get">): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/** A key for one visitor and purpose. The hash's key changes daily and isn't stored, so the IP can't be recovered. */
export function visitorKey(purpose: keyof typeof LIMITS, ip: string, now = new Date(), secret = process.env.ENCRYPTION_KEY ?? "") {
  const day = now.toISOString().slice(0, 10);
  const h = createHmac("sha256", `ict/rate-limit/${secret}/${day}`).update(ip).digest("base64url").slice(0, 22);
  return `${purpose}:${h}`;
}

/** Check a visitor's limit for a purpose. Never throws: on a database error the request is allowed. */
export async function limitVisitor(db: Db, purpose: keyof typeof LIMITS, headers: Pick<Headers, "get">, now = new Date()): Promise<RateResult> {
  try {
    return await hit(db, visitorKey(purpose, clientIp(headers), now), LIMITS[purpose], now);
  } catch (err) {
    console.error(`[rate-limit] ${purpose}: ${(err as Error)?.message}`);
    return { ok: true, count: 0, retryAfterSeconds: 0 };
  }
}
