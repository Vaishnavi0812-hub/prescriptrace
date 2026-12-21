import { useSyncExternalStore } from "react";

/**
 * Who is using the app (ADR-027). The checks and warnings are the same for everyone; the role
 * only changes the extra help shown (a nurse gives medicines, a pharmacist dispenses them, a
 * student is learning). A per-device display preference: no account, nothing about a person.
 */
export type Role = "pharmacist" | "nurse" | "student";
export const ROLES: Role[] = ["pharmacist", "nurse", "student"];

const KEY = "prescriptrace.role";
const listeners = new Set<() => void>();
let memory: Role | null = null; // used when storage is blocked

function read(): Role {
  try {
    const raw = localStorage.getItem(KEY) as Role | null;
    if (raw && ROLES.includes(raw)) return raw;
  } catch {
    // storage blocked
  }
  return memory ?? "pharmacist";
}

export function setRole(role: Role): void {
  memory = role;
  try {
    localStorage.setItem(KEY, role);
  } catch {
    // kept for this page view only
  }
  listeners.forEach((l) => l());
}

export const useRole = (): Role =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read,
  );
