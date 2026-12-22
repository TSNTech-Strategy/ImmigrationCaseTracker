import { sendAlert } from "@/lib/alerts";
import { inngest } from "@/lib/inngest/client";

/** What Inngest sends when any function in this app has failed after all its retries. */
type FunctionFailed = { function_id?: string; run_id?: string; error?: { name?: string; message?: string } };

// A background job that failed after all its retries (a crash, not a USCIS error the check already
// handles) sends an alert instead of only showing up in the Inngest dashboard.
export const failureAlerts = inngest.createFunction(
  { id: "failure-alerts", retries: 1, triggers: [{ event: "inngest/function.failed" }] },
  async ({ event, step }) => {
    const d = (event.data ?? {}) as FunctionFailed;
    const fn = d.function_id ?? "unknown";
    if (fn.endsWith("failure-alerts")) return { skipped: "own failure" }; // never alert about alerting in a loop
    return step.run("send-alert", () =>
      sendAlert({
        source: "background job",
        title: `Background job failed: ${fn}`,
        detail: [d.error?.name, d.error?.message, d.run_id ? `Run: ${d.run_id}` : ""].filter(Boolean).join("\n"),
        key: `job:${fn}`,
      }),
    );
  },
);
