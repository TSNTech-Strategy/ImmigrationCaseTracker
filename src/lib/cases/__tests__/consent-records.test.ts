/**
 * Package 4 of the USCIS readiness plan: every consent points at the exact words agreed to, records
 * where it was given, outlives the case as evidence of authorization, and is enforced by the
 * services themselves (not only the forms).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createCaseService, type AddCaseInput, type UscisPort } from "../service";
import { individualStatement, INDIVIDUAL_CONSENT_OPTIONS } from "../consent";
import { statementIdFor } from "../consent-record";
import { mockFetchCaseStatus } from "@/lib/uscis/mock";
import { createFirmCaseService, type FirmCaseInput } from "@/lib/firms/cases";
import { firmStatement } from "@/lib/firms/consent";
import { createFirmService } from "@/lib/firms/service";
import type { EmailDriver } from "@/lib/email";

const url = process.env.TEST_DATABASE_URL;

describe("consent wording", () => {
  it("offers a parent, guardian or legal-representative option", () => {
    expect(INDIVIDUAL_CONSENT_OPTIONS.map((o) => o.basis)).toEqual(["SELF", "AUTHORIZED_BY_APPLICANT", "LEGAL_GUARDIAN"]);
    expect(individualStatement("LEGAL_GUARDIAN")).toMatch(/parent or legal guardian/);
  });
});

describe.skipIf(!url)("consent records", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const uscis: UscisPort = { mode: "mock", getCaseStatus: (r) => mockFetchCaseStatus(r) };
  const cases = createCaseService({ db, uscis, env: {} });
  const users: string[] = [];
  const mkUser = async () => {
    const u = await db.user.create({ data: { id: randomUUID(), email: `consent-${randomUUID()}@test.dev`, plan: "PREMIUM" } });
    users.push(u.id);
    return u.id;
  };
  beforeAll(() => {
    process.env.ENCRYPTION_KEY ??= Buffer.alloc(32, 4).toString("base64");
  });
  afterAll(async () => {
    await db.caseConsent.deleteMany({ where: { accountKey: { in: users.map((u) => `u:${u}`) } } });
    await db.firm.deleteMany({ where: { memberships: { some: { userId: { in: users } } } } });
    await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  });

  it("stores the exact words agreed to, where, for which account and receipt", async () => {
    const u = await mkUser();
    const r = await cases.addCase(u, { receipt: "EAC9999103402", basis: "LEGAL_GUARDIAN", consent: true, channel: "mobile" });
    if (!r.ok) throw new Error(r.message);
    const c = await db.caseConsent.findFirstOrThrow({ where: { caseId: r.caseId }, include: { statement: true } });
    const tc = await db.trackedCase.findUniqueOrThrow({ where: { id: r.caseId } });
    expect(c).toMatchObject({ basis: "LEGAL_GUARDIAN", source: "MOBILE", accountKey: `u:${u}`, receiptDigest: tc.receiptDigest, grantedById: u });
    expect(c.statement).toMatchObject({ kind: "individual", basis: "LEGAL_GUARDIAN", text: individualStatement("LEGAL_GUARDIAN") });
  });

  it("refuses to add a case without the consent statement, whatever the caller", async () => {
    const u = await mkUser();
    const r = await cases.addCase(u, { receipt: "EAC9999103402", basis: "SELF" } as unknown as AddCaseInput);
    expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/consent/) });
    expect(await db.trackedCase.count({ where: { ownerUserId: u } })).toBe(0);
  });

  it("keeps the consent record, with when it ended, after the case is removed", async () => {
    const u = await mkUser();
    const r = await cases.addCase(u, { receipt: "EAC9999103403", basis: "SELF", consent: true });
    if (!r.ok) throw new Error(r.message);
    expect(await cases.removeCase(u, r.caseId)).toBe(true);
    const kept = await db.caseConsent.findFirstOrThrow({ where: { accountKey: `u:${u}` } });
    expect(kept).toMatchObject({ caseId: null, withdrawnById: u });
    expect(kept.withdrawnAt).toBeInstanceOf(Date);
  });

  it("stores a changed wording as a new statement, never overwriting the old one", async () => {
    const a = await statementIdFor(db, { kind: "individual", basis: "SELF", version: "t1", text: "Wording A" });
    const b = await statementIdFor(db, { kind: "individual", basis: "SELF", version: "t1", text: "Wording B" });
    expect(a).not.toBe(b);
    expect(await statementIdFor(db, { kind: "individual", basis: "SELF", version: "t2", text: "Wording A" })).toBe(a);
    expect((await db.consentStatement.findUniqueOrThrow({ where: { id: a } })).text).toBe("Wording A");
  });

  it("firms: requires the attestation in the service, stores the firm wording, keeps the record after removal", async () => {
    const mailer: EmailDriver = { name: "console", send: async () => {} };
    const owner = await mkUser();
    const f = await createFirmService({ db, mailer, siteUrl: "https://casepingo.test" }).createFirm(owner, "Consent Firm");
    if (!f.ok) throw new Error(f.error);
    const svc = createFirmCaseService({ db, cases });
    const client = await svc.createClient(owner, { displayName: "Maria Lopez" });
    if (!client.ok) throw new Error(client.error);
    const input = { clientId: client.clientId, receipt: "EAC9999103402", basis: "LEGAL_REPRESENTATIVE" as const, evidenceRef: "G-28 signed 2026-12-01" };
    expect(await svc.addCase(owner, input as unknown as FirmCaseInput)).toMatchObject({ ok: false, field: "attest" });
    const r = await svc.addCase(owner, { ...input, attested: true });
    if (!r.ok) throw new Error(r.error);
    const c = await db.caseConsent.findFirstOrThrow({ where: { caseId: r.caseId }, include: { statement: true } });
    expect(c).toMatchObject({ source: "FIRM_ATTESTATION", accountKey: `f:${f.firm.id}`, evidenceRef: "G-28 signed 2026-12-01" });
    expect(c.statement?.text).toBe(firmStatement("LEGAL_REPRESENTATIVE"));
    expect(await svc.removeCase(owner, r.caseId)).toEqual({ ok: true });
    expect(await db.caseConsent.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ caseId: null, withdrawnById: owner });
    await db.caseConsent.deleteMany({ where: { accountKey: `f:${f.firm.id}` } });
  });
});
