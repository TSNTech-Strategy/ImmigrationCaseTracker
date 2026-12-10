import { createHash } from "node:crypto";
import type { ConsentBasis, PrismaClient, Prisma } from "@prisma/client";

/**
 * The exact consent wording behind every consent record (USCIS readiness plan, H4). Each distinct
 * wording is stored once, keyed by a hash of its kind, basis and text, so a consent always points
 * at the words the person actually agreed to, even if the text later changes.
 */
export async function statementIdFor(
  db: Pick<PrismaClient, "consentStatement"> | Prisma.TransactionClient,
  s: { kind: "individual" | "firm"; basis: ConsentBasis; version: string; text: string },
): Promise<string> {
  const id = createHash("sha256").update(`${s.kind}|${s.basis}|${s.text}`).digest("hex");
  await db.consentStatement.upsert({ where: { id }, create: { id, ...s }, update: {} });
  return id;
}
