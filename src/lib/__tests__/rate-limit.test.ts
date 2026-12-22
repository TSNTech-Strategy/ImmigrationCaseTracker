import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { clientIp, hit, limitVisitor, visitorKey, windowStart } from "../rate-limit";

describe("rate limit helpers", () => {
  it("aligns windows", () => {
    expect(windowStart(new Date("2026-12-22T10:07:31Z"), 600).toISOString()).toBe("2026-12-22T10:00:00.000Z");
    expect(windowStart(new Date("2026-12-22T10:10:00Z"), 600).toISOString()).toBe("2026-12-22T10:10:00.000Z");
  });
  it("reads the visitor's IP the way Vercel reports it", () => {
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("203.0.113.9");
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1");
    expect(clientIp(new Headers())).toBe("unknown");
  });
  it("never stores the IP address, and the key changes daily", () => {
    const day1 = new Date("2026-12-22T10:00:00Z");
    const day2 = new Date("2026-12-23T10:00:00Z");
    const k = visitorKey("statusPage", "203.0.113.9", day1, "secret");
    expect(k.startsWith("statusPage:")).toBe(true);
    expect(k).not.toContain("203.0.113");
    expect(k).toBe(visitorKey("statusPage", "203.0.113.9", day1, "secret"));
    expect(k).not.toBe(visitorKey("statusPage", "203.0.113.9", day2, "secret"));
    expect(k).not.toBe(visitorKey("statusPage", "203.0.113.10", day1, "secret"));
  });
  it("lets the request through when the database is unavailable", async () => {
    const broken = { $queryRaw: () => Promise.reject(new Error("db down")) } as never;
    const r = await limitVisitor(broken, "upload", new Headers({ "x-real-ip": "203.0.113.9" }));
    expect(r.ok).toBe(true);
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("rate limit counters (database)", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const key = `test:${randomUUID()}`;
  afterAll(async () => {
    await db.rateLimitBucket.deleteMany({ where: { key } });
    await db.$disconnect();
  });

  it("allows up to the limit per window, then refuses until the next window", async () => {
    const t = new Date("2045-01-01T10:01:00Z");
    const limit = { limit: 3, windowSeconds: 600 };
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await hit(db, key, limit, t));
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false, false]);
    expect(results[3]!.retryAfterSeconds).toBe(540);
    expect((await hit(db, key, limit, new Date("2045-01-01T10:10:00Z"))).ok).toBe(true);
  });

  it("counts parallel requests exactly", async () => {
    const k = `${key}-parallel`;
    const t = new Date("2045-01-02T10:00:00Z");
    const results = await Promise.all(Array.from({ length: 10 }, () => hit(db, k, { limit: 4, windowSeconds: 600 }, t)));
    expect(results.filter((r) => r.ok)).toHaveLength(4);
    await db.rateLimitBucket.deleteMany({ where: { key: k } });
  });
});
