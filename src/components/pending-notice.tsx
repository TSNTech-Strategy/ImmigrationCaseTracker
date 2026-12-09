import { isUscisLive, PENDING_STATEMENT } from "@/lib/launch";

/**
 * Site-wide notice while USCIS production access is pending: what CasePingo is today, said plainly,
 * so nobody thinks live USCIS checking is available yet. Disappears when USCIS_ENV=production.
 */
export function PendingNotice() {
  if (isUscisLive()) return null;
  return (
    <div role="note" className="border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-center text-sm text-[var(--foreground)]">
      {PENDING_STATEMENT} Until then, checks use USCIS&apos;s test system, which only knows USCIS&apos;s sample receipts.
    </div>
  );
}
