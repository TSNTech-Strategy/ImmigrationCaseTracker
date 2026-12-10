/** Package 5 of the USCIS readiness plan: the Terms version a person actually accepted, kept as a history. */
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { recordLegalAcceptance, shownVersion } from "../acceptance";
import { SITE } from "@/lib/site";

describe("sign-up version", () => {
  it("reads the version the form showed, and nothing else", () => {
    expect(shownVersion({ terms_version: "2026-11-18" })).toBe("2026-11-18");
    expect(shownVersion({ terms_version: null })).toBeNull();
    expect(shownVersion({ terms_version: "latest" })).toBeNull();
    expect(shownVersion(undefined)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("acceptance history", () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const users: string[] = [];
  afterAll(async () => {
    await db.auditLog.deleteMany({ where: { actorUserId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  });

  it("keeps every acceptance; an old version means accepting the current one again", async () => {
    const u = await db.user.create({ data: { id: randomUUID(), email: `legal-${randomUUID()}@test.dev` } });
    users.push(u.id);
    // Signed up on an old app build that showed an older version.
    await recordLegalAcceptance(db, u.id, "2026-11-05", "signup_app", new Date("2026-11-20T10:00:00Z"));
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).legalAcceptedVersion).not.toBe(SITE.legalVersion);
    await recordLegalAcceptance(db, u.id, SITE.legalVersion, "accept_web", new Date("2026-11-21T10:00:00Z"));
    const history = await db.legalAcceptance.findMany({ where: { userId: u.id }, orderBy: { acceptedAt: "asc" } });
    expect(history.map((h) => [h.version, h.source])).toEqual([
      ["2026-11-05", "signup_app"],
      [SITE.legalVersion, "accept_web"],
    ]);
    expect(await db.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ legalAcceptedVersion: SITE.legalVersion });
    // Deleted with the account.
    await db.user.delete({ where: { id: u.id } });
    expect(await db.legalAcceptance.count({ where: { userId: u.id } })).toBe(0);
  });
});
