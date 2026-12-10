import type { EmailDriver } from "./types";

// Development default: prints instead of sending (no SMTP_HOST set).
export const consoleDriver: EmailDriver = {
  name: "console",
  async send({ to, subject, body, fromName, replyTo }) {
    // On a deployed site without SMTP, never write email contents (names, case details, links) to logs.
    if (process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview") {
      console.warn(`[email:console] not sent (no SMTP_HOST set): subject=${JSON.stringify(subject)}`);
      return;
    }
    console.log(`[email:console] to=${to}${fromName ? ` from=${JSON.stringify(fromName)}` : ""}${replyTo ? ` replyTo=${replyTo}` : ""} subject=${JSON.stringify(subject)}\n${body}\n`);
  },
};
