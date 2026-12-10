import "server-only";
import { assertRealUscisInProduction, getUscisConfig, isMockUscis } from "./config";
import { fetchCaseStatus, type CaseStatusResult } from "./client";
import { mockFetchCaseStatus } from "./mock";

export * from "./errors";
export type { CaseStatusSnapshot, ReportedDate } from "./normalize";
export type { CaseStatusResult } from "./client";
export { isMockUscis, isUscisConfigured, assertRealUscisInProduction } from "./config";

export type UscisCallReport = { kind: "case_status" | "token"; httpStatus: number | null };

export type UscisClient = {
  mode: "mock" | "sandbox" | "production";
  getCaseStatus(receipt: string, opts?: { onCall?: (call: UscisCallReport) => void; interactive?: boolean }): Promise<CaseStatusResult>;
};

// DEMO 3: one server-only entry point (line 1). Sandbox vs production is configuration, not code.
/** The one entry point app code uses. Mock vs real is decided by env only. */
export function getUscisClient(): UscisClient {
  assertRealUscisInProduction();
  if (isMockUscis()) return { mode: "mock", getCaseStatus: mockFetchCaseStatus };
  const config = getUscisConfig();
  // Interactive checks (someone waiting on the page) get a shorter timeout and at most one retry:
  // at worst about 20 seconds instead of 40.
  return {
    mode: config.env,
    getCaseStatus: (receipt, opts) =>
      fetchCaseStatus(config, receipt, { onCall: opts?.onCall, ...(opts?.interactive ? { timeoutMs: 8_000, maxRetries: 1 } : {}) }),
  };
}
