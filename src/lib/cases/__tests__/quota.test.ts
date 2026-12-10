/**
 * Package 1 of the USCIS readiness plan: nobody can use CasePingo to look up receipts in bulk, and
 * every real USCIS call counts against the daily quota, even after a case is removed.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createCaseService, type UscisPort } from "../service";
import { startOfQuotaDay, uscisCallsEnabled, blockedOnThisDeployment } from "../quota";
import { mockFetchCaseStatus } from "@/lib/uscis/mock";
import { runScheduledCheck } from "@/lib/jobs/scheduler";
import { createFirmCaseService } from "@/lib/firms/cases";
import { createFirmService } from "@/lib/firms/service";
import type { EmailDriver } from "@/lib/email";

describe("the USCIS day", () => {
  it("starts at midnight Eastern, in winter and in summer", () => {
    expect(startOfQuotaDay(new Date("2026-12-09T23:00:00Z")).toISOString()).toBe("2026-12-09T05:00:00.000Z"); // 6 PM EST
    expect(startOfQuotaDay(new Date("2026-12-10T04:59:00Z")).toISOString()).toBe("2026-12-09T05:00:00.000Z"); // 11:59 PM EST
    expect(startOfQuotaDay(new Date("2026-12-10T05:00:00Z")).toISOString()).toBe("2026-12-10T05:00:00.000Z");
    expect(startOfQuotaDay(new Date("2026-07-15T03:30:00Z")).toISOString()).toBe("2026-07-14T04:00:00.000Z"); // 11:30 PM EDT
  });
  it("has a kill switch and stays off on preview deployments", () => {
    expect(uscisCallsEnabled({})).toBe(true);
    expect(uscisCallsEnabled({ USCIS_CALLS_ENABLED: "false" })).toBe(false);
    expect(blockedOnThisDeployment({ VERCEL_ENV: "preview" })).toBe(true);
    expect(blockedOnThisDeployment({ VERCEL_ENV: "preview", USCIS_PREVIEW_CHECKS: "true" })).toBe(false);
    expect(blockedOnThisDeployment({ VERCEL_ENV: "production" })).toBe(false);
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("quota and anti-abuse", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  // A simulated day of its own, cleared before and after, so other tests never share its budget.
  let clock = new Date("2042-03-02T15:00:00Z");
  const now = () => clock;
  const calls: string[] = [];
  let port: UscisPort["getCaseStatus"] | null = null;
  const uscis: UscisPort = { mode: "mock", getCaseStatus: async (r, o) => (calls.push(r), port ? port(r, o) : mockFetchCaseStatus(r)) };
  const strict = { ADDS_PER_USER_PER_DAY: "3", INSTANT_CHECKS_PER_USER_PER_DAY: "2", RECEIPT_COOLDOWN_MINUTES: "10" };
  const service = (env: Record<string, string> = strict) => createCaseService({ db, uscis, now, env });
  const users: string[] = [];
  const mkUser = async () => {
    const u = await db.user.create({ data: { id: randomUUID(), email: `quota-${randomUUID()}@test.dev`, plan: "PREMIUM" } });
    users.push(u.id);
    return u.id;
  };
  const range = { at: { gte: new Date("2042-01-01T00:00:00Z"), lt: new Date("2043-01-01T00:00:00Z") } };
  const clear = () => Promise.all([db.uscisCall.deleteMany({ where: range }), db.caseAddition.deleteMany({ where: range })]);

  beforeAll(async () => {
    process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");
    await clear();
  });
  beforeEach(async () => {
    calls.length = 0;
    port = null;
    clock = new Date(clock.getTime() + 24 * 3600_000); // a fresh USCIS day for each test
  });
  afterAll(async () => {
    await clear();
    await db.firm.deleteMany({ where: { memberships: { some: { userId: { in: users } } } } });
    await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  });

  it("stops an add/remove loop: removing a case doesn't give the add (or its USCIS calls) back", async () => {
    const u = await mkUser();
    const s = service();
    for (let i = 0; i < 3; i++) {
      const r = await s.addCase(u, { receipt: "EAC9999103402", basis: "SELF", consent: true });
      if (!r.ok) throw new Error(r.message);
      expect(await s.removeCase(u, r.caseId)).toBe(true);
    }
    const fourth = await s.addCase(u, { receipt: "EAC9999103402", basis: "SELF", consent: true });
    expect(fourth).toMatchObject({ ok: false, error: "limit", message: expect.stringMatching(/most cases allowed for one day/) });
    // The calls that were made are still in the ledger after the cases are gone.
    const ledger = await db.uscisCall.count({ where: { accountKey: `u:${u}`, at: { gte: startOfQuotaDay(clock) } } });
    expect(ledger).toBe(calls.length);
    expect(ledger).toBeGreaterThan(0);
    expect(await db.caseAddition.count({ where: { accountKey: `u:${u}` } })).toBe(3);
  });

  it("looks up a new case right away only a few times a day; after that it waits for a scheduled check", async () => {
    const u = await mkUser();
    const s = service({ ...strict, RECEIPT_COOLDOWN_MINUTES: "0" });
    expect(await s.addCase(u, { receipt: "EAC9999103402", basis: "SELF", consent: true })).toMatchObject({ ok: true, check: { status: "updated" } });
    expect(await s.addCase(u, { receipt: "EAC9999103403", basis: "SELF", consent: true })).toMatchObject({ ok: true, check: { status: "updated" } });
    expect(await s.addCase(u, { receipt: "EAC9999103404", basis: "SELF", consent: true })).toMatchObject({ ok: true, check: { status: "queued" } });
    expect(calls).toHaveLength(2);
  });

  it("doesn't look up a receipt again on add when anyone looked it up minutes ago", async () => {
    const [a, b] = [await mkUser(), await mkUser()];
    const s = service();
    expect(await s.addCase(a, { receipt: "EAC9999103402", basis: "SELF", consent: true })).toMatchObject({ ok: true, check: { status: "updated" } });
    clock = new Date(clock.getTime() + 5 * 60_000);
    expect(await s.addCase(b, { receipt: "EAC9999103402", basis: "AUTHORIZED_BY_APPLICANT", consent: true })).toMatchObject({ ok: true, check: { status: "queued" } });
    expect(calls).toHaveLength(1);
  });

  it("counts every HTTP call (token, retries), reserves within the budget, and honours zero", async () => {
    const u = await mkUser();
    // One check that needed a token, a 401, a fresh token and the retry: four real calls.
    port = async (r, o) => {
      o?.onCall?.({ kind: "token", httpStatus: 200 });
      o?.onCall?.({ kind: "case_status", httpStatus: 401 });
      o?.onCall?.({ kind: "token", httpStatus: 200 });
      o?.onCall?.({ kind: "case_status", httpStatus: 200 });
      return mockFetchCaseStatus(r);
    };
    const r = await service({ ...strict, USCIS_DAILY_BUDGET: "5" }).addCase(u, { receipt: "EAC9999103402", basis: "SELF", consent: true });
    if (!r.ok) throw new Error(r.message);
    const rows = await db.uscisCall.findMany({ where: { caseId: r.caseId }, orderBy: { kind: "asc" } });
    expect(rows.map((x) => [x.kind, x.httpStatus])).toEqual(
      expect.arrayContaining([["case_status", 401], ["retry", 200], ["token", 200], ["token", 200]]),
    );
    expect(rows).toHaveLength(4);
    expect(rows.every((x) => x.outcome !== "pending")).toBe(true);
    // Budget 5 with 4 used: one more check fits, then none.
    port = null;
    const refresh = service({ ...strict, USCIS_DAILY_BUDGET: "5" });
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect(await refresh.refreshCase(u, r.caseId)).toMatchObject({ status: "updated" });
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect(await refresh.refreshCase(u, r.caseId)).toMatchObject({ status: "budget" });
    // USCIS_DAILY_BUDGET=0 means no calls at all.
    const zero = await service({ ...strict, USCIS_DAILY_BUDGET: "0" }).addCase(u, { receipt: "EAC9999103403", basis: "SELF", consent: true });
    expect(zero).toMatchObject({ ok: true, check: { status: "budget" } });
  });

  it("makes no USCIS call with the kill switch on, or from a preview deployment", async () => {
    const u = await mkUser();
    expect(await service({ ...strict, USCIS_CALLS_ENABLED: "false" }).addCase(u, { receipt: "EAC9999103402", basis: "SELF", consent: true })).toMatchObject({
      ok: true,
      check: { status: "paused", message: expect.stringMatching(/paused/) },
    });
    expect(await service({ ...strict, VERCEL_ENV: "preview" }).addCase(u, { receipt: "EAC9999103403", basis: "SELF", consent: true })).toMatchObject({
      ok: true,
      check: { status: "paused", message: expect.stringMatching(/preview/) },
    });
    expect(calls).toHaveLength(0);
    expect(await db.uscisCall.count({ where: { accountKey: `u:${u}` } })).toBe(0);
  });

  it("ends quietly when the case is removed while USCIS is answering", async () => {
    const u = await mkUser();
    const s = service({ ...strict, INSTANT_CHECKS_PER_USER_PER_DAY: "0" });
    const r = await s.addCase(u, { receipt: "EAC9999103402", basis: "SELF", consent: true });
    if (!r.ok) throw new Error(r.message);
    const c = await db.trackedCase.findUniqueOrThrow({ where: { id: r.caseId } });
    port = async (receipt) => {
      await db.trackedCase.delete({ where: { id: c.id } });
      return mockFetchCaseStatus(receipt);
    };
    expect(await s.runCheck(c, "SCHEDULED")).toMatchObject({ status: "not_found" });
    // The call still counts.
    expect(await db.uscisCall.count({ where: { caseId: c.id } })).toBe(1);
  });

  it("claims a scheduled check atomically: two copies of the same event make one USCIS call", async () => {
    const u = await mkUser();
    const s = service({ ...strict, INSTANT_CHECKS_PER_USER_PER_DAY: "0" });
    const r = await s.addCase(u, { receipt: "EAC9999103402", basis: "SELF", consent: true });
    if (!r.ok) throw new Error(r.message);
    const both = await Promise.all([runScheduledCheck(db, s, r.caseId, clock), runScheduledCheck(db, s, r.caseId, clock)]);
    expect(both.filter((x) => x.checked)).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  it("limits firms too: adds per day (imports included) and instant lookups", async () => {
    const mailer: EmailDriver = { name: "console", send: async () => {} };
    const firms = createFirmService({ db, mailer, siteUrl: "https://casepingo.test", now });
    const owner = await mkUser();
    const f = await firms.createFirm(owner, "Quota Firm");
    if (!f.ok) throw new Error(f.error);
    const cases = createCaseService({ db, uscis, now, env: {} });
    const svc = createFirmCaseService({ db, cases, now });
    const client = await svc.createClient(owner, { displayName: "Maria Lopez", email: null, phone: null, externalRef: null });
    if (!client.ok) throw new Error(client.error);
    const saved = { ...process.env };
    Object.assign(process.env, { ADDS_PER_FIRM_PER_DAY: "2", INSTANT_CHECKS_PER_FIRM_PER_DAY: "1", RECEIPT_COOLDOWN_MINUTES: "0" });
    try {
      const g28 = { clientId: client.clientId, basis: "LEGAL_REPRESENTATIVE" as const, evidenceRef: "G-28 signed 2042-03-01", attested: true as const };
      expect(await svc.addCase(owner, { ...g28, receipt: "EAC9999103402" })).toMatchObject({ ok: true, check: { status: "updated" } });
      expect(await svc.addCase(owner, { ...g28, receipt: "EAC9999103403" })).toMatchObject({ ok: true, check: { status: "queued" } });
      expect(await svc.addCase(owner, { ...g28, receipt: "EAC9999103404" })).toMatchObject({ ok: false, error: expect.stringMatching(/most cases allowed/) });
    } finally {
      for (const k of ["ADDS_PER_FIRM_PER_DAY", "INSTANT_CHECKS_PER_FIRM_PER_DAY", "RECEIPT_COOLDOWN_MINUTES"]) process.env[k] = saved[k];
    }
  });
});
