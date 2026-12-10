import Link from "next/link";
import { PORTAL_LINK_DAYS } from "@/lib/firms/portal";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { firmCaseService, documentRequestService, firmDocumentService, firmTaskService, firmUpdateService } from "@/lib/firms";
import { TaskTable } from "../../tasks/task-list";
import { DocumentTable } from "../../documents/document-table";
import { DocumentUploadForm } from "../../documents/upload-form";
import { ACCEPT, DOCUMENT_KINDS, DOCUMENT_VISIBILITY } from "@/lib/firms/documents";

import { CopyLink } from "@/components/copy-link";
import { LocalTime } from "@/components/local-time";
import { ArchiveClientForm, EditClientForm } from "../forms";
import { setClientPortalAction } from "../actions";
import { COUNTRIES, countryName, maskANumber } from "@/lib/firms/profile";
import { FirmCaseList } from "../../cases/case-list";

export const metadata: Metadata = { title: "Client · CasePingo" };

const NOTICES: Record<string, string> = {
  created: "Client added. Now add their case.",
  portal_on: "Status page turned on. Copy the link and send it to your client.",
  portal_new: "New link made. The old link no longer works.",
  portal_renew: "Link renewed. It works for another 90 days.",
  portal_off: "Status page turned off. The link no longer works.",
};
const ERRORS: Record<string, string> = { portal_error: "That didn't work. Try again." };

function PortalButton({ clientId, portal, children, primary }: { clientId: string; portal: "on" | "off" | "new" | "renew"; children: string; primary?: boolean }) {
  return (
    <form action={setClientPortalAction}>
      <input type="hidden" name="clientId" value={clientId} />
      <input type="hidden" name="portal" value={portal} />
      <button
        type="submit"
        className={primary ? "rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]" : "rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium hover:border-[var(--accent)]"}
      >
        {children}
      </button>
    </form>
  );
}

type ClientForForm = {
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  dateOfBirth: string | null;
  countryOfBirth: string | null;
  citizenship: string | null;
  aNumber: string | null;
  email: string | null;
  phone: string | null;
  externalRef: string | null;
  locale: string;
  updatesConsentAt: Date | null;
};

/** Form values; clients added before first/last names existed get theirs split from the full name. */
function initialValues(c: ClientForForm) {
  const parts = c.displayName.trim().split(/\s+/);
  const first = c.firstName ?? (parts.length > 1 ? parts.slice(0, -1).join(" ") : c.displayName);
  const last = c.lastName ?? (parts.length > 1 ? parts[parts.length - 1]! : "");
  return {
    firstName: first,
    lastName: last,
    dateOfBirth: c.dateOfBirth ?? "",
    countryOfBirth: c.countryOfBirth ?? "",
    citizenship: c.citizenship ?? "",
    aNumber: c.aNumber ?? "",
    email: c.email ?? "",
    phone: c.phone ?? "",
    externalRef: c.externalRef ?? "",
    locale: c.locale,
    updatesConsent: Boolean(c.updatesConsentAt),
  };
}

export default async function ClientPage({ params, searchParams }: PageProps<"/firm/clients/[id]">) {
  const { id } = await params;
  const user = await requireUser(`/firm/clients/${id}`);
  const data = await firmCaseService().getClient(user.id, id);
  if (!data) notFound();
  const { ctx, client } = data;
  const { notice } = await searchParams;
  const message = typeof notice === "string" ? NOTICES[notice] : undefined;
  const error = typeof notice === "string" ? ERRORS[notice] : undefined;
  const portalUrl = firmUpdateService().portalUrl(client);
  const clientTasks = await firmTaskService().list(user.id, { scope: "team", status: "active", clientId: client.id });
  const docs = await firmDocumentService().list(user.id, { clientId: client.id });
  const requests = await documentRequestService().list(user.id, { status: "OPEN", clientId: client.id });
  const canArchive = ctx.membership.role !== "STAFF";

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <Link href="/firm/clients" className="text-sm underline underline-offset-2">
        ← Clients
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {client.displayName}
          {client.archivedAt && <span className="ml-2 align-middle text-sm font-normal text-[var(--muted)]">(archived)</span>}
        </h1>
        {!client.archivedAt && (
          <Link href={`/firm/cases/new?client=${client.id}`} className="rounded-md bg-[var(--accent)] px-4 py-2 font-medium text-[var(--accent-fg)]">
            Add a case
          </Link>
        )}
      </div>
      {message && (
        <p role="status" className="rounded-md border border-[var(--success)] px-3 py-2 text-sm text-[var(--success)]">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md border border-[var(--danger)] px-3 py-2 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}

      <dl className="grid gap-x-6 gap-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-sm sm:grid-cols-3">
        {[
          ["Country of birth", countryName(client.countryOfBirth)],
          ["Citizenship", countryName(client.citizenship)],
          ["A-Number", maskANumber(client.aNumberLast4)],
          ["Email", client.email],
          ["Phone", client.phone],
          ["Language", client.locale === "es" ? "Español" : "English"],
          ["Reference", client.externalRef],
          ["Case updates by email", client.updatesConsentAt ? "Agreed" : "Not agreed"],
        ].map(([k, val]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[var(--muted)]">{k}</dt>
            <dd className="truncate font-medium">{val ?? <span className="font-normal text-[var(--muted)]">Not recorded</span>}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="client-cases-h" className="flex flex-col gap-3">
        <h2 id="client-cases-h" className="text-lg font-semibold">
          Cases
        </h2>
        <FirmCaseList cases={client.cases.map((c) => ({ ...c, client: null }))} empty="No cases for this client yet." />
      </section>

      <section aria-labelledby="client-tasks-h" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="client-tasks-h" className="text-lg font-semibold">
            Open tasks
          </h2>
          <Link href={`/firm/tasks/new?client=${client.id}`} className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium hover:border-[var(--accent)]">
            New task
          </Link>
        </div>
        {clientTasks && clientTasks.tasks.length > 0 ? (
          <TaskTable tasks={clientTasks.tasks} today={clientTasks.today} back={`/firm/clients/${client.id}`} compact />
        ) : (
          <p className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--muted)]">No open tasks for this client.</p>
        )}
      </section>

      <section aria-labelledby="docs-h" className="flex scroll-mt-24 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="docs-h" className="text-lg font-semibold">
            Documents <span className="text-base font-normal tabular-nums text-[var(--muted)]">{docs?.documents.length ?? 0}</span>
          </h2>
          <Link href={`/firm/documents/requests/new?client=${client.id}`} className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm font-medium hover:border-[var(--accent)]">
            Request documents from the client
          </Link>
        </div>
        {requests && requests.requests.length > 0 && (
          <ul className="flex flex-col gap-2">
            {requests.requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm">
                <Link href={`/firm/documents/requests/${r.id}`} className="font-medium hover:underline">
                  Request: {r.title}
                </Link>
                <span className="text-xs text-[var(--muted)]">
                  {r.progress.requiredAccepted} of {r.progress.required} accepted
                  {r.progress.uploaded > 0 && <strong className="ml-2 font-semibold text-[var(--st-action)]">{r.progress.uploaded} to review</strong>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {docs && docs.documents.length > 0 && <DocumentTable documents={docs.documents} back={`/firm/clients/${client.id}`} userId={user.id} isManager={ctx.membership.role !== "STAFF"} showLink={false} />}
        {docs?.storageReady ? (
          <DocumentUploadForm accept={ACCEPT} kinds={Object.entries(DOCUMENT_KINDS).map(([value, label]) => ({ value, label }))} visibilities={Object.entries(DOCUMENT_VISIBILITY).map(([value, label]) => ({ value, label }))} fixed={{ clientId: client.id }} />
        ) : (
          <p className="text-sm text-[var(--muted)]">File storage isn&apos;t set up on this site.</p>
        )}
      </section>

      <section aria-labelledby="client-details-h" className="flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 id="client-details-h" className="text-lg font-semibold">
          Client details
        </h2>
        <EditClientForm
          clientId={client.id}
          initial={initialValues(client)}
          countries={COUNTRIES}
          canSeeSensitive={data.canSeeSensitive}
        />
        {client.updatesConsentAt && (
          <p className="text-xs text-[var(--muted)]">
            Update agreement recorded <LocalTime iso={client.updatesConsentAt.toISOString()} />.
          </p>
        )}
      </section>

      <section aria-labelledby="status-page-h" className="flex scroll-mt-24 flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 id="status-page-h" className="text-lg font-semibold">
          Client status page
        </h2>
        <p className="text-sm text-[var(--muted)]">
          A private page your client can open any time, in English or Spanish: where each case stands and what comes next, the documents you&apos;ve asked for (with upload buttons), and the files you&apos;ve shared with them. It shows your firm&apos;s logo. No sign-in: anyone with the link can see it, so send it only to your client. It never shows full receipt numbers.
        </p>
        {portalUrl ? (
          <>
            <CopyLink url={portalUrl} label="Link to send your client" />
            {(() => {
              const until = client.portalIssuedAt ? new Date(client.portalIssuedAt.getTime() + PORTAL_LINK_DAYS * 86_400_000) : null;
              const expired = !until || until <= new Date();
              return (
                <p className={`text-sm ${expired ? "text-[var(--danger)]" : "text-[var(--muted)]"}`}>
                  {expired ? (
                    "This link has expired, so your client can't open it. Renew it to send it again."
                  ) : (
                    <>
                      Works until <LocalTime iso={until.toISOString()} />. Links last {PORTAL_LINK_DAYS} days; renew to keep the same link.
                    </>
                  )}
                </p>
              );
            })()}
            <div className="flex flex-wrap gap-2">
              <a href={portalUrl} target="_blank" rel="noopener noreferrer" className="rounded-md border border-[var(--border)] px-4 py-2 text-sm font-medium hover:border-[var(--accent)]">
                Open the page
              </a>
              <PortalButton clientId={client.id} portal="renew">
                Renew for 90 days
              </PortalButton>
              <PortalButton clientId={client.id} portal="new">
                Make a new link
              </PortalButton>
              <PortalButton clientId={client.id} portal="off">
                Turn off
              </PortalButton>
            </div>
            <p className="text-xs text-[var(--muted)]">A new link stops the old one from working. Use it if the link reached the wrong person.</p>
          </>
        ) : (
          <div>
            <PortalButton clientId={client.id} portal="on" primary>
              Turn on the status page
            </PortalButton>
          </div>
        )}
      </section>

      {canArchive && (
        <section aria-labelledby="archive-h" className="flex flex-col gap-2 rounded-lg border border-[var(--border)] p-5">
          <h2 id="archive-h" className="text-lg font-semibold">
            {client.archivedAt ? "Restore" : "Archive"}
          </h2>
          <p className="text-sm text-[var(--muted)]">
            Archiving hides the client from your list and stops new cases for them. Existing cases keep being tracked until
            you remove them or withdraw consent.
          </p>
          <ArchiveClientForm clientId={client.id} archived={Boolean(client.archivedAt)} />
        </section>
      )}
    </div>
  );
}
