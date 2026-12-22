import type { Instrumentation } from "next";

/**
 * Every server error (pages, route handlers, server actions, the proxy) is reported to the operator
 * alerts in src/lib/alerts.ts: an email to ALERT_EMAILS / ADMIN_EMAILS in production, at most one per
 * route and error kind an hour. Only the route pattern is sent, never the link that was opened.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportRequestError } = await import("@/lib/alerts");
  await reportRequestError(err, request, context);
};
