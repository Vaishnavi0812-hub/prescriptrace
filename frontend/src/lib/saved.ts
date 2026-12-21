import { useSyncExternalStore } from "react";

import type { CheckResponse, PatientContext } from "./api";
import type { Med } from "./medications";
import { apiContext } from "./patient";

/**
 * Saved checks: OPT-IN, kept only in this browser (localStorage), never sent anywhere.
 * What is saved: the medicine list as entered, the optional patient details (age group,
 * pregnancy, kidney, liver) and the headline counts. No names or ID numbers exist to save.
 */

const KEY = "prescriptrace.saved.v1";
const LIMIT = 30;

export interface SavedCheck {
  id: string;
  savedAt: string; // ISO time
  meds: Med[];
  context: PatientContext;
  summary: { headline: string; needsAttention: number; worthChecking: number; alerts: number };
}

let cache: SavedCheck[] = read();
const listeners = new Set<() => void>();

function read(): SavedCheck[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SavedCheck[]) : [];
  } catch {
    return [];
  }
}

function write(next: SavedCheck[]): boolean {
  cache = next;
  listeners.forEach((l) => l());
  try {
    if (next.length) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false; // storage blocked: kept for this page view only
  }
}

export function useSavedChecks(): SavedCheck[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => cache,
  );
}

export function saveCheck(meds: Med[], context: PatientContext, result: CheckResponse): SavedCheck {
  const alerts = new Set(result.recalls.flags.filter((f) => f.level !== "info").map((f) => f.medicine_id)).size;
  const entry: SavedCheck = {
    id: `s${Date.now().toString(36)}`,
    savedAt: new Date().toISOString(),
    meds: meds.filter((m) => m.status === "resolved" && m.picked).map((m) => ({ ...m, candidates: [] })),
    context,
    summary: {
      headline: result.summary.headline,
      needsAttention: result.summary.needs_attention,
      worthChecking: result.summary.worth_checking,
      alerts,
    },
  };
  write([entry, ...cache].slice(0, LIMIT));
  return entry;
}

export const deleteSaved = (id: string): void => void write(cache.filter((c) => c.id !== id));
export const deleteAllSaved = (): void => void write([]);

/** Same medicines (by ingredients and batch) and same patient details as an existing save? */
export function findSame(meds: Med[], context: PatientContext): SavedCheck | undefined {
  const sig = (ms: Med[], c: PatientContext) =>
    JSON.stringify([
      ms.map((m) => `${m.picked?.ingredients.join("+")}@${m.batch}${m.existing ? "*" : ""}`).sort(),
      [c.age_group, c.pregnant, c.renal, c.hepatic],
      apiContext(c),
      (c.allergies ?? []).map((a) => a.ingredients.join("+")).sort(),
    ]);
  const target = sig(meds.filter((m) => m.picked), context);
  return cache.find((c) => sig(c.meds, c.context) === target);
}
