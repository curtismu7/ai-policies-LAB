// The secondary details show this lab's own Verified / In progress mark, read from the same /api/shelf call the Shelf link makes (through the lab-proxy that call
// reaches the shelf, whose payload lists every demo with its mark). The header is reserved for the consumer view switch. The lab's own /api/shelf has no demos, so there is no mark then.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.stubEnv("VITE_START_VIEW", "details");
import { cleanup, render, screen, within } from "@testing-library/react";
import { createApp, startHttpServer } from "../../server/src/app.js";
import { createHealth } from "../../server/src/health.js";
import { createRunLog } from "../../server/src/runObs.js";
import { forgetWorkspace } from "./workspace";
import App from "./App";

let server; let base; let shelf = null; const realFetch = globalThis.fetch;
beforeAll(async () => {
  const health = createHealth({ runChecks: async () => [], intervalMs: 3_600_000 });
  ({ server, url: base } = await startHttpServer({ port: 0, host: "127.0.0.1", app: createApp({ health, configFile: "/nonexistent/customer.config.json", runLog: createRunLog({ write: () => {} }) }) }));
  base = base.replace(/\/$/, "");
  globalThis.fetch = async (u, init = {}) => {
    if (u === "/api/shelf" && shelf) return new Response(JSON.stringify(shelf), { headers: { "content-type": "application/json" } });
    const url = typeof u === "string" && u.startsWith("/") ? `${base}${u}` : u;
    return realFetch(url, { ...init, headers: { origin: base, ...(init.headers || {}) } });
  };
});
afterAll(async () => { globalThis.fetch = realFetch; await new Promise((r) => server.close(r)); });
beforeEach(() => { sessionStorage.clear(); cleanup(); forgetWorkspace(); shelf = null; try { window.localStorage.clear(); window.sessionStorage.clear(); } catch { /* ignore */ } window.location.hash = ""; });

const T = { timeout: 20000 };
const mark = (status, label, extra = {}) => ({ status, label, note: "", updatedAt: "2026-11-15", source: "shipped", ...extra });

describe("verification mark in secondary details", () => {
  it("shows this lab's own mark outside the reserved header, and no other lab's; the note is the tooltip", async () => {
    shelf = { shelfUrl: "http://shelf.example", demos: [{ id: "other-lab", verification: mark("in-progress", "In progress") }, { id: "ai-policies-lab", verification: mark("verified", "Verified", { note: "Every tab run on the mock" }) }] };
    render(<App />);
    const bar = within(await screen.findByTestId("shell-bar"));
    const tools = within(await screen.findByLabelText("Lab details"));
    expect(await tools.findByText("Verified", {}, T)).toBeInTheDocument();
    expect(bar.getByRole("link", { name: "Shelf" })).toBeInTheDocument();
    expect(bar.queryByText("Verified")).toBeNull();
    expect(tools.queryByText("In progress")).toBeNull();
    expect(document.querySelectorAll(".verify")).toHaveLength(1);
    expect(tools.getByText("Verified").closest(".verify")).toHaveAttribute("title", expect.stringContaining("Every tab run on the mock"));
  });

  it("shows nothing when the lab is opened on its own port (its /api/shelf has no demos) or the shelf has no mark for it", async () => {
    for (const payload of [{ shelfUrl: "http://shelf.example" }, { shelfUrl: "http://shelf.example", demos: [{ id: "ai-policies-lab", verification: null }, { id: "ai-policies-lab-2", verification: mark("verified", "Verified") }] }]) {
      shelf = payload;
      const { unmount } = render(<App />);
      const bar = within(await screen.findByTestId("shell-bar"));
      expect(await bar.findByRole("link", { name: "Shelf" }, T)).toBeInTheDocument(); // the shelf answered, and still no badge
      expect(document.querySelector(".verify")).toBeNull();
      unmount();
    }
  });
});
