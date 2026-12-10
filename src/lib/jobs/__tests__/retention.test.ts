/** Package 6 of the USCIS readiness plan: retention periods enforced, and deleted accounts stay deleted. */
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { runRetention, RETENTION_DAYS } from "../retention";
import { AccountDeletedError, ensureProfile } from "@/lib/auth/profile";

const url = process.env.TEST_DATABASE_URL;
const DAY = 86_400_000;

describe.skipIf(!url)("retention and deleted accounts", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const marker = `retention-${randomUUID()}`;
  afterAll(async () => {
    await db.auditLog.deleteMany({ where: { targetId: marker } });
    await db.deletionRequest.deleteMany({ where: { targetId: marker } });
    await db.caseConsent.deleteMany({ where: { accountKey: marker } });
    await db.$disconnect();
  });

  it("deletes only what's past its period, and the periods match the Privacy Policy", async () => {
    const now = new Date("2045-06-01T12:00:00Z");
    const ago = (days: number) => new Date(now.getTime() - days * DAY);
    await db.auditLog.createMany({
      data: [
        { action: "test.old", targetType: "Test", targetId: marker, createdAt: ago(400) },
        { action: "test.recent", targetType: "Test", targetId: marker, createdAt: ago(30) },
      ],
    });
    await db.deletionRequest.createMany({
      data: [
        { requesterEmail: "old@test.dev", scope: "ACCOUNT", targetId: marker, status: "COMPLETED", completedAt: ago(400), requestedAt: ago(401) },
        { requesterEmail: "open@test.dev", scope: "ACCOUNT", targetId: marker, status: "REQUESTED", requestedAt: ago(400) },
      ],
    });
    await db.caseConsent.createMany({
      data: [
        { accountKey: marker, basis: "SELF", source: "WEB", statementVersion: "t", withdrawnAt: ago(400) },
        { accountKey: marker, basis: "SELF", source: "WEB", statementVersion: "t", withdrawnAt: ago(100) },
      ],
    });
    await db.uscisCall.createMany({ data: [{ env: "mock", kind: "case_status", at: ago(100) }, { env: "mock", kind: "case_status", at: ago(10) }] });
    await db.deletedAccount.createMany({ data: [{ id: `old-${marker}`, deletedAt: ago(100) }, { id: `new-${marker}`, deletedAt: ago(5) }] });

    await runRetention(db, now);

    expect((await db.auditLog.findMany({ where: { targetId: marker } })).map((a) => a.action)).toEqual(["test.recent"]);
    // An open request is never pruned, however old.
    expect((await db.deletionRequest.findMany({ where: { targetId: marker } })).map((r) => r.status)).toEqual(["REQUESTED"]);
    expect(await db.caseConsent.count({ where: { accountKey: marker } })).toBe(1);
    expect(await db.uscisCall.count({ where: { at: { gte: ago(RETENTION_DAYS.callLogs + 30), lt: now } } })).toBe(1);
    expect(await db.deletedAccount.findMany({ where: { id: { endsWith: marker } }, select: { id: true } })).toEqual([{ id: `new-${marker}` }]);
    expect(RETENTION_DAYS).toMatchObject({ auditLog: 365, deletionRequests: 365, endedConsents: 365, callLogs: 90 });
    await db.deletedAccount.deleteMany({ where: { id: `new-${marker}` } });
  });

  it("never recreates a deleted account from a leftover session", async () => {
    const id = randomUUID();
    await db.deletedAccount.create({ data: { id } });
    await expect(ensureProfile(db, { sub: id, email: `gone-${id}@test.dev` } as never)).rejects.toBeInstanceOf(AccountDeletedError);
    expect(await db.user.findUnique({ where: { id } })).toBeNull();
    await db.deletedAccount.delete({ where: { id } });
  });
});
