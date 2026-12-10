/**
 * Account deletion end to end against a real Postgres (TEST_DATABASE_URL; skipped otherwise).
 * USCIS readiness plan, L5. Only the sign-in provider and Stripe are faked.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const url = process.env.TEST_DATABASE_URL;
vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
});

const fakes = vi.hoisted(() => ({
  authError: null as null | { message: string },
  billingOn: false,
  billingFails: false,
  authDeleted: [] as string[],
  billingCanceled: [] as string[],
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdminClient: () => ({
    auth: {
      admin: {
        deleteUser: async (id: string) => {
          if (!fakes.authError) fakes.authDeleted.push(id);
          return { error: fakes.authError };
        },
      },
    },
  }),
}));
vi.mock("@/lib/billing", () => ({
  billingEnabled: () => fakes.billingOn,
  billingService: () => ({
    cancelForDeletedUser: async (id: string) => {
      if (fakes.billingFails) throw new Error("stripe down");
      fakes.billingCanceled.push(id);
      return { canceled: 1 };
    },
  }),
}));

describe.skipIf(!url)("account deletion", async () => {
  const { prisma: db } = await import("@/lib/db");
  const { performAccountDeletion } = await import("../delete-account");
  const users: string[] = [];

  beforeEach(() => {
    fakes.authError = null;
    fakes.billingOn = false;
    fakes.billingFails = false;
    fakes.authDeleted = [];
    fakes.billingCanceled = [];
  });
  afterAll(async () => {
    await db.caseConsent.deleteMany({ where: { accountKey: { in: users.map((u) => `u:${u}`) } } });
    await db.deletionRequest.deleteMany({ where: { requesterEmail: { in: users.map((u) => `del-${u}@test.dev`) } } });
    await db.deletedAccount.deleteMany({ where: { id: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });

  /** A person with one case, its consent (plus one from a removed case) and a deletion request. */
  async function seed() {
    const id = randomUUID();
    users.push(id);
    await db.user.create({ data: { id, email: `del-${id}@test.dev` } });
    const c = await db.trackedCase.create({
      data: { ownerUserId: id, receiptEncrypted: "x", receiptDigest: `d-${randomUUID()}`, receiptMasked: "EAC•••••3402" },
    });
    await db.caseConsent.createMany({
      data: [
        { caseId: c.id, accountKey: `u:${id}`, basis: "SELF", source: "WEB", statementVersion: "v1" },
        { caseId: null, accountKey: `u:${id}`, basis: "SELF", source: "WEB", statementVersion: "v1" },
      ],
    });
    const req = await db.deletionRequest.create({ data: { requesterId: id, requesterEmail: `del-${id}@test.dev`, scope: "ACCOUNT", targetId: id } });
    return { id, caseId: c.id, requestId: req.id };
  }

  it("deletes the account, its cases and every consent record, and leaves a tombstone", async () => {
    const s = await seed();
    fakes.billingOn = true;
    expect(await performAccountDeletion(s.requestId, s.id)).toEqual({ ok: true });
    expect(fakes.billingCanceled).toEqual([s.id]);
    expect(fakes.authDeleted).toEqual([s.id]);
    expect(await db.user.findUnique({ where: { id: s.id } })).toBeNull();
    expect(await db.trackedCase.findUnique({ where: { id: s.caseId } })).toBeNull();
    expect(await db.caseConsent.count({ where: { accountKey: `u:${s.id}` } })).toBe(0);
    expect(await db.deletedAccount.findUnique({ where: { id: s.id } })).not.toBeNull();
    expect(await db.deletionRequest.findUniqueOrThrow({ where: { id: s.requestId } })).toMatchObject({ status: "COMPLETED" });
  });

  it("keeps everything and leaves the request open if Stripe can't cancel", async () => {
    const s = await seed();
    fakes.billingOn = true;
    fakes.billingFails = true;
    expect(await performAccountDeletion(s.requestId, s.id)).toMatchObject({ ok: false });
    expect(fakes.authDeleted).toEqual([]);
    expect(await db.user.findUnique({ where: { id: s.id } })).not.toBeNull();
    expect(await db.caseConsent.count({ where: { accountKey: `u:${s.id}` } })).toBe(2);
    expect(await db.deletionRequest.findUniqueOrThrow({ where: { id: s.requestId } })).toMatchObject({ status: "REQUESTED" });
  });

  it("keeps the data if the sign-in account can't be deleted, and finishes on retry", async () => {
    const s = await seed();
    fakes.authError = { message: "service unavailable" };
    expect(await performAccountDeletion(s.requestId, s.id)).toMatchObject({ ok: false });
    expect(await db.user.findUnique({ where: { id: s.id } })).not.toBeNull();
    expect(await db.deletionRequest.findUniqueOrThrow({ where: { id: s.requestId } })).toMatchObject({ status: "REQUESTED" });

    // Retry, with the sign-in account already gone at the provider: still completes.
    fakes.authError = { message: "User not found" };
    expect(await performAccountDeletion(s.requestId, s.id)).toEqual({ ok: true });
    expect(await db.user.findUnique({ where: { id: s.id } })).toBeNull();
  });
});
