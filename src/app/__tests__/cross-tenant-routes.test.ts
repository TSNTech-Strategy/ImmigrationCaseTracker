/**
 * Cross-tenant checks at the HTTP route level (USCIS readiness plan, L4): the real route
 * handlers, a real Postgres (TEST_DATABASE_URL; skipped otherwise), only sign-in faked.
 * One account must never read, change, refresh or delete another account's case, and a
 * firm's documents and exports must stay inside that firm.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
// The routes use the app's shared Prisma client: point it at the test database first.
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});

const signedIn = vi.hoisted(() => ({ user: null as null | { id: string; mfaEnabled: boolean } }));
vi.mock("@/lib/auth/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/session")>()),
  getApiUser: async () =>
    signedIn.user && {
      id: signedIn.user.id,
      email: `${signedIn.user.id}@test.dev`,
      name: null,
      locale: "en",
      isAdmin: false,
      mfaEnabled: signedIn.user.mfaEnabled,
      aal: signedIn.user.mfaEnabled ? "aal2" : "aal1",
      legalAccepted: true,
    },
}));

describe.skipIf(!url)("cross-tenant route checks", async () => {
  const { prisma: db } = await import("@/lib/db");
  const caseRoute = await import("@/app/api/v1/cases/[id]/route");
  const refreshRoute = await import("@/app/api/v1/cases/[id]/refresh/route");
  const downloadRoute = await import("@/app/firm/documents/[id]/download/route");
  const exportRoute = await import("@/app/firm/cases/export/route");

  const users: string[] = [];
  const firms: string[] = [];
  const mkUser = async () => {
    const id = randomUUID();
    await db.user.create({ data: { id, email: `x-${id}@test.dev`, plan: "PREMIUM" } });
    users.push(id);
    return id;
  };
  const as = (id: string | null, mfaEnabled = true) => {
    signedIn.user = id ? { id, mfaEnabled } : null;
  };
  const req = (path: string, method = "GET", body?: unknown) =>
    new Request(`http://localhost${path}`, {
      method,
      headers: { authorization: "Bearer test", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

  let alice: string, mallory: string, aliceCase: string;
  let firmA: string, firmB: string, ownerA: string, ownerB: string, staffA: string, docA: string;

  beforeAll(async () => {
    alice = await mkUser();
    mallory = await mkUser();
    aliceCase = (
      await db.trackedCase.create({
        data: { ownerUserId: alice, receiptEncrypted: "x", receiptDigest: `d-${randomUUID()}`, receiptMasked: "EAC•••••3402", nickname: "Alice's case" },
      })
    ).id;

    ownerA = await mkUser();
    staffA = await mkUser();
    ownerB = await mkUser();
    firmA = (await db.firm.create({ data: { name: "Firm A" } })).id;
    firmB = (await db.firm.create({ data: { name: "Firm B" } })).id;
    firms.push(firmA, firmB);
    await db.firmMembership.createMany({
      data: [
        { firmId: firmA, userId: ownerA, role: "OWNER" },
        { firmId: firmA, userId: staffA, role: "STAFF" },
        { firmId: firmB, userId: ownerB, role: "OWNER" },
      ],
    });
    docA = (
      await db.firmDocument.create({
        data: { firmId: firmA, name: "passport.pdf", contentType: "application/pdf", size: 10, sha256: "0".repeat(64), storageKey: `test/${randomUUID()}` },
      })
    ).id;
  });

  afterAll(async () => {
    await db.firm.deleteMany({ where: { id: { in: firms } } });
    await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
    await db.trackedCase.deleteMany({ where: { ownerUserId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });

  it("signed out: every route refuses with 401", async () => {
    as(null);
    expect((await caseRoute.GET(req(`/api/v1/cases/${aliceCase}`), ctx(aliceCase))).status).toBe(401);
    expect((await downloadRoute.GET(req(`/firm/documents/${docA}/download`), ctx(docA))).status).toBe(401);
    expect((await exportRoute.GET(req("/firm/cases/export"))).status).toBe(401);
  });

  it("another person can't read, rename, refresh or delete someone's case", async () => {
    as(mallory);
    const get = await caseRoute.GET(req(`/api/v1/cases/${aliceCase}`), ctx(aliceCase));
    expect(get.status).toBe(404);
    expect(await get.text()).not.toContain("Alice's case");
    expect((await caseRoute.PATCH(req(`/api/v1/cases/${aliceCase}`, "PATCH", { nickname: "pwned" }), ctx(aliceCase))).status).toBe(404);
    expect((await refreshRoute.POST(req(`/api/v1/cases/${aliceCase}/refresh`, "POST"), ctx(aliceCase))).status).toBe(404);
    expect((await caseRoute.DELETE(req(`/api/v1/cases/${aliceCase}`, "DELETE"), ctx(aliceCase))).status).toBe(404);

    const still = await db.trackedCase.findUnique({ where: { id: aliceCase } });
    expect(still).toMatchObject({ nickname: "Alice's case", trackingStatus: "ACTIVE" });
    // Mallory's attempts never reached USCIS.
    expect(await db.uscisCall.count({ where: { caseId: aliceCase } })).toBe(0);

    as(alice);
    expect((await caseRoute.GET(req(`/api/v1/cases/${aliceCase}`), ctx(aliceCase))).status).toBe(200);
  });

  it("another firm, or a personal account, can't download a firm's document", async () => {
    for (const outsider of [ownerB, mallory]) {
      as(outsider);
      const r = await downloadRoute.GET(req(`/firm/documents/${docA}/download`), ctx(docA));
      expect(r.status).toBe(404);
    }
  });

  it("exports: outsiders and Staff are refused, and an Owner needs two-factor sign-in", async () => {
    as(mallory);
    expect((await exportRoute.GET(req("/firm/cases/export"))).status).toBe(403);
    as(staffA);
    expect((await exportRoute.GET(req("/firm/cases/export"))).status).toBe(403);
    as(ownerA, false);
    expect((await exportRoute.GET(req("/firm/cases/export"))).status).toBe(403);
    as(ownerA, true);
    const ok = await exportRoute.GET(req("/firm/cases/export"));
    expect(ok.status).toBe(200);
    // Firm B's owner gets Firm B's export, which holds nothing of Firm A's.
    await db.trackedCase.create({
      data: { firmId: firmA, receiptEncrypted: "x", receiptDigest: `d-${randomUUID()}`, receiptMasked: "IOE•••••0001", nickname: "Firm A client" },
    });
    as(ownerB, true);
    const b = await exportRoute.GET(req("/firm/cases/export"));
    expect(b.status).toBe(200);
    expect(await b.text()).not.toContain("Firm A client");
  });
});
