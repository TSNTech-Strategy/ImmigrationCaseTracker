import { describe, expect, it, vi } from "vitest";
import { alertRecipients, reportRequestError, scrub, sendAlert } from "../alerts";
import { healthAlerts } from "../jobs/health-watch";
import type { EmailMessage } from "../email";

const prod = { VERCEL_ENV: "production", ADMIN_EMAILS: "owner@example.com" };
const mailer = () => {
  const sent: EmailMessage[] = [];
  return { sent, driver: { name: "console" as const, send: async (m: EmailMessage) => void sent.push(m) } };
};
// An in-memory stand-in for the rate-limit table: one alert per key per window.
const fakeDb = () => {
  const seen = new Map<string, number>();
  return {
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const k = `${values[0]}|${(values[1] as Date).toISOString()}`;
      const limit = values[values.length - 1] as number;
      const n = seen.get(k) ?? 0;
      if (n >= limit) return [];
      seen.set(k, n + 1);
      return [{ count: n + 1 }];
    },
  } as never;
};

describe("alerts", () => {
  it("masks customer data", () => {
    const s = scrub("Lookup EAC9999103402 for jane.doe@example.com failed, A-123456789, token abcdefghijklmnopqrstuvwxyz0123456789ABCDEF");
    expect(s).toContain("EAC*******402");
    expect(s).not.toContain("9999103402");
    expect(s).not.toContain("jane.doe");
    expect(s).not.toContain("123456789");
    expect(s).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
  });

  it("sends to ALERT_EMAILS, else ADMIN_EMAILS", () => {
    expect(alertRecipients({ ADMIN_EMAILS: "A@x.com, b@x.com" })).toEqual(["a@x.com", "b@x.com"]);
    expect(alertRecipients({ ADMIN_EMAILS: "a@x.com", ALERT_EMAILS: "ops@x.com" })).toEqual(["ops@x.com"]);
    expect(alertRecipients({})).toEqual([]);
  });

  it("only sends from production", async () => {
    const m = mailer();
    const r = await sendAlert({ source: "test", title: "Boom" }, { env: { ...prod, VERCEL_ENV: "preview" }, mailer: m.driver, db: fakeDb() });
    expect(r).toEqual({ sent: false, reason: "not_production" });
    expect(m.sent).toHaveLength(0);
  });

  it("emails once per kind of problem per hour", async () => {
    const m = mailer();
    const db = fakeDb();
    const now = new Date("2026-12-22T10:00:00Z");
    const a = { source: "test", title: "Database down", key: "health:database:down" };
    expect((await sendAlert(a, { env: prod, mailer: m.driver, db, now })).sent).toBe(true);
    expect((await sendAlert(a, { env: prod, mailer: m.driver, db, now: new Date("2026-12-22T10:30:00Z") })).reason).toBe("throttled");
    expect((await sendAlert(a, { env: prod, mailer: m.driver, db, now: new Date("2026-12-22T11:00:00Z") })).sent).toBe(true);
    expect(m.sent).toHaveLength(2);
    expect(m.sent[0]!.to).toBe("owner@example.com");
    expect(m.sent[0]!.subject).toBe("[CasePingo alert] Database down");
  });

  it("posts to a webhook when one is set", async () => {
    const fetchImpl = vi.fn(async () => new Response("ok"));
    const r = await sendAlert({ source: "test", title: "Hook" }, { env: { VERCEL_ENV: "production", ALERT_WEBHOOK_URL: "https://hooks.example.com/x" }, mailer: null, db: fakeDb(), fetchImpl: fetchImpl as never });
    expect(r.sent).toBe(true);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("never throws, even when delivery fails", async () => {
    const failing = { name: "console" as const, send: async () => Promise.reject(new Error("smtp down")) };
    await expect(sendAlert({ source: "test", title: "x" }, { env: prod, mailer: failing, db: fakeDb() })).resolves.toEqual({ sent: false, reason: "failed" });
  });

  it("reports server errors by route pattern, never the opened link", async () => {
    const m = mailer();
    await reportRequestError(new Error("kaboom"), { method: "GET" }, { routePath: "/status/[token]", routeType: "render" }, { env: prod, mailer: m.driver, db: fakeDb() });
    expect(m.sent[0]!.subject).toBe("[CasePingo alert] Server error on /status/[token]");
    expect(m.sent[0]!.body).toContain("kaboom");
  });
});

describe("health watch", () => {
  const status = (components: { key: string; level: "operational" | "degraded" | "down" | "not_configured" }[]) => ({
    checkedAt: new Date(),
    overall: "operational" as const,
    components: components.map((c) => ({ ...c, name: c.key, detail: `${c.key} detail` })),
  });
  it("alerts on anything down and on late scheduled checks, not on slow USCIS answers", () => {
    const alerts = healthAlerts(
      status([
        { key: "website", level: "operational" },
        { key: "database", level: "down" },
        { key: "uscis", level: "degraded" },
        { key: "jobs", level: "degraded" },
        { key: "email", level: "not_configured" },
      ]),
    );
    expect(alerts.map((a) => a.key)).toEqual(["health:database:down", "health:jobs:degraded"]);
  });
});
