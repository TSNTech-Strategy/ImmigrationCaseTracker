import type { PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import type { EmailDriver } from "@/lib/email";
import { hit } from "@/lib/rate-limit";

/**
 * Operator alerts: an email (and optionally a chat webhook) when something breaks in production,
 * so problems don't sit unnoticed in the logs. Sources: server errors (src/instrumentation.ts),
 * background jobs that failed after all retries, and the health watch (a component down).
 *
 * - Recipients: ALERT_EMAILS, else ADMIN_EMAILS (comma-separated). ALERT_WEBHOOK_URL is optional
 *   (Slack- or Discord-style incoming webhook).
 * - Only production sends (VERCEL_ENV=production); elsewhere alerts go to the log only.
 * - At most one alert per kind of problem per hour, so an outage doesn't flood the inbox.
 * - Never carries customer data: receipt numbers and email addresses are masked, and request paths
 *   are route patterns (/status/[token]), never the link that was opened.
 * - Never throws: alerting must not break the request or job that reported the problem.
 */

type Env = Record<string, string | undefined>;
type Db = Pick<PrismaClient, "$queryRaw" | "rateLimitBucket">;

export type Alert = {
  /** Where it came from, e.g. "server error", "background job", "health watch". */
  source: string;
  /** One line, e.g. "Background job failed: check-case". */
  title: string;
  /** More detail (the error message). Masked before sending. */
  detail?: string | null;
  /** Alerts with the same key are sent at most once an hour. Defaults to source + title. */
  key?: string;
};

export type AlertDeps = {
  db?: Db | null;
  mailer?: EmailDriver | null;
  env?: Env;
  now?: Date;
  fetchImpl?: typeof fetch;
};

export type AlertOutcome = { sent: boolean; reason?: "not_production" | "no_recipients" | "throttled" | "failed" };

export const ALERT_WINDOW_SECONDS = 3600;

/** Remove anything that could identify a customer: receipt and A-Numbers, email addresses, long tokens. */
export function scrub(text: string | null | undefined, max = 600): string {
  if (!text) return "";
  const out = text
    .replace(/\b([A-Z]{3})\d{7}(\d{3})\b/gi, "$1*******$2")
    .replace(/\bA-?\d{8,9}\b/gi, "A-*********")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/[A-Za-z0-9_-]{32,}(\.[A-Za-z0-9_-]{16,})?/g, "[token]");
  return out.length > max ? `${out.slice(0, max)}…` : out;
}

export function alertRecipients(env: Env = process.env): string[] {
  const raw = env.ALERT_EMAILS?.trim() || env.ADMIN_EMAILS || "";
  return [...new Set(raw.split(",").map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@")))];
}

const throttleKey = (a: Alert) => `alert:${createHash("sha256").update(a.key ?? `${a.source}|${a.title}`).digest("base64url").slice(0, 22)}`;

// Fallback throttle for when the database itself is what's failing.
const recent = new Map<string, number>();

async function allowed(db: Db | null | undefined, key: string, now: Date): Promise<boolean> {
  if (db) {
    try {
      return (await hit(db, key, { limit: 1, windowSeconds: ALERT_WINDOW_SECONDS }, now)).ok;
    } catch {
      // fall through to the in-memory throttle
    }
  }
  const last = recent.get(key);
  if (last !== undefined && now.getTime() - last < ALERT_WINDOW_SECONDS * 1000) return false;
  recent.set(key, now.getTime());
  return true;
}

export async function sendAlert(alert: Alert, deps: AlertDeps = {}): Promise<AlertOutcome> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? new Date();
  const title = scrub(alert.title, 160);
  const detail = scrub(alert.detail);
  console.error(JSON.stringify({ alert: { source: alert.source, title, detail, at: now.toISOString() } }));
  try {
    if (env.VERCEL_ENV !== "production") return { sent: false, reason: "not_production" };
    const to = alertRecipients(env);
    const webhook = env.ALERT_WEBHOOK_URL?.trim();
    if (to.length === 0 && !webhook) return { sent: false, reason: "no_recipients" };

    const db = deps.db === undefined ? (await import("@/lib/db")).prisma : deps.db;
    if (!(await allowed(db, throttleKey(alert), now))) return { sent: false, reason: "throttled" };

    const site = env.NEXT_PUBLIC_SITE_URL || "CasePingo";
    const body = [
      title,
      "",
      `Source: ${alert.source}`,
      `When: ${now.toISOString()}`,
      `Site: ${site}`,
      detail ? `\nDetails:\n${detail}` : "",
      "",
      "Look at the Vercel logs (and Inngest runs for background jobs) for the full error. More alerts of this kind are held back for an hour.",
    ].join("\n");

    const mailer = deps.mailer === undefined ? (await import("@/lib/email")).getEmailDriver() : deps.mailer;
    const sends: Promise<unknown>[] = [];
    if (mailer) for (const addr of to) sends.push(mailer.send({ to: addr, subject: `[CasePingo alert] ${title}`, body }));
    if (webhook) {
      const f = deps.fetchImpl ?? fetch;
      sends.push(
        f(webhook, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: `${title}\n${detail}`.trim(), content: `${title}\n${detail}`.trim().slice(0, 1900) }),
          signal: AbortSignal.timeout(5000),
        }),
      );
    }
    const results = await Promise.allSettled(sends);
    const ok = results.some((r) => r.status === "fulfilled");
    for (const r of results) if (r.status === "rejected") console.error(`[alerts] delivery failed: ${scrub(String((r.reason as Error)?.message ?? r.reason))}`);
    return ok ? { sent: true } : { sent: false, reason: "failed" };
  } catch (err) {
    console.error(`[alerts] ${scrub((err as Error)?.message)}`);
    return { sent: false, reason: "failed" };
  }
}

/** For src/instrumentation.ts: a server error in a page, route handler, server action or the proxy. */
export async function reportRequestError(
  err: unknown,
  request: { method: string },
  context: { routePath: string; routeType: string },
  deps?: AlertDeps,
): Promise<AlertOutcome> {
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : null;
  const route = context.routePath || "unknown route";
  return sendAlert(
    {
      source: "server error",
      title: `Server error on ${route}`,
      detail: [`${request.method} ${route} (${context.routeType})`, message, digest ? `Digest: ${digest}` : ""].filter(Boolean).join("\n"),
      key: `request:${route}:${err instanceof Error ? err.name : "error"}`,
    },
    deps,
  );
}
