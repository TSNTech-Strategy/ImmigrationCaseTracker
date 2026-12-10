"use server";

import { redirect } from "next/navigation";
import { recordLegalAcceptance } from "@/lib/legal/acceptance";
import { prisma } from "@/lib/db";
import { safeNextPath } from "@/lib/auth/paths";
import { getSessionState } from "@/lib/auth/session";
import { SITE } from "@/lib/site";

/** Records that the signed-in user accepted the current Terms and Privacy Policy. */
export async function acceptLegalAction(formData: FormData): Promise<void> {
  const s = await getSessionState();
  if (s.state === "none") redirect("/login");
  if (s.state === "mfa_required") redirect("/login/mfa");
  await recordLegalAcceptance(prisma, s.user.id, SITE.legalVersion, "accept_web");
  redirect(safeNextPath(formData.get("next")));
}
