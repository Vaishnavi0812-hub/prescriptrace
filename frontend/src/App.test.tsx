import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import { setLanguage } from "./i18n";

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockFetch(response: Promise<Response>) {
  // A fresh copy per request: the page makes several (health, condition list).
  vi.stubGlobal("fetch", vi.fn(() => response.then((r) => r.clone())));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("App shell", () => {
  it("opens a working screen, not a marketing page, with the check on it", () => {
    mockFetch(new Promise(() => {}));
    const home = renderAt("/");
    expect(screen.getByRole("heading", { level: 1, name: "Check a prescription" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Add medicine" })).toBeInTheDocument();
    home.unmount();
    renderAt("/check");
    expect(screen.getByRole("combobox", { name: "Add medicine" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Scan a printed prescription/ })).toBeInTheDocument();
  });

  it("always shows the decision-support disclaimer", () => {
    mockFetch(new Promise(() => {}));
    renderAt("/");
    expect(screen.getByText(/Decision support only/)).toBeInTheDocument();
  });

  it("shows connected status with dataset count when the API is healthy", async () => {
    mockFetch(
      Promise.resolve(
        new Response(JSON.stringify({ status: "ok", database: true, datasets_loaded: 3 })),
      ),
    );
    renderAt("/");
    expect(await screen.findByText("Connected · 3 datasets loaded")).toBeInTheDocument();
  });

  it("shows an offline status when the API is unreachable", async () => {
    mockFetch(Promise.reject(new TypeError("Failed to fetch")));
    renderAt("/");
    // The health query retries once (~1 s backoff) before reporting offline.
    expect(
      await screen.findByText("Offline or server unreachable", {}, { timeout: 4000 }),
    ).toBeInTheDocument();
  });

  it("explains that it does not detect fake medicines", () => {
    mockFetch(new Promise(() => {}));
    renderAt("/about");
    expect(screen.getByText(/does not detect fake medicines/)).toBeInTheDocument();
  });
});

describe("language", () => {
  afterEach(() => setLanguage("en"));

  it("switches language, updates the page language and flags machine translation", async () => {
    mockFetch(new Promise(() => {}));
    const user = userEvent.setup();
    renderAt("/check");
    expect(screen.queryByText(/machine/)).toBeNull();
    await user.selectOptions(screen.getByRole("combobox", { name: "Language" }), "hi");
    expect(document.documentElement.lang).toBe("hi");
    expect(screen.getByRole("combobox", { name: "दवा जोड़ें" })).toBeInTheDocument();
    expect(screen.getByText(/मशीन से किया गया है/)).toBeInTheDocument();
    expect(localStorage.getItem("prescriptrace.lang")).toBe("hi");
  });
});
