import type { ReactNode } from "react";
import { AppFooter, AppHeader } from "@/components/app-header";
import { requireUser } from "@/lib/auth/session";
import { firmAlertService, firmService, firmTaskService, firmTeamService, firmUpdateService } from "@/lib/firms";
import { FirmNav } from "./firm-nav";
import { FlashToast } from "@/components/flash-toast";

export const instant = false;

export default async function FirmLayout({ children }: { children: ReactNode }) {
  const user = await requireUser("/firm");
  const ctx = await firmService().getContext(user.id);
  const [openUpdates, dueDeadlines, dueTasks] = ctx
    ? await Promise.all([
        firmUpdateService().openCount(ctx.firm.id, user.id),
        firmAlertService().openDeadlineCount(ctx.firm),
        firmTaskService().dueCount(ctx.firm, user.id),
        // "Last active" on the team page (written at most every few minutes).
        firmTeamService().touch(user.id).catch(() => {}),
      ])
    : [0, 0, 0];
  return (
    <>
      <AppHeader user={user} wide />
      <main id="main" tabIndex={-1} className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 outline-none sm:px-6">
        {ctx && <FirmNav firmName={ctx.firm.name} isManager={ctx.membership.role !== "STAFF"} openUpdates={openUpdates} dueDeadlines={dueDeadlines} dueTasks={dueTasks} />}
        {ctx && ctx.membership.role !== "STAFF" && !user.mfaEnabled ? <TwoFactorRequired role={ctx.membership.role} /> : children}
        <FlashToast />
      </main>
      <AppFooter wide />
    </>
  );
}

/**
 * Owners and Admins can see clients' dates of birth and A-Numbers, export everything and manage the
 * team, so they must use two-factor sign-in (USCIS readiness plan, H12).
 */
function TwoFactorRequired({ role }: { role: string }) {
  return (
    <section aria-labelledby="mfa-required-h" className="flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6">
      <h1 id="mfa-required-h" className="text-xl font-semibold">
        Turn on two-factor sign-in to continue
      </h1>
      <p className="text-[var(--muted)]">
        As {role === "OWNER" ? "an Owner" : "an Admin"}, you can see your clients&apos; personal details and export the firm&apos;s data, so your account
        needs two-factor sign-in. It takes about a minute with an authenticator app.
      </p>
      <p>
        <a href="/settings#security-h" className="inline-block rounded-md bg-[var(--accent)] px-4 py-2.5 font-medium text-[var(--accent-fg)]">
          Set up two-factor sign-in
        </a>
      </p>
    </section>
  );
}
