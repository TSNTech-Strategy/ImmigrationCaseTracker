import { SITE } from "@/lib/site";
import type { EmailDriver, EmailMessage } from "./types";

/**
 * Every email names the company that sends it, and its postal address once set
 * (COMPANY_POSTAL_ADDRESS), as CAN-SPAM requires for promotional emails such as trial reminders.
 */
export function companyFooter(env: Record<string, string | undefined> = process.env): string {
  const address = env.COMPANY_POSTAL_ADDRESS?.trim();
  return `${SITE.name} is operated by ${SITE.company}${address ? `, ${address}` : ""}.`;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function withCompanyFooter(m: EmailMessage, env: Record<string, string | undefined> = process.env): EmailMessage {
  const footer = companyFooter(env);
  if (m.body.includes(footer)) return m;
  return {
    ...m,
    body: `${m.body}\n\n${footer}`,
    ...(m.html ? { html: m.html.replace(/<\/body>/i, `<p style="color:#64748b;font-size:14px">${escapeHtml(footer)}</p></body>`) } : {}),
  };
}

export const footerDriver = (d: EmailDriver): EmailDriver => ({ name: d.name, send: (m) => d.send(withCompanyFooter(m)) });
