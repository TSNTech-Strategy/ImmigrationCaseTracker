import { prisma } from "@/lib/db";
import { inngest } from "@/lib/inngest/client";
import { runRetention } from "@/lib/jobs/retention";

// Daily: delete what the Privacy Policy keeps only for a while (logs, finished deletion requests,
// ended consent records, quota ledgers, deleted-account markers).
export const retention = inngest.createFunction(
  { id: "data-retention", retries: 2, singleton: { mode: "skip" }, triggers: [{ cron: "41 8 * * *" }] },
  async ({ step }) => step.run("retention", () => runRetention(prisma)),
);
