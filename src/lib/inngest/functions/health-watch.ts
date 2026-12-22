import { sendAlert } from "@/lib/alerts";
import { inngest } from "@/lib/inngest/client";
import { healthAlerts } from "@/lib/jobs/health-watch";
import { liveSystemStatus } from "@/lib/system-status-live";

// Every 15 minutes: the same checks as /api/health and the public status page, and an alert email
// when a part is down. An outside uptime monitor on /api/health is still worth having: if the
// whole site is down, this job can't run either (see docs/DEPLOY.md).
export const healthWatch = inngest.createFunction(
  { id: "health-watch", retries: 1, singleton: { mode: "skip" }, triggers: [{ cron: "*/15 * * * *" }] },
  async ({ step }) =>
    step.run("check-health", async () => {
      const alerts = healthAlerts(await liveSystemStatus());
      const outcomes = await Promise.all(alerts.map((a) => sendAlert(a)));
      return { problems: alerts.map((a) => a.title), sent: outcomes.filter((o) => o.sent).length };
    }),
);
