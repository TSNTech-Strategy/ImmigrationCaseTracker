import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkFailureMessage } from "@/lib/cases/policy";
import { fetchCaseStatus } from "../client";
import type { UscisConfig } from "../config";
import { UscisError } from "../errors";
import { clearUscisTokenCache } from "../token";
import { noHistoryBody, tokenBody } from "./fixtures";

/**
 * Every USCIS case-status response code, end to end through the client: what
 * error type it becomes, whether we retry, and the message people see.
 * USCIS readiness plan L3 (DEMO "error handling" category). Sample receipts only.
 */
const config: UscisConfig = { env: "sandbox", baseUrl: "https://api-int.uscis.gov", clientId: "id", clientSecret: "secret" };
const RECEIPT = "EAC9999103402";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

function fake(responses: Response[]) {
  let caseCalls = 0;
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith("/oauth/accesstoken")) return json(200, tokenBody);
    caseCalls += 1;
    const next = responses.shift();
    if (!next) throw new Error("unexpected case-status call");
    return next;
  }) as unknown as typeof fetch;
  return { fetchImpl, caseCalls: () => caseCalls };
}

beforeEach(() => clearUscisTokenCache());

const usErr = { errors: [{ code: "X", message: "USCIS says no" }] };

// status, error kind, retried by the client?, a phrase from the message we show
const TABLE: [number, string, boolean, RegExp][] = [
  [400, "bad_request", false, /on our side/],
  [403, "auth", false, /didn't allow/],
  [404, "not_found", false, /doesn't recognize this receipt number/],
  [422, "bad_request", false, /isn't in USCIS's format/],
  [429, "rate_limited", false, /busy right now/],
  [500, "server", true, /had a problem answering/],
  [502, "server", true, /had a problem answering/],
  [503, "server", true, /unavailable right now/],
  [504, "server", true, /had a problem answering/],
];

describe("USCIS response codes", () => {
  it.each(TABLE)("HTTP %i -> %s (retried: %s)", async (status, kind, retried, message) => {
    const f = fake([json(status, usErr), json(status, usErr)]);
    const err = await fetchCaseStatus(config, RECEIPT, { fetchImpl: f.fetchImpl, backoffMs: 1, maxRetries: 1 }).catch((e) => e);
    expect(err).toBeInstanceOf(UscisError);
    expect(err).toMatchObject({ kind, httpStatus: status });
    expect(f.caseCalls()).toBe(retried ? 2 : 1);
    // USCIS's own words are kept so the app can show them (demo requirement).
    expect(JSON.stringify(err.details)).toContain("USCIS says no");
    expect(checkFailureMessage(err.kind, err.httpStatus)).toMatch(message);
  });

  it("HTTP 401 gets a fresh token and retries once, then reports a sign-in problem", async () => {
    const ok = fake([json(401, {}), json(200, noHistoryBody)]);
    await expect(fetchCaseStatus(config, RECEIPT, { fetchImpl: ok.fetchImpl })).resolves.toMatchObject({ httpStatus: 200 });
    clearUscisTokenCache();
    const bad = fake([json(401, {}), json(401, {})]);
    const err = await fetchCaseStatus(config, RECEIPT, { fetchImpl: bad.fetchImpl }).catch((e) => e);
    expect(err).toMatchObject({ kind: "auth", httpStatus: 401 });
    expect(bad.caseCalls()).toBe(2);
    expect(checkFailureMessage(err.kind, err.httpStatus)).toMatch(/couldn't sign in to USCIS/);
  });

  it("a 503 that recovers is a success, not an error", async () => {
    const f = fake([json(503, {}), json(200, noHistoryBody)]);
    await expect(fetchCaseStatus(config, RECEIPT, { fetchImpl: f.fetchImpl, backoffMs: 1 })).resolves.toMatchObject({ httpStatus: 200, attempts: 2 });
  });

  it("an unreadable 200 is a bad response", async () => {
    const f = fake([new Response("<html>", { status: 200, headers: { "content-type": "text/html" } })]);
    const err = await fetchCaseStatus(config, RECEIPT, { fetchImpl: f.fetchImpl }).catch((e) => e);
    expect(err).toMatchObject({ kind: "bad_response" });
    expect(checkFailureMessage(err.kind)).toMatch(/not in the form we expected/);
  });
});
