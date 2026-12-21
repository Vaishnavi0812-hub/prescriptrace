import { useSyncExternalStore } from "react";

/** A small value kept in browser storage and shared between components. */
export interface Persisted<T> {
  get: () => T;
  set: (next: T) => void;
  use: () => T;
}

export function persisted<T>(area: "local" | "session", key: string, empty: T): Persisted<T> {
  const storage = () => (area === "local" ? localStorage : sessionStorage);
  let value = empty;
  try {
    const raw = storage().getItem(key);
    if (raw) value = JSON.parse(raw) as T;
  } catch {
    // storage blocked or unreadable: start empty
  }
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };
  const get = () => value;
  return {
    get,
    set: (next) => {
      value = next;
      try {
        if (next === empty) storage().removeItem(key);
        else storage().setItem(key, JSON.stringify(next));
      } catch {
        // kept for this page view only
      }
      listeners.forEach((l) => l());
    },
    use: () => useSyncExternalStore(subscribe, get),
  };
}
