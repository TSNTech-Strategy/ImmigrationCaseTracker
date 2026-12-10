/** Package 9 of the USCIS readiness plan: API details the demo and production rely on. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isValidReceiptNumber, maskReceiptNumber } from "../receipt";
import { getUscisConfig } from "../uscis/config";
import { consoleDriver } from "../email/console";
import { receiptsInText } from "../firms/import";

const creds = { USCIS_CLIENT_ID: "id", USCIS_CLIENT_SECRET: "secret" };

describe("receipt formats in USCIS's spec", () => {
  it("accepts 3 letters and 10 digits, or 3 letters, an asterisk and 9 digits", () => {
    expect(isValidReceiptNumber("EAC9999103402")).toBe(true);
    expect(isValidReceiptNumber("eac*999910340")).toBe(true);
    expect(isValidReceiptNumber("EAC*99991034")).toBe(false);
    expect(isValidReceiptNumber("EAC**99910340")).toBe(false);
    expect(maskReceiptNumber("EAC*999910340")).toBe("EAC*******340");
    expect(receiptsInText("Receipts: EAC*999910340 and IOE 0912345601")).toEqual(["EAC*999910340", "IOE0912345601"]);
  });
});

describe("production settings", () => {
  it("require the production endpoint over https", () => {
    expect(() => getUscisConfig({ ...creds, USCIS_ENV: "production" })).toThrow(/USCIS_BASE_URL is required/);
    expect(() => getUscisConfig({ ...creds, USCIS_ENV: "production", USCIS_BASE_URL: "https://api-int.uscis.gov/" })).toThrow(/sandbox endpoint/);
    expect(() => getUscisConfig({ ...creds, USCIS_ENV: "production", USCIS_BASE_URL: "http://api.uscis.gov" })).toThrow(/https/);
    expect(getUscisConfig({ ...creds, USCIS_ENV: "production", USCIS_BASE_URL: "https://api.uscis.gov/" }).baseUrl).toBe("https://api.uscis.gov");
  });
});

describe("email without SMTP", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  it("never writes email contents to the logs of a deployed site", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("VERCEL_ENV", "production");
    await consoleDriver.send({ to: "maria@example.com", subject: "Case update", body: "Maria Lopez: Case Was Approved" });
    expect(log).not.toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/maria|Approved/i);
  });
});
