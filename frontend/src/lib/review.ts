import { useSyncExternalStore } from "react";

import type { Finding } from "./api";

/**
 * The user's own review of each warning (ADR-027): did they already know it, and what did they
 * decide? Two stores, both on this device only:
 *  - the answers for the current check: sessionStorage, gone when the tab closes;
 *  - usage counts: numbers only (no medicines, no patient details), added only when the user
 *    taps "Finish review". They show honestly how often the app told someone something new.
 */
export type Known = "known" | "new";
export type Decision = "ask" | "asked" | "no_action";
export interface Review {
  known?: Known;
  decision?: Decision;
}
export interface Usage {
  checks: number;
  reviewed: number;
  known: number;
  new: number;
}

const SESSION = "prescriptrace.review.v1";
const USAGE = "prescriptrace.usage.v1";
const NO_USAGE: Usage = { checks: 0, reviewed: 0, known: 0, new: 0 };

interface State {
  /** Which check the answers belong to: another list or patient starts a fresh review. */
  check: string;
  answers: Record<string, Review>;
  finished: boolean;
}
const EMPTY: State = { check: "", answers: {}, finished: false };

function read<T>(storage: () => Storage, key: string, fallback: T): T {
  try {
    const raw = storage().getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(storage: () => Storage, key: string, value: unknown): void {
  try {
    storage().setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked: kept for this page view only
  }
}

let state: State = read(() => sessionStorage, SESSION, EMPTY);
let usage: Usage = read(() => localStorage, USAGE, NO_USAGE);
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

function setState(next: State): void {
  state = next;
  write(() => sessionStorage, SESSION, next);
  emit();
}

/** The same warnings = the same check. Finding ids hold the medicine line ids, so a new list
 *  never inherits old answers. */
export const checkKey = (findings: Finding[]): string => findings.map((f) => f.id).sort().join("|");

export function setReview(check: string, id: string, patch: Review): void {
  const current = state.check === check ? state : { ...EMPTY, check };
  setState({ ...current, answers: { ...current.answers, [id]: { ...current.answers[id], ...patch } } });
}

export function useReview(check: string): { answers: Record<string, Review>; finished: boolean } {
  const s = useSyncExternalStore(subscribe, () => state);
  return s.check === check ? s : EMPTY;
}

/** Add this review's counts to the totals, once. */
export function finishReview(check: string): void {
  if (state.check !== check || state.finished) return;
  const answers = Object.values(state.answers).filter((a) => a.known);
  usage = {
    checks: usage.checks + 1,
    reviewed: usage.reviewed + answers.length,
    known: usage.known + answers.filter((a) => a.known === "known").length,
    new: usage.new + answers.filter((a) => a.known === "new").length,
  };
  write(() => localStorage, USAGE, usage);
  setState({ ...state, finished: true });
}

export const useUsage = (): Usage => useSyncExternalStore(subscribe, () => usage);

export function clearUsage(): void {
  usage = NO_USAGE;
  try {
    localStorage.removeItem(USAGE);
  } catch {
    // nothing stored
  }
  emit();
}

/** Forget the current review (the list was cleared). */
export function clearReview(): void {
  if (state !== EMPTY) setState(EMPTY);
}
