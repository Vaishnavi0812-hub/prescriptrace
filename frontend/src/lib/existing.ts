import type { Finding } from "./api";
import type { Med } from "./medications";

/**
 * "Already taking" versus "new today" (ADR-027). Warnings that join a new medicine to one the
 * patient already takes are the ones a single prescription cannot show. Nothing is hidden or
 * downgraded because of this: it only adds a label.
 */
export type Link = "new-with-existing" | "existing-only" | null;

export function linkOf(finding: Finding, meds: Med[]): Link {
  if (!meds.some((m) => m.existing)) return null; // nobody used the option
  const involved = meds.filter((m) => finding.medicines.includes(m.id));
  const existing = involved.filter((m) => m.existing).length;
  if (involved.length === 0 || existing === 0) return null;
  return existing === involved.length ? "existing-only" : "new-with-existing";
}
