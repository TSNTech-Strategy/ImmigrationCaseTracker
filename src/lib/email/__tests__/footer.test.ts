import { describe, expect, it } from "vitest";
import { companyFooter, footerDriver, withCompanyFooter } from "../footer";
import type { EmailMessage } from "../types";

describe("company footer on every email", () => {
  it("names the company, and adds the postal address once set", () => {
    expect(companyFooter({})).toBe("CasePingo is operated by TSN TECH & STRATEGY NETWORK LLC.");
    expect(companyFooter({ COMPANY_POSTAL_ADDRESS: "1 Main St, Austin, TX 78701" })).toBe("CasePingo is operated by TSN TECH & STRATEGY NETWORK LLC, 1 Main St, Austin, TX 78701.");
  });
  it("adds it once, to the text and the HTML, through the driver", async () => {
    const sent: EmailMessage[] = [];
    const d = footerDriver({ name: "console", send: async (m) => void sent.push(m) });
    await d.send({ to: "a@test.dev", subject: "s", body: "Hello", html: "<html><body><p>Hello</p></body></html>" });
    expect(sent[0]!.body).toMatch(/Hello\n\nCasePingo is operated by TSN TECH & STRATEGY NETWORK LLC/);
    expect(sent[0]!.html).toMatch(/TSN TECH &amp; STRATEGY NETWORK LLC.*<\/body>/);
    expect(withCompanyFooter(sent[0]!).body.match(/operated by/g)).toHaveLength(1);
  });
});
