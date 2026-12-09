/**
 * Package 2 of the USCIS readiness plan: while production access is pending (USCIS_ENV is not
 * "production"), CasePingo says so, starts no trials and sells nothing; at go-live the deferred
 * trials start by themselves.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { isUscisLive, PENDING_STATEMENT } from "../launch";
import { createTrialService } from "@/lib/billing/trial";
import { firmChecksAllowed, firmChecksAllowedWhere } from "@/lib/billing/entitlements";
import { createFirmService, findFirmContext } from "@/lib/firms/service";
import type { EmailDriver } from "@/lib/email";

describe("launch mode", () => {
  it("is live only with USCIS_ENV=production, and uses the required wording until then", () => {
    expect(isUscisLive({})).toBe(false);
    expect(isUscisLive({ USCIS_ENV: "sandbox" })).toBe(false);
    expect(isUscisLive({ USCIS_ENV: "production" })).toBe(true);
    expect(PENDING_STATEMENT).toBe(
      "CasePingo is designed to integrate with the official USCIS Case Status API. Live API integration is pending USCIS production access approval.",
    );
  });
  it("keeps a firm in its test period (checks allowed, no trial clock) until go-live", () => {
    const now = new Date("2027-01-10T12:00:00Z");
    const firm = { plan: null, trialEndsAt: null, status: "ACTIVE" as const };
    expect(firmChecksAllowed(firm, now, {})).toBe(true);
    expect(firmChecksAllowed(firm, now, { USCIS_ENV: "production" })).toBe(false);
    expect(firmChecksAllowed({ ...firm, status: "SUSPENDED" as const }, now, {})).toBe(false);
    expect(firmChecksAllowedWhere(now, {}).OR).toContainEqual({ plan: null, trialEndsAt: null });
    expect(firmChecksAllowedWhere(now, { USCIS_ENV: "production" }).OR).not.toContainEqual({ plan: null, trialEndsAt: null });
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("trials around go-live", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const users: string[] = [];
  const saved = process.env.USCIS_ENV;
  const mkUser = async () => {
    const u = await db.user.create({ data: { id: randomUUID(), email: `launch-${randomUUID()}@test.dev` } });
    users.push(u.id);
    return u;
  };
  afterEach(() => {
    if (saved === undefined) delete process.env.USCIS_ENV;
    else process.env.USCIS_ENV = saved;
  });
  afterAll(async () => {
    await db.firm.deleteMany({ where: { memberships: { some: { userId: { in: users } } } } });
    await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  });

  it("starts no Premium trial while access is pending, then gives it once at go-live", async () => {
    const u = await mkUser();
    const pending = createTrialService({ db, env: {} });
    expect(await pending.grantNewAccountTrial(u.id, u.email)).toEqual({ granted: false });
    expect(await db.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ plan: "FREE", trialEndsAt: null });
    // Nothing recorded, so the trial is still available later.
    const live = createTrialService({ db, env: { USCIS_ENV: "production" } });
    await live.grantDeferredTrial(await db.user.findUniqueOrThrow({ where: { id: u.id } }));
    const after = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.plan).toBe("PREMIUM");
    expect(after.trialEndsAt!.getTime()).toBeGreaterThan(Date.now());
    // Only once.
    await db.user.update({ where: { id: u.id }, data: { plan: "FREE", trialEndsAt: null } });
    await live.grantDeferredTrial(await db.user.findUniqueOrThrow({ where: { id: u.id } }));
    expect(await db.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ plan: "FREE", trialEndsAt: new Date(0) });
  });

  it("creates firms without a trial clock while pending, and starts the 14-day trial at go-live", async () => {
    const u = await mkUser();
    const mailer: EmailDriver = { name: "console", send: async () => {} };
    delete process.env.USCIS_ENV;
    const f = await createFirmService({ db, mailer, siteUrl: "https://casepingo.test" }).createFirm(u.id, "Launch Firm");
    if (!f.ok) throw new Error(f.error);
    expect(f.firm.trialEndsAt).toBeNull();
    expect((await findFirmContext(db, u.id))!.firm.trialEndsAt).toBeNull();
    process.env.USCIS_ENV = "production";
    const ctx = await findFirmContext(db, u.id);
    const days = (ctx!.firm.trialEndsAt!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
  });
});
