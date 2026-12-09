import Link from "next/link";
import { prisma } from "@/lib/db";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CaseInsights } from "@/components/case-insights";
import { requireUser } from "@/lib/auth/session";
import { caseService } from "@/lib/cases";
import type { ActivityWindow } from "@/lib/insights";
import { insightsService } from "@/lib/insights-service";

export const metadata: Metadata = { title: "Case insights · CasePingo" };

const windowOf = (v: unknown): ActivityWindow | null => (v === "day" || v === "month" || v === "year" ? v : null);
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

export default async function CaseInsightsPage({ params, searchParams }: PageProps<"/cases/[id]/insights">) {
  const { id } = await params;
  const user = await requireUser(`/cases/${id}/insights`);
  const c = await caseService().getCase(user.id, id);
  if (!c) notFound(); // also for other people's cases
  const sp = await searchParams;
  const win = windowOf(sp.window);
  const kind = one(sp.kind);
  const officeCode = one(sp.office)?.toUpperCase() ?? null;
  const base = `/cases/${c.id}/insights`;
  // Links keep the other choices: a new window resets the highlighted category.
  const href = (p: { window?: ActivityWindow; kind?: string; office?: string }, anchor: string) => {
    const q = new URLSearchParams();
    const w = p.window ?? win;
    if (w) q.set("window", w);
    const k = p.window ? p.kind : (p.kind ?? kind);
    if (k) q.set("kind", k);
    const o = p.office ?? officeCode;
    if (o) q.set("office", o);
    return `${base}?${q.toString()}#${anchor}`;
  };
  const data = await insightsService().forCase(c, user.id);
  const es = user.locale === "es";
  const optedIn = (await prisma.user.findUnique({ where: { id: user.id }, select: { insightsOptIn: true } }))?.insightsOptIn ?? false;
  return (
    <>
      <Link href={`/cases/${c.id}`} className="text-sm underline underline-offset-2">
        ← {c.nickname ?? c.receiptMasked}
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{es ? "Cómo va este caso comparado con otros" : "How this case compares"}</h1>
        <p className="font-mono text-sm text-[var(--muted)]">{[c.formType, c.receiptMasked].filter(Boolean).join(" · ")}</p>
      </div>
      <CaseInsights data={data} es={es} window={win} kind={kind} office={officeCode} href={href} />
      <p className="text-sm text-[var(--muted)]">
        {optedIn
          ? es
            ? "Sus propios casos cuentan para estos totales anónimos. Puede desactivarlo en Configuración."
            : "Your own cases count toward these anonymous totals. You can turn this off in Settings."
          : es
            ? "Estos totales vienen solo de personas que eligieron participar. Sus casos no cuentan salvo que lo active en Configuración."
            : "These totals come only from people who chose to take part. Your cases don't count unless you turn it on in Settings."}{" "}
        <Link href="/settings#insights-h" className="underline underline-offset-2">
          {es ? "Configuración" : "Settings"}
        </Link>
      </p>
    </>
  );
}
