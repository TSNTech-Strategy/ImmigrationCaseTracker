import { describe, expect, it } from "vitest";
import { checkFailureMessage, cooldownRemainingMs, formatWait, nextCheckAfterFailure, startOfUtcDay, uscisDailyBudget, uscisErrorText } from "../policy";
import { isSandboxReceipt, SANDBOX_STAGING_RECEIPTS } from "@/lib/receipt";

const t = new Date("2026-11-05T15:00:00Z");

describe("policy", () => {
  it("cooldown is 10 minutes", () => {
    expect(cooldownRemainingMs(null, t)).toBe(0);
    expect(cooldownRemainingMs(new Date(t.getTime() - 4 * 60_000), t)).toBe(6 * 60_000);
    expect(cooldownRemainingMs(new Date(t.getTime() - 11 * 60_000), t)).toBe(0);
  });
  it("backs off 1h, 2h, 4h … max 24h, spread ±10%, never sooner than Retry-After", () => {
    const h = (n: number, o: Parameters<typeof nextCheckAfterFailure>[2] = {}) => (nextCheckAfterFailure(t, n, { random: () => 0.5, ...o }).getTime() - t.getTime()) / 3600_000;
    expect([1, 2, 3, 6, 20].map((n) => h(n))).toEqual([1, 2, 4, 24, 24]);
    expect(h(1, { random: () => 0 })).toBeCloseTo(0.9);
    expect(h(1, { random: () => 1 })).toBeCloseTo(1.1);
    expect(h(1, { retryAfterSeconds: 3 * 3600 })).toBe(3);
    expect(h(3, { retryAfterSeconds: 60 })).toBe(4);
  });
  it("explains 400, 403 and unreadable answers differently from a bad receipt", () => {
    expect(checkFailureMessage("bad_request", 422)).toMatch(/isn't in USCIS's format/);
    expect(checkFailureMessage("bad_request", 400)).toMatch(/on our side/);
    expect(checkFailureMessage("auth", 403)).toMatch(/didn't allow/);
    expect(checkFailureMessage("auth", 401)).toMatch(/couldn't sign in/);
    expect(checkFailureMessage("bad_response", 200)).toMatch(/not in the form we expected/);
  });
  it("UTC day start", () => {
    expect(startOfUtcDay(t).toISOString()).toBe("2026-11-05T00:00:00.000Z");
  });
  it("budget from env with safe default", () => {
    expect(uscisDailyBudget({})).toBe(800);
    expect(uscisDailyBudget({ USCIS_DAILY_BUDGET: "50" })).toBe(50);
    expect(uscisDailyBudget({ USCIS_DAILY_BUDGET: "-3" })).toBe(800);
  });
  it("friendly failure messages", () => {
    expect(checkFailureMessage("timeout")).toMatch(/couldn't be reached/);
    expect(checkFailureMessage("sandbox_only")).toMatch(/sample receipt/);
  });
  it("a distinct message for each response the Case Status API documents", () => {
    expect(checkFailureMessage("auth", 401)).toMatch(/couldn't sign in to USCIS/);
    // 404 also covers people protected under 8 U.S.C. 1367: point to the Contact Center.
    expect(checkFailureMessage("not_found", 404)).toMatch(/doesn't recognize.*1-800-375-5283/);
    expect(checkFailureMessage("bad_request", 422)).toMatch(/3 letters followed by 10 digits/);
    expect(checkFailureMessage("rate_limited", 429)).toMatch(/busy/);
    expect(checkFailureMessage("server", 503)).toMatch(/unavailable right now/);
    expect(checkFailureMessage("server", 500)).toMatch(/had a problem/);
  });
  it("quotes USCIS's own message", () => {
    expect(uscisErrorText(404, "Case Status Online does not recognize the receipt number entered.")).toBe(
      'USCIS said (HTTP 404): "Case Status Online does not recognize the receipt number entered."',
    );
    expect(uscisErrorText(null, "down")).toBe('USCIS said: "down"');
    expect(uscisErrorText(503, null)).toBeNull();
  });
  it("formats waits", () => {
    expect(formatWait(30_000)).toBe("about a minute");
    expect(formatWait(6 * 60_000)).toBe("6 minutes");
  });
  it("recognises sandbox receipts, plus configured extras", () => {
    expect(isSandboxReceipt("eac9999103402", {})).toBe(true);
    expect(isSandboxReceipt("IOE0912345678", {})).toBe(false);
    expect(isSandboxReceipt("IOE0912345678", { USCIS_SANDBOX_EXTRA_RECEIPTS: "WAC1, ioe0912345678" })).toBe(true);
  });
  it("allows all 50 staging receipts USCIS publishes, and nothing near them", () => {
    const all = [...SANDBOX_STAGING_RECEIPTS.withHistory, ...SANDBOX_STAGING_RECEIPTS.withoutHistory];
    expect(new Set(all).size).toBe(50);
    expect(all.every((r) => isSandboxReceipt(r, {}))).toBe(true);
    expect(isSandboxReceipt("lin9999106498", {})).toBe(true);
    expect(isSandboxReceipt("EAC9999103499", {})).toBe(false);
  });
});
