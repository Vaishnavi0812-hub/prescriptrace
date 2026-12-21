import type { SearchHit, StockResult } from "./api";
import type { Med } from "./medications";
import { expiryStatus } from "./packcode";
import { persisted } from "./persist";

/**
 * The pharmacist's shelf (ADR-028): packs with batch and expiry, kept on this device. It holds
 * nothing about any patient. Each time the official alert lists are refreshed, every batch is
 * compared again.
 */
export interface StockItem {
  id: string;
  label: string;
  ref: string | null;
  ingredients: string[];
  names: string[];
  batch: string;
  expiry: string; // yyyy-mm, or "" when not entered
}
export const MAX_STOCK = 100; // as in the API

const EMPTY: StockItem[] = [];
const store = persisted<StockItem[]>("local", "prescriptrace.stock.v1", EMPTY);
export const useStock = store.use;
export const clearStock = (): void => store.set(EMPTY);

let counter = 0;
/** False when the shelf is full or this exact pack (medicine + batch) is already on it. */
export function addStock(hit: Pick<SearchHit, "label" | "ref" | "ingredients" | "ingredient_names">, batch: string, expiry: string): boolean {
  const items = store.get();
  const cleaned = batch.trim().toUpperCase();
  if (items.length >= MAX_STOCK || items.some((i) => i.label === hit.label && i.batch === cleaned)) return false;
  const id = `k${Date.now().toString(36)}${(counter++).toString(36)}`;
  store.set([
    ...items,
    { id, label: hit.label, ref: hit.ref || null, ingredients: hit.ingredients, names: hit.ingredient_names, batch: cleaned, expiry },
  ]);
  return true;
}
export function removeStock(id: string): void {
  const next = store.get().filter((i) => i.id !== id);
  store.set(next.length ? next : EMPTY);
}

export type StockStatus = "listed" | "expired" | "soon" | "unchecked" | "clear" | "pending";
const ORDER: StockStatus[] = ["listed", "expired", "soon", "unchecked", "pending", "clear"];

/** Most urgent thing first. A batch that could not be compared is never called clear. */
export function stockStatus(item: StockItem, result: StockResult | undefined, today = new Date()): StockStatus {
  if (result?.batch_flags.length) return "listed";
  const [year, month] = item.expiry.split("-").map(Number);
  const expiry = year && month ? expiryStatus({ year, month }, today) : null;
  if (expiry === "expired") return "expired";
  if (!result) return "pending";
  if (expiry === "soon") return "soon";
  return result.batch_checked ? "clear" : "unchecked";
}
export const byUrgency = (a: StockStatus, b: StockStatus): number => ORDER.indexOf(a) - ORDER.indexOf(b);

/** "Telma 40, K18230707, 05/2027" → parts. Only the layout is read; the name goes through normal
 *  recognition and unclear names are handed back to the user. */
export function parseStockLine(line: string): { name: string; batch: string; expiry: string } | null {
  const [name = "", batch = "", exp = ""] = line.split(/[,;\t]/).map((p) => p.trim());
  if (name.length < 2) return null;
  const my = /^(\d{1,2})[/-](\d{4}|\d{2})$/.exec(exp);
  const ym = /^(\d{4})-(\d{1,2})$/.exec(exp);
  const month = Number(my?.[1] ?? ym?.[2] ?? 0);
  const rawYear = my?.[2] ?? ym?.[1] ?? "";
  const year = rawYear.length === 2 ? `20${rawYear}` : rawYear;
  const ok = month >= 1 && month <= 12 && year !== "";
  return { name, batch: batch.replace(/[^A-Za-z0-9 ./_-]/g, "").slice(0, 40), expiry: ok ? `${year}-${String(month).padStart(2, "0")}` : "" };
}

/** Shelf items in the shape the live-alert matcher uses. */
export const stockAsMeds = (items: StockItem[]): Med[] =>
  items.map((i) => ({
    id: i.id, text: i.label, status: "resolved", candidates: [], strength: "", batch: i.batch,
    picked: { ref: i.ref, label: i.label, ingredients: i.ingredients, ingredientNames: i.names },
  }));
