import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import type { CheckResponse, Finding } from "./lib/api";
import type { Med } from "./lib/medications";
import { clearReview, clearUsage } from "./lib/review";
import { setRole } from "./lib/role";
import { readShare, shareUrl } from "./lib/share";
import { COMPLETE_PROFILE } from "./test/profile";

/** ADR-027: roles, already-taking medicines, the prescriber message and the review record. */

const med = (id: string, text: string, rx: string, existing = false): Med => ({
  id, text, status: "resolved", candidates: [], strength: "", batch: "", existing,
  picked: { ref: null, label: text, ingredients: [rx], ingredientNames: [text.toLowerCase()] },
});
const MEDS = [med("a", "Warf 5", "1", true), med("b", "Brufen 400", "2"), med("c", "Telma 40", "3", true)];

const finding = (id: string, medicines: string[], severity: Finding["severity"], title: string): Finding => ({
  id, type: "interaction", severity, medicines, drug_labels: [], ingredients: [], ingredient_ids: [], title,
  simple: "Simple text.", professional: "Major interaction (DDInter 2.0).", consider: "Consider confirming with the prescriber.",
  evidence: [{ dataset: "ddinter", dataset_name: "DDInter 2.0", dataset_version: "2.0", record_id: "R1", url: null, quote: null }],
  provenance: "structured", confidence: "high", rule_id: null, related: [], related_rules: [],
});
const RESPONSE: CheckResponse = {
  summary: { headline: "2 things need attention", needs_attention: 2, worth_checking: 1, other: 0, checked_medicines: 3, unresolved: 0 },
  medicines: [], unresolved: [], notes: [], no_known_issue_pairs: [], data_versions: [],
  findings: [
    finding("f1", ["a", "b"], "major", "Warfarin + Ibuprofen"),
    finding("f2", ["a", "c"], "major", "Warfarin + Telmisartan"),
    finding("f3", ["b", "c"], "moderate", "Ibuprofen + Telmisartan"),
  ],
  recalls: { flags: [], ingredient_summaries: [], checklist: [], coverage_notes: [] },
  disclaimer: "Decision support only.", absence_note: "Not proof.",
};

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

function seed(meds: Med[]) {
  sessionStorage.setItem("prescriptrace.session.v1", JSON.stringify({ meds, context: COMPLETE_PROFILE }));
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  clearReview();
  clearUsage();
  setRole("pharmacist");
  seed(MEDS);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("/check")) return json(RESPONSE);
    if (url.includes("/datasets")) return json({ datasets: [], non_commercial_notice: "" });
    if (url.includes("/patient/conditions")) return json({ groups: [], source: "" });
    return json({ status: "ok", database: true, datasets_loaded: 9, hits: [] });
  }));
});
afterEach(() => vi.unstubAllGlobals());

function renderApp(path: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><App /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const card = async (title: string) => (await screen.findByRole("heading", { name: title })).closest("li")!;

describe("roles", () => {
  it("gives nurses a bedside checklist and their own message; the warnings stay the same", async () => {
    const user = userEvent.setup();
    const view = renderApp("/");
    await user.click(screen.getByRole("button", { name: "Nurse" }));
    expect(screen.getByRole("button", { name: "Nurse" })).toHaveAttribute("aria-pressed", "true");
    view.unmount();

    renderApp("/results");
    await card("Warfarin + Ibuprofen");
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(3);
    expect(screen.getByRole("heading", { name: "Before giving the medicine" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Right dose" })).not.toBeChecked();
    expect(screen.getByLabelText("Message for the prescriber")).toHaveTextContent("Before giving these medicines");
  });

  it("does not show the bedside checklist to pharmacists", async () => {
    renderApp("/results");
    await card("Warfarin + Ibuprofen");
    expect(screen.queryByRole("heading", { name: "Before giving the medicine" })).toBeNull();
    expect(screen.getByLabelText("Message for the prescriber")).toHaveTextContent("Before dispensing");
  });
});

describe("already taking and new medicines", () => {
  it("labels the warnings one prescription would not show, and hides none", async () => {
    renderApp("/results");
    expect(within(await card("Warfarin + Ibuprofen")).getByText("New + already taking")).toBeInTheDocument();
    expect(within(await card("Warfarin + Telmisartan")).getByText("Already taking")).toBeInTheDocument();
    expect(screen.getByText(/2 warnings are between a new medicine and one the patient already takes/)).toBeInTheDocument();
  });

  it("labels nothing when nobody marked a medicine", async () => {
    seed(MEDS.map((m) => ({ ...m, existing: false })));
    renderApp("/results");
    await card("Warfarin + Ibuprofen");
    expect(screen.queryByText("New + already taking")).toBeNull();
    expect(screen.getByText(/Tip: mark the medicines the patient already takes/)).toBeInTheDocument();
  });

  it("is set on the medicine card and survives a shared link", async () => {
    const user = userEvent.setup();
    seed([med("b", "Brufen 400", "2")]);
    renderApp("/check");
    await user.click(screen.getByRole("button", { name: "Already taking" }));
    const stored = JSON.parse(sessionStorage.getItem("prescriptrace.session.v1")!) as { meds: Med[] };
    expect(stored.meds[0]!.existing).toBe(true);
    const shared = readShare(new URL(shareUrl(MEDS, null, "http://x")).hash);
    expect(shared!.meds.map((m) => Boolean(m.existing))).toEqual([true, false, true]);
  });
});

describe("message and review", () => {
  it("writes the message from open serious warnings, with sources and no name", async () => {
    const user = userEvent.setup();
    renderApp("/results");
    const first = await card("Warfarin + Ibuprofen");
    const message = () => screen.getByLabelText("Message for the prescriber").textContent!;
    expect(message()).toContain("1. Warfarin + Ibuprofen (New + already taking): Major. Simple text.");
    expect(message()).toContain("Source: DDInter 2.0");
    expect(message()).toContain("New today: Brufen 400");
    expect(message()).toContain("Already taking: Warf 5, Telma 40");
    expect(message()).toContain("Add the patient's name or bed number yourself");
    expect(message()).not.toContain("Ibuprofen + Telmisartan");
    expect(message()).not.toMatch(/stop taking|discontinue|reduce the dose/i);

    await user.click(within(first).getByRole("button", { name: "Reviewed, no action needed" }));
    expect(message()).not.toContain("Warfarin + Ibuprofen");
    await user.click(within(await card("Ibuprofen + Telmisartan")).getByRole("button", { name: "Ask the prescriber" }));
    expect(message()).toContain("Ibuprofen + Telmisartan");
  });

  it("counts only finished reviews, as numbers only, and can be reset", async () => {
    const user = userEvent.setup();
    const view = renderApp("/results");
    await user.click(within(await card("Warfarin + Ibuprofen")).getByRole("button", { name: "I knew this" }));
    await user.click(within(await card("Warfarin + Telmisartan")).getByRole("button", { name: "New to me" }));
    expect(localStorage.getItem("prescriptrace.usage.v1")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Finish review" }));
    expect(JSON.parse(localStorage.getItem("prescriptrace.usage.v1")!)).toEqual({ checks: 1, reviewed: 2, known: 1, new: 1 });
    expect(screen.queryByRole("button", { name: "Finish review" })).toBeNull(); // cannot be counted twice
    view.unmount();

    renderApp("/about");
    expect(screen.getByText("New to me").nextSibling).toHaveTextContent("1");
    await user.click(screen.getByRole("button", { name: "Reset these totals" }));
    expect(screen.getByText(/No finished reviews yet/)).toBeInTheDocument();
  });
});
