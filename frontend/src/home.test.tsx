import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type { CheckResponse, Finding, RecallFlag, StockResult } from "./lib/api";
import { caseSheet, sheetHtml, sheetText } from "./lib/caseSheet";
import i18n from "./i18n";
import type { Med } from "./lib/medications";
import { setRole } from "./lib/role";
import { clearRound, putPatient, roundDay, timeOfDay } from "./lib/round";
import { addStock, clearStock, parseStockLine, stockStatus, type StockItem } from "./lib/stock";
import { COMPLETE_PROFILE } from "./test/profile";

/** ADR-028/029: every home screen has the check; each role gets its own tool around it. */

const EVIDENCE = { dataset: "ddinter", dataset_name: "DDInter 2.0", dataset_version: "2.0", record_id: "R1", url: null, quote: null };
const finding = (over: Partial<Finding>): Finding => ({
  id: "f1", type: "interaction", severity: "major", medicines: ["a", "b"], drug_labels: [], ingredients: ["warfarin", "ibuprofen"],
  ingredient_ids: ["1", "2"], title: "Warfarin + Ibuprofen", simple: "Can cause serious harm.", professional: "Major interaction.",
  consider: "Consider confirming with the prescriber.", evidence: [EVIDENCE], provenance: "structured", confidence: "high",
  rule_id: null, related: [], related_rules: [], ...over,
});
const response = (over: Partial<CheckResponse>): CheckResponse => ({
  summary: { headline: "1 thing needs attention", needs_attention: 1, worth_checking: 0, other: 0, checked_medicines: 2, unresolved: 0 },
  medicines: [], unresolved: [], findings: [finding({})], notes: [], no_known_issue_pairs: [], data_versions: [],
  recalls: { flags: [], ingredient_summaries: [], checklist: [], coverage_notes: [] }, disclaimer: "", absence_note: "", ...over,
});
const med = (id: string, text: string, rx: string): Med => ({
  id, text, status: "resolved", candidates: [], strength: "", batch: "",
  picked: { ref: null, label: text, ingredients: [rx], ingredientNames: [text.toLowerCase()] },
});
const TELMA = { label: "Telma 40", ref: "india_brand:9", ingredients: ["73494"], ingredient_names: ["telmisartan"] };
const FLAG = {
  medicine_id: "x", medicine_label: "Telma 40", match: "batch", level: "serious", region: "IN", kind: "Spurious drug alert (CDSCO, India)",
  title: "", simple: "", consider: "Consider keeping this pack aside.", product_description: "Telma 40 tablets", reason: "Spurious", firm: null,
  status: null, report_date: null, lot_info: "K18230707", evidence: { ...EVIDENCE, dataset_name: "CDSCO", record_id: "CD-1" },
} as RecallFlag;

let stockReply: (items: { id: string; batch: string | null }[]) => StockResult[];
let checkReply: (items: { id: string; text: string }[]) => CheckResponse;
let online = true;
const calls: { url: string; body: unknown }[] = [];
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  clearStock();
  clearRound();
  setRole("pharmacist");
  online = true;
  calls.length = 0;
  stockReply = (items) => items.map((i) => ({ id: i.id, batch_checked: true, batch_flags: i.batch === "K18230707" ? [FLAG] : [], product_alerts: 0 }));
  checkReply = () => response({});
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (!online) throw new TypeError("Failed to fetch");
    const body = init?.body ? (JSON.parse(String(init.body)) as { items: never[]; lines: string[] }) : null;
    calls.push({ url, body });
    if (url.includes("/ingredients/")) return json({ rxcui: "1", name: "warfarin", classes: [{ source: "EPC", name: "Vitamin K Antagonist" }] });
    if (url.includes("/stock/check")) return json({ results: stockReply(body!.items), data_versions: [] });
    if (url.includes("/check")) return json(checkReply(body!.items));
    if (url.includes("/normalise")) {
      return json({ results: body!.lines.map((l) => (l.startsWith("Telma")
        ? { raw: l, query: l, status: "resolved", confidence: 1, best: { ...TELMA, kind: "india_brand", source: "t", confidence: 1, method: "exact" }, candidates: [], strengths: [], dose_form: null }
        : { raw: l, query: l, status: "confirm", confidence: 0.7, best: null, candidates: [], strengths: [], dose_form: null })) });
    }
    if (url.includes("/patient/conditions")) return json({ source: "", groups: [{ key: "l", label: "Lungs", conditions: [{ key: "asthma", label: "Asthma" }] }] });
    return json({ status: "ok", database: true, datasets_loaded: 9, hits: [] });
  }));
});
afterEach(() => vi.unstubAllGlobals());

function renderApp(path = "/") {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><App /></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("three home screens", () => {
  it("shows a different working screen and navigation for each role", async () => {
    const user = userEvent.setup();
    renderApp();
    const nav = () => within(screen.getByRole("navigation", { name: "Main sections" })).getAllByRole("link").map((l) => l.textContent);
    // The compatibility check and the patient details are on the home screen itself, for every role.
    const hasCheck = () => {
      expect(screen.getByRole("combobox", { name: "Add medicine" })).toBeInTheDocument();
      expect(screen.getByLabelText("Age (years)")).toBeInTheDocument();
      expect(screen.getByRole("group", { name: "Kidney problems?" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Check safety" })).toBeInTheDocument();
    };
    expect(screen.getByRole("heading", { level: 1, name: "Check a prescription" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Shelf watch" })).toBeInTheDocument();
    hasCheck();
    await user.click(screen.getByRole("button", { name: "Nurse" }));
    expect(screen.getByRole("heading", { level: 1, name: "Check a patient's medicines" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Medicine round" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Shelf watch" })).toBeNull();
    hasCheck();
    expect(nav()).not.toContain("Insights");
    await user.click(screen.getByRole("button", { name: "Student" }));
    expect(screen.getByRole("heading", { level: 1, name: "Case study helper" })).toBeInTheDocument();
    hasCheck();
    expect(nav()).toContain("Insights");
    expect(screen.queryByRole("heading", { name: "Medicine round" })).toBeNull();
  });
});

describe("pharmacist: shelf watch", () => {
  const item: StockItem = { id: "1", label: "X", ref: null, ingredients: ["1"], names: [], batch: "AB12345", expiry: "" };
  const result = (over: Partial<StockResult> = {}): StockResult => ({ id: "1", batch_checked: true, batch_flags: [], product_alerts: 0, ...over });
  const today = new Date(2026, 5, 15);

  it("ranks a listed batch above everything and never calls an unchecked batch clear", () => {
    expect(stockStatus({ ...item, expiry: "2020-01" }, result({ batch_flags: [FLAG] }), today)).toBe("listed");
    expect(stockStatus({ ...item, expiry: "2026-05" }, result(), today)).toBe("expired");
    expect(stockStatus({ ...item, expiry: "2026-08" }, result(), today)).toBe("soon");
    expect(stockStatus(item, result({ batch_checked: false }), today)).toBe("unchecked");
    expect(stockStatus(item, undefined, today)).toBe("pending");
    expect(stockStatus(item, result(), today)).toBe("clear");
  });

  it("reads pasted lines", () => {
    expect(parseStockLine("Telma 40, K18230707, 05/2027")).toEqual({ name: "Telma 40", batch: "K18230707", expiry: "2027-05" });
    expect(parseStockLine("Dolo 650\tAB1234\t5-27")).toEqual({ name: "Dolo 650", batch: "AB1234", expiry: "2027-05" });
    expect(parseStockLine("Dolo 650,AB1234,13/2027")?.expiry).toBe("");
    expect(parseStockLine("  ")).toBeNull();
  });

  it("shows the alerted batch first, with its source, and sends no patient details", async () => {
    addStock(TELMA, "GOOD12345", "2099-01");
    addStock(TELMA, "k18230707", "2099-01");
    renderApp();
    expect(await screen.findByText("This batch is in an official alert. Consider keeping it aside.")).toBeInTheDocument();
    const rows = screen.getAllByText(/^Batch.*: /).map((e) => e.textContent);
    expect(rows[0]).toContain("K18230707");
    expect(screen.getByText("Not listed in our alert data")).toBeInTheDocument();
    expect(screen.getByText(/CD-1/)).toBeInTheDocument();
    expect(Object.keys(calls.find((c) => c.url.includes("/stock/check"))!.body as object)).toEqual(["items"]);
  });

  it("adds clear names from a pasted list and hands unclear ones back", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByText("Paste a stock list"));
    const box = screen.getByRole("textbox", { name: /One pack per line/ });
    await user.type(box, "Telma 40, K18230707, 05/2099{Enter}Mystery, B999999, 05/2099");
    await user.click(screen.getByRole("button", { name: "Add these packs" }));
    expect(await screen.findByText(/1 pack added\. 1 line was not added/)).toBeInTheDocument();
    expect(box).toHaveValue("Mystery, B999999, 05/2099");
    expect(screen.getByRole("heading", { name: "My shelf (1 pack)" })).toBeInTheDocument();
  });

  it("says batches were not checked when offline, but still shows expired packs", async () => {
    addStock(TELMA, "GOOD12345", "2020-01");
    addStock(TELMA, "GOOD99999", "2099-01");
    online = false;
    renderApp();
    expect(await screen.findByText(/Batches are NOT checked right now/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("Expired")).toBeInTheDocument();
    expect(screen.getByText("Not checked yet")).toBeInTheDocument();
    expect(screen.queryByText("Not listed in our alert data")).toBeNull();
  });
});

describe("nurse: medicine round", () => {
  const LIST = [med("a", "Warf 5", "1"), med("b", "Brufen 400", "2"), med("c", "Dolo 650", "3")];

  it("adds a checked patient to the round, sets times and records what was given", async () => {
    const user = userEvent.setup();
    setRole("nurse");
    sessionStorage.setItem("prescriptrace.session.v1", JSON.stringify({ meds: LIST, context: COMPLETE_PROFILE }));
    renderApp("/results");
    await user.click(await screen.findByRole("button", { name: "Add to my round" }));

    const card = within(await screen.findByRole("region", { name: "Patient 1" }));
    expect(await card.findByText("1 thing needs attention")).toBeInTheDocument();
    const now = { morning: "Morning", noon: "Noon", evening: "Evening", night: "Night" }[timeOfDay()];
    for (const name of ["Warf 5", "Dolo 650"]) {
      await user.click(within(card.getByRole("group", { name: `Times for ${name}` })).getByRole("button", { name: now }));
    }
    expect(card.getAllByText("Has a serious warning. See it first.")).toHaveLength(1); // warfarin, not paracetamol
    await user.click(card.getByRole("button", { name: "Mark given: Dolo 650, Patient 1" }));
    expect(card.getByText(/^Given at/)).toBeInTheDocument();
    expect(screen.getByText(/Marked given: Dolo 650/)).toHaveTextContent("Not marked: Warf 5");
    await user.click(card.getByRole("button", { name: "Undo: Dolo 650, Patient 1" }));
    expect(card.queryByText(/^Given at/)).toBeNull();
    // Nothing about patients is written to permanent storage.
    expect(JSON.stringify({ ...localStorage })).not.toContain("Warf 5");
  });

  it("keeps patients apart: changing one saves back to the same number, and a new one gets its own", async () => {
    const user = userEvent.setup();
    setRole("nurse");
    putPatient(LIST, COMPLETE_PROFILE);
    putPatient([LIST[2]!], { ...COMPLETE_PROFILE, age_years: 71 });
    renderApp();
    const second = within(screen.getByRole("region", { name: "Patient 2" }));
    expect(second.getByText("Patient: 71 years, Male")).toBeInTheDocument();
    await user.click(second.getByRole("button", { name: "Change medicines" }));
    expect(screen.getByText(/You are changing patient 2/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Check safety" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Check safety" }));
    await user.click(await screen.findByRole("button", { name: "Save to patient 2" }));
    expect(screen.getAllByRole("region", { name: /^Patient \d/ })).toHaveLength(2);

    // The check above is empty for the next patient, not holding the last patient's list.
    expect(screen.queryByText(/You are changing patient/)).toBeNull();
    expect(screen.getByText(/No medicines yet/)).toBeInTheDocument();
  });

  it("says when a patient could not be checked", async () => {
    setRole("nurse");
    putPatient(LIST, COMPLETE_PROFILE);
    online = false;
    renderApp();
    expect(await screen.findByText(/Could not check these medicines now/, {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it("counts a round after midnight as the night before", () => {
    expect(roundDay(new Date(2026, 5, 16, 2))).toBe("2026-6-15");
    expect(timeOfDay(new Date(2026, 5, 16, 2))).toBe("night");
    expect(timeOfDay(new Date(2026, 5, 16, 8))).toBe("morning");
  });
});

describe("student: case study helper", () => {
  const PROFILE = { rxcui: "1", name: "warfarin", classes: [{ source: "EPC", name: "Vitamin K Antagonist" }] };
  const quoted = finding({ medicines: ["m1", "m2"], evidence: [EVIDENCE, { ...EVIDENCE, dataset: "openfda_label", dataset_name: "openFDA drug labels", record_id: "L9", quote: "NSAIDs <increase> bleeding." }] });
  const data = response({
    medicines: [{ id: "m1", text: "Warf 5", label: "Warf 5", ingredients: [{ rxcui: "1", name: "warfarin" }], how: "resolved", confidence: 1, batch: null }],
    findings: [
      finding({ id: "x", severity: "moderate", title: "Warfarin + Paracetamol" }),
      quoted,
      finding({ id: "y", severity: "unknown", title: "Ungraded pair" }),
    ],
  });
  const t = ((k: string, v?: Record<string, unknown>) => i18n.t(k, v)) as (k: string, v?: Record<string, unknown>) => string;

  it("ranks problems, numbers each source once, and leaves what we do not know to the student", () => {
    const sheet = caseSheet(data, COMPLETE_PROFILE, new Map([["1", PROFILE.classes]]), t);
    const part = (h: string) => sheet.find((s) => s.heading === h)!.lines;
    expect(part("Medicines and their classes")).toEqual(["Warf 5: warfarin (Vitamin K Antagonist)"]);
    const problems = part("Problems found, most serious first");
    expect(problems[0]).toMatch(/^Warfarin \+ Ibuprofen: Major\..*\[1\]\[2\].*NSAIDs/);
    expect(problems[1]).toMatch(/^Warfarin \+ Paracetamol: Moderate\..*\[1\]$/);
    expect(problems[2]).toMatch(/1 minor or ungraded item/);
    expect(part("References")).toHaveLength(2);
    expect(part("For you to complete")).toContain("Why was each medicine prescribed?");
    expect(sheetText("T", sheet, "foot")).toContain("REFERENCES\n1. DDInter 2.0");
    const html = sheetHtml("T", sheet, "foot");
    expect(html).toContain("&lt;increase&gt;");
    expect(html).not.toContain("<increase>");
  });

  it("never calls an empty result safe", () => {
    const sheet = caseSheet(response({ findings: [] }), COMPLETE_PROFILE, new Map(), t);
    expect(JSON.stringify(sheet)).toContain("not proof of safety");
  });

  it("goes from an example to a finished sheet, and there is no quiz", async () => {
    const user = userEvent.setup();
    setRole("student");
    checkReply = () => data;
    renderApp();
    expect(screen.queryByRole("button", { name: /questions/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Pregnant woman of 28/ }));
    expect(screen.getByLabelText("Age (years)")).toHaveValue(28);
    expect(await screen.findByRole("heading", { name: "3 medicines" })).toBeInTheDocument();
    sessionStorage.setItem("prescriptrace.session.v1", JSON.stringify({ meds: [med("m1", "Warf 5", "1")], context: COMPLETE_PROFILE }));
    document.body.innerHTML = "";
    renderApp("/results");
    await user.click(await screen.findByText("My case study sheet"));
    const sheet = within(await screen.findByRole("region", { name: /Medicine case study/ }));
    expect(await sheet.findByText("Warf 5: warfarin (Vitamin K Antagonist)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download for Word" })).toBeEnabled();
  });

  it("is not shown to pharmacists", async () => {
    sessionStorage.setItem("prescriptrace.session.v1", JSON.stringify({ meds: [med("m1", "Warf 5", "1")], context: COMPLETE_PROFILE }));
    renderApp("/results");
    await screen.findByRole("heading", { name: "Warfarin + Ibuprofen" });
    expect(screen.queryByText("My case study sheet")).toBeNull();
  });
});
