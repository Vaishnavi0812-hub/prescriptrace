import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type { CheckResponse } from "./lib/api";
import { matchAlert, watchlist, type LiveAlert } from "./lib/live";
import type { Med } from "./lib/medications";
import { encodeQr } from "./lib/qr";
import { readShare, shareUrl } from "./lib/share";
import { COMPLETE_PROFILE, seedPatient } from "./test/profile";

const TELMA: Med = { id: "a", text: "Telma 40", status: "resolved", candidates: [], strength: "", batch: "",
                     picked: { ref: "india_brand:9", label: "Telma 40", ingredients: ["73494"], ingredientNames: ["telmisartan"] } };
const DOLO: Med = { id: "b", text: "Dolo 650", status: "resolved", candidates: [], strength: "", batch: "AB1",
                    picked: { ref: "ingredient:161", label: "acetaminophen", ingredients: ["161"], ingredientNames: ["acetaminophen"] } };

function alert(over: Partial<LiveAlert>): LiveAlert {
  return { id: 1, region: "IN", classification: "Spurious", product_description: "Telma 40 Telmisartan Tablets IP 40 mg",
           lot_info: "Batch 18240413; Exp Apr-2027", reason: "Assay", firm: null, report_date: "2026-09-01",
           first_seen_at: null, is_new: false, ingredients: [{ rxcui: "73494", name: "telmisartan" }], brands: ["Telma 40"],
           dataset: "cdsco_alerts", dataset_name: "CDSCO alerts", record_id: "online:spurious:2026-09:x", url: null, ...over };
}

// ---------------------------------------------------------------- pure parts

describe("on-device alert matching", () => {
  it("separates a brand match from a same-ingredient match", () => {
    const watched = watchlist([TELMA, DOLO], []);
    expect(matchAlert(alert({}), watched).map((m) => [m.watched.label, m.how])).toEqual([["Telma 40", "brand"]]);
    const generic = alert({ product_description: "Telmisartan Tablets IP 40 mg", brands: [] });
    expect(matchAlert(generic, watched).map((m) => m.how)).toEqual(["ingredient"]);
    expect(matchAlert(alert({ ingredients: [{ rxcui: "999", name: "x" }], product_description: "Other", brands: [] }), watched)).toEqual([]);
  });
});

describe("share links", () => {
  it("round-trips a list without patient details unless asked", () => {
    const url = shareUrl([TELMA, DOLO], null, "https://app.example");
    expect(url.startsWith("https://app.example/share#")).toBe(true);
    const back = readShare(url.split("#")[1]!)!;
    expect(back.meds.map((m) => [m.text, m.picked?.ingredients, m.batch])).toEqual([["Telma 40", ["73494"], ""], ["Dolo 650", ["161"], "AB1"]]);
    expect(back.context).toBeNull();
    const withCtx = readShare(shareUrl([TELMA], { age_group: "older", pregnant: false, renal: true, hepatic: false }, "x").split("#")[1]!)!;
    expect(withCtx.context).toMatchObject({ age_group: "older", pregnant: false, renal: true, hepatic: false, allergies: [] });
  });

  it("carries the detailed patient profile, and rejects a tampered one", () => {
    const profile = { ...COMPLETE_PROFILE, age_years: 67, sex: "female" as const, kidney: "unknown" as const,
                      creatinine_mg_dl: 1.4, conditions: ["asthma", "diabetes"], no_conditions: false };
    const back = readShare(shareUrl([TELMA], profile, "x").split("#")[1]!)!;
    expect(back.context).toMatchObject({ age_years: 67, sex: "female", kidney: "unknown", creatinine_mg_dl: 1.4,
                                         conditions: ["asthma", "diabetes"], no_allergies: true });
    const payload = JSON.parse(atob(shareUrl([TELMA], profile, "x").split("#")[1]!.replace(/-/g, "+").replace(/_/g, "/")));
    payload.p.cd = ["<script>"];
    expect(readShare(btoa(JSON.stringify(payload)))).toBeNull();
  });

  it("carries allergies with the patient details, and rejects bad allergy entries", () => {
    const ctx = { age_group: null, pregnant: false, renal: false, hepatic: false, allergies: [{ label: "Amoxil", ingredients: ["723"] }] };
    const back = readShare(shareUrl([TELMA], ctx, "x").split("#")[1]!)!;
    expect(back.context?.allergies).toEqual([{ label: "Amoxil", ingredients: ["723"] }]);
    const bad = btoa(JSON.stringify({ v: 1, m: [["Telma 40", null, "Telma 40", ["73494"], [], ""]], c: [null, false, false, false, [["x", ["<script>"]]]] }));
    expect(readShare(bad)).toBeNull();
  });

  it("rejects damaged or tampered links instead of trusting part of them", () => {
    expect(readShare("not-base64!!")).toBeNull();
    const evil = btoa(JSON.stringify({ v: 1, m: [["x", null, "x", ["<script>"], [], ""]] }));
    expect(readShare(evil)).toBeNull();
    expect(readShare(btoa(JSON.stringify({ v: 2, m: [] })))).toBeNull();
  });
});

describe("QR encoder", () => {
  it("produces a square symbol of the right version with finder patterns", () => {
    const m = encodeQr("HELLO");
    expect(m.length).toBe(21); // version 1
    const finder = (x: number, y: number) => m[y]![x] && m[y + 6]![x + 6] && !m[y + 1]![x + 1] && m[y + 3]![x + 3];
    expect(finder(0, 0) && finder(m.length - 7, 0) && finder(0, m.length - 7)).toBe(true);
    expect(encodeQr("x".repeat(300)).length).toBe(69); // version 13 (verified with OpenCV's decoder)
  });
});

// ---------------------------------------------------------------- screens

class FakeEventSource {
  static last: FakeEventSource | null = null;
  static CLOSED = 2;
  readyState = 1;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private handlers: Record<string, ((e: MessageEvent<string>) => void)[]> = {};
  constructor(readonly url: string) {
    FakeEventSource.last = this;
    setTimeout(() => this.onopen?.(), 0);
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
    (this.handlers[type] ??= []).push(fn);
  }
  emit(type: string, data: unknown) {
    this.handlers[type]?.forEach((fn) => fn(new MessageEvent(type, { data: JSON.stringify(data) })));
  }
  close() {}
}

const CHECKLIST = [
  { id: "seal", check: "Is the seal intact?", why: "Broken seals can mean tampering.", source: "CDSCO", source_url: null },
  { id: "qr", check: "Does the QR code scan?", why: "Top brands carry one.", source: "CDSCO", source_url: null },
];

function checkResponse(batchListed: boolean): CheckResponse {
  return {
    summary: { headline: "x", needs_attention: 0, worth_checking: 0, other: 0, checked_medicines: 1, unresolved: 0 },
    medicines: [], unresolved: [], findings: [], notes: [], no_known_issue_pairs: [], disclaimer: "", absence_note: "", data_versions: [],
    recalls: {
      flags: batchListed ? [{ medicine_id: "pack", medicine_label: "Telma 40", match: "batch", level: "serious", region: "IN",
        kind: "Spurious", title: "Telma 40: this batch is listed", simple: "Listed.", consider: "Consider keeping it aside.",
        product_description: "Telma 40", reason: null, firm: null, status: null, report_date: "2026-09-01", lot_info: "Batch 18240413",
        evidence: { dataset: "cdsco_alerts", dataset_name: "CDSCO", dataset_version: null, record_id: "r1", url: null, quote: null } }] : [],
      ingredient_summaries: [], checklist: CHECKLIST, coverage_notes: [],
    },
  };
}

let requests: { url: string; body?: unknown }[] = [];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  sessionStorage.clear();
  seedPatient();
  localStorage.clear();
  requests = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ url, body });
    if (url.includes("/health")) return json({ status: "ok", database: true, datasets_loaded: 9 });
    if (url.includes("/live/recent")) return json({ alerts: [alert({ id: 7, product_description: "Old Paracetamol alert", brands: [], ingredients: [{ rxcui: "161", name: "acetaminophen" }] })],
                                                    status: { source: "CDSCO", checking: false, last_check_at: null, last_new: null, last_error: null, next_check_at: null, interval_hours: 6 } });
    if (url.includes("/live/refresh")) return json({ started: true }, 202);
    if (url.includes("/drugs/search")) return json({ hits: [{ label: "Telma 40", kind: "india_brand", ingredients: ["73494"], ingredient_names: ["telmisartan"], ref: "india_brand:9", source: "t" }] });
    if (url.includes("/check")) return json(checkResponse(Boolean((body as { items: { batch?: string }[] }).items[0]?.batch === "18240413")));
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("live alert watch", () => {
  it("shows the feed, and a pushed alert that names a saved medicine appears as a match", async () => {
    sessionStorage.setItem("prescriptrace.session.v1", JSON.stringify({ meds: [TELMA], context: COMPLETE_PROFILE }));
    const user = userEvent.setup();
    renderApp("/live");
    expect((await screen.findAllByText("Old Paracetamol alert"))[0]).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Live: connected")).toBeInTheDocument());
    expect(screen.getByText("Telma 40", { selector: "li" })).toBeInTheDocument(); // watched, on this device

    act(() => FakeEventSource.last!.emit("alert", alert({ id: 99 })));
    const matches = await screen.findByRole("heading", { name: "1 alert matches your medicines" });
    const section = matches.closest("section")!;
    expect(within(section).getByText("Names your medicine: Telma 40")).toBeInTheDocument();
    expect(within(section).getByText("New")).toBeInTheDocument();
    // The server never receives the medicine list: only the feed and the refresh were requested.
    await user.click(screen.getByRole("button", { name: "Check for new alerts now" }));
    expect(requests.every((r) => !JSON.stringify(r).includes("73494") || r.url.includes("/drugs/search"))).toBe(true);
    expect(requests.some((r) => r.url.includes("/live/refresh"))).toBe(true);
  });
});

describe("scan a pack", () => {
  it("reads a typed code, flags a listed batch and walks through the checklist", async () => {
    const user = userEvent.setup();
    renderApp("/pack");
    await user.click(screen.getByText("Type or paste the code text"));
    await user.type(screen.getByLabelText(/Text of the code/), "Batch No: 18240413 Exp: 04/2024");
    await user.click(screen.getByRole("button", { name: "Read this text" }));
    expect(screen.getByLabelText("Batch")).toHaveValue("18240413");
    expect(screen.getByText(/Expired: this pack's expiry month/)).toBeInTheDocument();

    await user.type(screen.getByRole("combobox", { name: "Look up the medicine" }), "telma");
    await user.click(await screen.findByRole("option", { name: /Telma 40/ }));
    await user.click(screen.getByRole("button", { name: "Check this pack" }));
    expect(await screen.findByText(/Batch 18240413 is listed in an official alert/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Go through the pack checklist step by step" }));
    expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Something is wrong" }));
    await user.click(screen.getByRole("button", { name: "Looks right" }));
    expect(screen.getByText("1 check did not look right.")).toBeInTheDocument();
    expect(screen.getByText(/confirming with the supplier or the drug regulator before it is dispensed/)).toBeInTheDocument();
  });
});

describe("shared links", () => {
  it("opens a shared list and checks it", async () => {
    const user = userEvent.setup();
    const hash = shareUrl([TELMA, DOLO], null, "x").split("#")[1]!;
    renderApp(`/share#${hash}`);
    expect(screen.getByRole("heading", { name: "A medicine list was shared with you" })).toBeInTheDocument();
    expect(screen.getByText("Telma 40")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open and check these medicines" }));
    await waitFor(() => expect(requests.some((r) => r.url.includes("/check"))).toBe(true));
  });

  it("says so when a link is damaged", () => {
    renderApp("/share#garbage!!");
    expect(screen.getByRole("heading", { name: "This link could not be opened" })).toBeInTheDocument();
  });
});
