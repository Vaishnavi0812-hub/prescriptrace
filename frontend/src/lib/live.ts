import { useSyncExternalStore } from "react";

import { API_BASE } from "./api";
import type { Med } from "./medications";
import type { SavedCheck } from "./saved";

/**
 * Live alert watch. One Server-Sent Events connection per app; the server pushes each new
 * official alert as soon as its scheduled (or requested) check finds it. Matching against the
 * user's medicines happens HERE, on the device: the server never learns what anyone takes.
 */

export interface LiveAlert {
  id: number;
  region: "IN" | "US" | string;
  classification: string | null;
  product_description: string;
  lot_info: string | null;
  reason: string | null;
  firm: string | null;
  report_date: string | null;
  first_seen_at: string | null;
  is_new: boolean;
  ingredients: { rxcui: string; name: string }[];
  brands: string[];
  dataset: string;
  dataset_name: string;
  record_id: string;
  url: string | null;
}

export interface LiveStatus {
  source: string;
  checking: boolean;
  last_check_at: string | null;
  last_new: number | null;
  last_error: string | null;
  next_check_at: string | null;
  interval_hours: number;
}

export type Connection = "connecting" | "live" | "offline";

interface State {
  connection: Connection;
  status: LiveStatus | null;
  incoming: LiveAlert[]; // arrived live during this visit, newest first
}

let state: State = { connection: "connecting", status: null, incoming: [] };
const listeners = new Set<() => void>();
let source: EventSource | null = null;
let onAlert: ((alert: LiveAlert) => void) | null = null;

function set(patch: Partial<State>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function connect(): void {
  if (source) return;
  if (typeof EventSource === "undefined") {
    if (state.connection !== "offline") set({ connection: "offline" }); // only on a change
    return;
  }
  source = new EventSource(`${API_BASE}/api/v1/live/stream`);
  source.onopen = () => set({ connection: "live" });
  source.onerror = () => set({ connection: source?.readyState === EventSource.CLOSED ? "offline" : "connecting" });
  source.addEventListener("status", (e) => set({ status: JSON.parse((e as MessageEvent<string>).data) as LiveStatus }));
  source.addEventListener("alert", (e) => {
    const alert = { ...(JSON.parse((e as MessageEvent<string>).data) as LiveAlert), is_new: true };
    if (state.incoming.some((a) => a.id === alert.id)) return;
    set({ incoming: [alert, ...state.incoming].slice(0, 100) });
    onAlert?.(alert);
  });
}

/** Subscribe to the live feed (connects on first use; EventSource reconnects by itself). */
// Stable function: React re-subscribes whenever this identity changes.
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  queueMicrotask(connect); // not during React's subscribe call itself
  return () => listeners.delete(listener);
}
const snapshot = () => state;

export function useLive(): State {
  return useSyncExternalStore(subscribe, snapshot);
}

/** Called for every live alert (e.g. to show a notification when it matches a medicine). */
export function setAlertHandler(handler: ((alert: LiveAlert) => void) | null): void {
  onAlert = handler;
}

export async function requestCheckNow(): Promise<{ started: boolean; reason?: string }> {
  const response = await fetch(`${API_BASE}/api/v1/live/refresh`, { method: "POST" });
  if (response.status === 429) return { started: false, reason: "rate" };
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as { started: boolean; reason?: string };
}

export async function fetchRecent(region: string | null, signal?: AbortSignal): Promise<{ alerts: LiveAlert[]; status: LiveStatus }> {
  const q = region ? `?region=${region}&limit=40` : "?limit=40";
  const response = await fetch(`${API_BASE}/api/v1/live/recent${q}`, { signal });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as { alerts: LiveAlert[]; status: LiveStatus };
}

// ---------------------------------------------------------------- watchlist (on device)

export interface Watched {
  key: string;
  label: string; // what the user typed or picked
  ingredients: string[];
  brand: string | null; // brand name to match against alert brand text
  from: "list" | "saved";
  savedAt?: string;
}

const BRAND_REFS = ["brand:", "india_brand:", "product:"];

export function watchlist(meds: Med[], saved: SavedCheck[]): Watched[] {
  const out = new Map<string, Watched>();
  const add = (m: Med, from: "list" | "saved", savedAt?: string) => {
    if (!m.picked) return;
    const brand = m.picked.ref && BRAND_REFS.some((p) => m.picked!.ref!.startsWith(p)) ? m.picked.label : null;
    const key = `${m.picked.ingredients.join("+")}|${brand ?? ""}`;
    if (!out.has(key)) out.set(key, { key, label: m.text, ingredients: m.picked.ingredients, brand, from, savedAt });
  };
  meds.forEach((m) => add(m, "list"));
  saved.forEach((s) => s.meds.forEach((m) => add(m, "saved", s.savedAt)));
  return [...out.values()];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export interface Match {
  watched: Watched;
  how: "brand" | "ingredient"; // brand name named in the alert, or same ingredient(s)
}

/** Which watched medicines an alert concerns. A brand match (the alert names the brand) is
 *  specific; an ingredient match only means another product with the same ingredient. */
export function matchAlert(alert: LiveAlert, watched: Watched[]): Match[] {
  const alertRx = new Set(alert.ingredients.map((i) => i.rxcui));
  const words = new Set(norm(`${alert.product_description} ${alert.brands.join(" ")}`).split(" "));
  const out: Match[] = [];
  for (const w of watched) {
    const stem = w.brand ? norm(w.brand).split(" ")[0]! : "";
    if (stem.length >= 4 && words.has(stem)) out.push({ watched: w, how: "brand" });
    else if (w.ingredients.length > 0 && w.ingredients.every((rx) => alertRx.has(rx))) out.push({ watched: w, how: "ingredient" });
  }
  return out;
}

// ---------------------------------------------------------------- notifications (opt-in)

const NOTIFY_KEY = "prescriptrace.notify"; // a device preference, not patient data

export const notificationsSupported = (): boolean => typeof Notification !== "undefined";

export function notificationsOn(): boolean {
  try {
    return notificationsSupported() && Notification.permission === "granted" && localStorage.getItem(NOTIFY_KEY) === "on";
  } catch {
    return false;
  }
}

export async function setNotifications(on: boolean): Promise<boolean> {
  if (!notificationsSupported()) return false;
  if (on && Notification.permission !== "granted") {
    const result = await Notification.requestPermission();
    if (result !== "granted") return false;
  }
  try {
    if (on) localStorage.setItem(NOTIFY_KEY, "on");
    else localStorage.removeItem(NOTIFY_KEY);
  } catch {
    // not remembered; still applies for this visit
  }
  return on;
}
