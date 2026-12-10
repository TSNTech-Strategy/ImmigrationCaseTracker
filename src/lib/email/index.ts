import { consoleDriver } from "./console";
import { smtpDriver } from "./smtp";
import type { EmailDriver } from "./types";
import { footerDriver } from "./footer";

export type { EmailDriver, EmailMessage } from "./types";

export function getEmailDriver(): EmailDriver {
  // Every email ends with the company's name (and postal address once set).
  return footerDriver(process.env.SMTP_HOST ? smtpDriver : consoleDriver);
}
