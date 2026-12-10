/**
 * Package 8 of the USCIS readiness plan: client status links expire after 90 days (renewable) and
 * their views are logged; Staff can't attest for the firm or see clients' A-Numbers and dates of
 * birth; Owners and Admins viewing them is logged.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createCaseService, type UscisPort } from "@/lib/cases/service";
import { mockFetchCaseStatus } from "@/lib/uscis/mock";
import type { EmailDriver } from "@/lib/email";
import { createFirmCaseService } from "../cases";
import { createFirmService } from "../service";
import { createFirmUpdateService } from "../updates";
import { createFirmImportService } from "../import";
import { portalToken, PORTAL_LINK_DAYS } from "../portal";

const url = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;

describe.skipIf(!url)("firm security", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  let clock = new Date("2043-02-01T12:00:00Z");
  const now = () => clock;
  const uscis: UscisPort = { mode: "mock", getCaseStatus: (r) => mockFetchCaseStatus(r) };
  const cases = createCaseService({ db, uscis, now, env: {} });
  const svc = createFirmCaseService({ db, cases, now });
  const mailer: EmailDriver = { name: "console", send: async () => {} };
  const firms = createFirmService({ db, mailer, siteUrl: "https://casepingo.test", now });
  const desk = createFirmUpdateService({ db, mailer, siteUrl: "https://casepingo.test", now });
  const imp = createFirmImportService({ db, now });
  const users: string[] = [];
  const mkUser = async (label: string) => {
    const u = await db.user.create({ data: { id: randomUUID(), email: `${label}-${randomUUID()}@test.dev`, name: label } });
    users.push(u.id);
    return u.id;
  };
  let owner = "";
  let staff = "";
  let firmId = "";
  let clientId = "";

  beforeAll(async () => {
    process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 8).toString("base64");
    owner = await mkUser("sec-owner");
    staff = await mkUser("sec-staff");
    const f = await firms.createFirm(owner, "Security Firm");
    if (!f.ok) throw new Error(f.error);
    firmId = f.firm.id;
    await db.firmMembership.create({ data: { firmId, userId: staff, role: "STAFF" } });
    const c = await svc.createClient(owner, { displayName: "Maria Lopez", dateOfBirth: "1990-04-22", aNumber: "A123-456-789" });
    if (!c.ok) throw new Error(c.error);
    clientId = c.clientId;
  });
  afterAll(async () => {
    await db.caseConsent.deleteMany({ where: { accountKey: `f:${firmId}` } });
    await db.firm.deleteMany({ where: { id: firmId } });
    await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  });

  it("status page links work for 90 days, can be renewed, and views are logged once an hour", async () => {
    expect(await desk.setPortal(staff, clientId, "on")).toEqual({ ok: true });
    const { portalVersion } = await db.client.findUniqueOrThrow({ where: { id: clientId } });
    const token = portalToken(clientId, portalVersion);
    expect(await desk.portalView(token)).not.toBeNull();
    expect(await desk.portalView(token)).not.toBeNull();
    expect(await db.auditLog.count({ where: { firmId, action: "client.portal_viewed", targetId: clientId } })).toBe(1);

    clock = new Date(clock.getTime() + (PORTAL_LINK_DAYS + 1) * DAY);
    expect(await desk.portalView(token)).toBeNull();
    expect(await desk.portalClient(token)).toBeNull(); // file downloads stop too
    // Renewing keeps the same link and gives it another 90 days.
    expect(await desk.setPortal(staff, clientId, "renew")).toEqual({ ok: true });
    expect(await desk.portalView(token)).not.toBeNull();
    expect(await db.auditLog.count({ where: { firmId, action: "client.portal_renewed" } })).toBe(1);
  });

  it("Staff can't attest, record consent or import; they don't see or change A-Numbers and dates of birth", async () => {
    const g28 = { clientId, basis: "LEGAL_REPRESENTATIVE" as const, evidenceRef: "G-28 signed 2043-01-15", attested: true as const };
    expect(await svc.addCase(staff, { ...g28, receipt: "EAC9999103402" })).toMatchObject({ ok: false, field: "attest" });
    const r = await svc.addCase(owner, { ...g28, receipt: "EAC9999103402" });
    if (!r.ok) throw new Error(r.error);
    expect(await svc.recordConsent(staff, r.caseId, "LEGAL_REPRESENTATIVE", "G-28 again")).toMatchObject({ ok: false });
    expect(await imp.run(staff, "client,receipt,evidence\nMaria Lopez,EAC9999103403,G-28 signed 2043-01-15", { basis: "LEGAL_REPRESENTATIVE", evidenceRef: "" })).toMatchObject({ ok: false });

    const asStaff = (await svc.getClient(staff, clientId))!;
    expect(asStaff.canSeeSensitive).toBe(false);
    expect(asStaff.client).toMatchObject({ dateOfBirth: null, aNumber: null, aNumberLast4: "6789" });
    // Saving the form as Staff can't clear them.
    expect(await svc.updateClient(staff, clientId, { displayName: "Maria Lopez", dateOfBirth: "", aNumber: "" })).toEqual({ ok: true });
    const asOwner = (await svc.getClient(owner, clientId))!;
    expect(asOwner.client).toMatchObject({ dateOfBirth: "1990-04-22", aNumber: "A123-456-789" });
    expect(await db.auditLog.count({ where: { firmId, action: "client.sensitive_viewed", actorUserId: owner } })).toBeGreaterThanOrEqual(1);
    expect(await db.auditLog.count({ where: { firmId, action: "client.sensitive_viewed", actorUserId: staff } })).toBe(0);
  });
});
