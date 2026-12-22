import type { SystemStatus } from "@/lib/system-status";
import type { Alert } from "@/lib/alerts";

/**
 * The health watch (every 15 minutes, production only) turns the live system status into alerts:
 * any part that is down, or scheduled checks running behind. "Degraded" USCIS answers aren't
 * alerted: USCIS's own test system closes at night and on weekends, and checks retry by themselves.
 */
export function healthAlerts(status: SystemStatus): Alert[] {
  return status.components
    .filter((c) => c.level === "down" || (c.key === "jobs" && c.level === "degraded"))
    .map((c) => ({
      source: "health watch",
      title: `${c.name}: ${c.level === "down" ? "down" : "behind schedule"}`,
      detail: c.detail,
      key: `health:${c.key}:${c.level}`,
    }));
}
