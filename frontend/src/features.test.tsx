import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type { CheckRequestItem, CheckResponse, Finding } from "./lib/api";
import { deleteAllSaved } from "./lib/saved";
import { seedPatient } from "./test/profile";

// ---------------------------------------------------------------- fake API

const HITS = [
  { label: "warfarin", kind: "ingredient", ingredients: ["11289"], ingredient_names: ["warfarin"], ref: "ingredient:11289", source: "t" },
  { label: "Ecosprin 75", kind: "india_brand", ingredients: ["1191"], ingredient_names: ["aspirin"], ref: "india_brand:7", source: "t" },
  { label: "Dolo 650", kind: "india_brand", ingredients: ["161"], ingredient_names: ["acetaminophen"], ref: "india_brand:3", source: "t" },
];
const RX_NAME: Record<string, string> = { "11289": "warfarin", "1191": "aspirin", "161": "acetaminophen" };

function finding(id: string, severity: Finding["severity"], medicines: string[], title: string): Finding {
  return {
    id, type: "interaction", severity, medicines, drug_labels: [], ingredients: [], ingredient_ids: [], title,
    simple: "Taking these two together can cause serious harm.", professional: "Major interaction (DDInter 2.0).",
    consider: "Consider confirming with the prescriber.", provenance: "structured", confidence: "high", rule_id: null,
    evidence: [{ dataset: "ddinter", dataset_name: "DDInter 2.0", dataset_version: "2.0", record_id: "DDInter1|DDInter2", url: null, quote: null }],
    related: [], related_rules: [],
  };
}

/** Builds a check answer from what the app actually sent (ids, ingredients). */
function checkFor(items: CheckRequestItem[]): CheckResponse {
  const byRx = (rx: string) => items.find((i) => i.selection?.ingredients.includes(rx))?.id;
  const findings: Finding[] = [];
  const w = byRx("11289"), a = byRx("1191"), p = byRx("161");
  if (w && a) findings.push(finding("wa", "major", [w, a], "Warfarin + Aspirin"));
  if (w && p) findings.push(finding("wp", "moderate", [w, p], "Warfarin + Acetaminophen"));
  const attention = findings.filter((f) => f.severity === "major").length;
  const worth = findings.length - attention;
  return {
    summary: { headline: attention ? `${attention} thing needs attention` : "No known issues found in our data",
               needs_attention: attention, worth_checking: worth, other: 0, checked_medicines: items.length, unresolved: 0 },
    medicines: items.map((i) => ({ id: i.id, text: i.text, label: i.text, how: "selected", confidence: null, batch: null,
                                   ingredients: (i.selection?.ingredients ?? []).map((rx) => ({ rxcui: rx, name: RX_NAME[rx] ?? rx })) })),
    unresolved: [], findings, notes: [],
    recalls: { flags: [], ingredient_summaries: [], checklist: [], coverage_notes: [] },
    no_known_issue_pairs: [], disclaimer: "Decision support only.", absence_note: "Not proof of safety.", data_versions: [],
  };
}

const INSIGHTS = {
  region: "IN", start: "2026-07-01", end: "2026-09-01", total: 30, by_class: { NSQ: 28, Spurious: 2 },
  months: [
    { month: "2026-07-01", total: 10, by_class: { NSQ: 10 } },
    { month: "2026-08-01", total: 12, by_class: { NSQ: 10, Spurious: 2 } },
    { month: "2026-09-01", total: 8, by_class: { NSQ: 8 } },
  ],
  top_ingredients: [{ rxcui: "161", name: "acetaminophen", alerts: 9 }, { rxcui: "1191", name: "aspirin", alerts: 3 }],
  linked_share: 0.6, sources: [{ code: "cdsco_alerts", name: "CDSCO alerts", version: "alerts to Sep 2026", licence: "x" }],
  caveat: "These are counts of official alert reports, not quality rates.",
};

const PROFILE = {
  rxcui: "11289", name: "warfarin", other_names: [], india_brands: [], us_brands: ["Jantoven"], us_brand_total: 1,
  classes: [{ source: "EPC", name: "Vitamin K Antagonist" }], rule_groups: ["blood thinners (anticoagulants)"],
  interaction_counts: { major: 2, moderate: 1, unknown: 4 },
  serious_partners: [
    { rxcui: "1191", name: "aspirin", severity: "major", datasets: ["ddinter"] },
    { rxcui: "5640", name: "ibuprofen", severity: "major", datasets: ["ddinter"] },
  ],
  moderate_partners: [{ rxcui: "161", name: "acetaminophen", severity: "moderate", datasets: ["ddinter"] }],
  context_contraindications: ["pregnancy"], alerts_by_year: { US: { "2023": 1, "2024": 2 } }, recent_alerts: [],
  sources: [], absence_note: "Not proof of safety.",
};

let requests: { url: string; body?: unknown }[] = [];
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  sessionStorage.clear();
  seedPatient();
  localStorage.clear();
  deleteAllSaved();
  requests = [];
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    requests.push({ url, body });
    if (url.includes("/health")) return json({ status: "ok", database: true, datasets_loaded: 9 });
    if (url.includes("/drugs/search")) {
      const q = (new URL(url, "http://x").searchParams.get("q") ?? "").toLowerCase();
      return json({ hits: HITS.filter((h) => h.label.toLowerCase().startsWith(q)) });
    }
    if (url.includes("/check")) return json(checkFor((body as { items: CheckRequestItem[] }).items));
    if (url.includes("/insights/alerts")) return json({ ...INSIGHTS, region: url.includes("US") ? "US" : "IN" });
    if (url.includes("/ingredients/")) return json({ ...PROFILE, rxcui: url.split("/").pop(), name: RX_NAME[url.split("/").pop()!] ?? "warfarin" });
    return json({});
  }));
});
afterEach(() => vi.unstubAllGlobals());

function renderApp(path = "/check") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function check(user: ReturnType<typeof userEvent.setup>, ...typed: [string, RegExp][]) {
  renderApp();
  for (const [q, option] of typed) {
    await user.type(screen.getByRole("combobox", { name: "Add medicine" }), q);
    await user.click(await screen.findByRole("option", { name: option }));
  }
  await user.click(screen.getByRole("button", { name: "Check safety" }));
  await screen.findByRole("heading", { level: 1 });
}

// ---------------------------------------------------------------- results visuals

describe("results visuals", () => {
  it("summarises warnings by severity and jumps to them", async () => {
    const user = userEvent.setup();
    await check(user, ["warf", /warfarin/], ["ecos", /Ecosprin/], ["dol", /Dolo 650/]);
    expect(screen.getByRole("heading", { name: "2 warnings at a glance" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "1 Major" }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("draws an interaction map that explains a line when tapped, with a list view", async () => {
    const user = userEvent.setup();
    await check(user, ["warf", /warfarin/], ["ecos", /Ecosprin/], ["dol", /Dolo 650/]);
    const map = screen.getByRole("heading", { name: "Interaction map" }).closest("section")!;
    const edge = within(map).getByRole("button", { name: /(warfarin and Ecosprin 75|Ecosprin 75 and warfarin): Major/ });
    await user.click(edge);
    expect(within(map).getByText("Warfarin + Aspirin")).toBeInTheDocument();
    expect(within(map).getByRole("button", { name: "Read the warning" })).toBeInTheDocument();
    await user.click(within(map).getByRole("button", { name: /^2\s*warfarin$/ }));
    expect(within(map).getByText("Warfarin + Acetaminophen")).toBeInTheDocument();
    await user.click(within(map).getByRole("button", { name: "Show as list" }));
    expect(within(map).getByText("Dolo 650: Moderate")).toBeInTheDocument();
  });

  it("compares results without a medicine, without advising to stop it", async () => {
    const user = userEvent.setup();
    await check(user, ["warf", /warfarin/], ["ecos", /Ecosprin/]);
    await user.click(screen.getByText("Compare: results without a medicine"));
    await user.click(screen.getByRole("button", { name: "Ecosprin 75" }));
    expect(await screen.findByText("Showing results without: Ecosprin 75")).toBeInTheDocument();
    const sent = requests.filter((r) => r.url.includes("/check")).map((r) => (r.body as { items: CheckRequestItem[] }).items.map((i) => i.text));
    expect(sent).toContainEqual(["warfarin"]); // the comparison asks without Ecosprin 75
    await waitFor(() => expect(screen.getByText(/Needs attention: 0 \(with all medicines: 1\)/)).toBeInTheDocument());
    expect(screen.getByText(/This is not advice to stop or change any medicine/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show results for all medicines again" }));
    expect(await screen.findByRole("heading", { level: 1, name: /1 thing needs attention/ })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------- saved checks

describe("saved checks (opt-in, this device)", () => {
  it("saves only when asked, reopens and deletes", async () => {
    const user = userEvent.setup();
    await check(user, ["warf", /warfarin/], ["ecos", /Ecosprin/]);
    expect(localStorage.getItem("prescriptrace.saved.v1")).toBeNull(); // nothing kept by default
    await user.click(screen.getByRole("button", { name: "Save on this device" }));
    expect(screen.getByRole("link", { name: /Saved on this device/ })).toBeInTheDocument();
    const stored = localStorage.getItem("prescriptrace.saved.v1")!;
    expect(stored).toContain("Ecosprin 75");

    await user.click(screen.getByRole("link", { name: /Saved on this device/ }));
    expect(await screen.findByRole("heading", { name: "Saved checks" })).toBeInTheDocument();
    expect(screen.getByText("warfarin, Ecosprin 75")).toBeInTheDocument();
    expect(screen.getByText("1 needs attention")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open and check again" }));
    expect(await screen.findByRole("heading", { level: 1, name: /1 thing needs attention/ })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /Saved on this device/ }));
    await user.click(await screen.findByRole("button", { name: "Delete all saved checks" }));
    await user.click(screen.getByRole("button", { name: "Yes, delete all" }));
    expect(screen.getByText(/No saved checks yet/)).toBeInTheDocument();
    expect(localStorage.getItem("prescriptrace.saved.v1")).toBeNull();
  });
});

// ---------------------------------------------------------------- insights & profiles

describe("insights", () => {
  it("shows totals, a chart with a table view, and opens a medicine from the top list", async () => {
    const user = userEvent.setup();
    renderApp("/insights");
    expect(await screen.findByText("Alerts in this period")).toBeInTheDocument();
    expect(screen.getByText("30")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show as table" }));
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(4); // header + 3 months
    expect(within(table).getByText("12")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "USA (FDA)" }));
    await waitFor(() => expect(requests.some((r) => r.url.includes("region=US"))).toBe(true));

    await user.click(screen.getByRole("button", { name: /^acetaminophen\s*9$/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "acetaminophen" })).toBeInTheDocument();
  });
});

describe("medicine profile", () => {
  it("filters known interactions by severity and starts a check with a partner", async () => {
    const user = userEvent.setup();
    renderApp("/medicine/11289");
    expect(await screen.findByRole("heading", { level: 2, name: "warfarin" })).toBeInTheDocument();
    expect(screen.getByText("Counted in combination checks for: blood thinners (anticoagulants)")).toBeInTheDocument();
    expect(screen.getByText("Showing 3 medicines")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Major\s*2$/ }));
    expect(screen.getByText("Showing 2 medicines")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Find a medicine in this list"), "asp");
    expect(screen.getByText("Showing 1 medicine")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Check together" }));
    expect(await screen.findByRole("button", { name: "Check safety" })).toBeEnabled();
    expect(screen.getByText("aspirin", { selector: "p" })).toBeInTheDocument();
  });
});
