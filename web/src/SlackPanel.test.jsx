// The Slack approval channel on the Approvals tab: driven against the real Express app (the in-process stub, no outbound call), plus the panel alone with answers the
// server could send in Real (connected, error, a failed post, hostile text), so every chip and every refusal is seen in words.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// These tests exercise the legacy Evaluate and Approvals panels below Agent + Evidence.
vi.stubEnv("VITE_START_VIEW", "details");
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createApp, startHttpServer } from "../../server/src/app.js";
import { createHealth } from "../../server/src/health.js";
import { createRunLog } from "../../server/src/runObs.js";
import App from "./App";
import SlackPanel, { SLACK_CODE_TEXT, codeText } from "./components/SlackPanel";

let server; let base; const realFetch = globalThis.fetch; let override = () => null; let pending = 0;
beforeAll(async () => {
  process.env.STANDALONE_ENV = "/nonexistent/standalone.env";
  for (const k of Object.keys(process.env)) if (k.startsWith("APL_GW_") || k.startsWith("SLACK_")) delete process.env[k];
  const health = createHealth({ runChecks: async () => [], intervalMs: 3_600_000 });
  ({ server, url: base } = await startHttpServer({ port: 0, host: "127.0.0.1", app: createApp({ health, configFile: "/nonexistent/customer.config.json", runLog: createRunLog({ write: () => {} }) }) }));
  base = base.replace(/\/$/, "");
  globalThis.fetch = async (u, init = {}) => {
    const url = typeof u === "string" && u.startsWith("/") ? `${base}${u}` : u;
    pending += 1;
    try {
      const own = override(String(url), init); if (own) return own;
      const r = await realFetch(url, { ...init, headers: { origin: base, ...(init.headers || {}) } });
      await r.clone().text();
      return r;
    } finally { pending -= 1; }
  };
});
afterAll(async () => { globalThis.fetch = realFetch; await new Promise((r) => server.close(r)); });
beforeEach(async () => {
  sessionStorage.clear(); cleanup(); override = () => null; window.history.replaceState(null, "", "#evaluate"); // the page opens on the tab in the address
  await waitFor(() => expect(pending).toBe(0), { timeout: 20000 }).catch(() => {});
  await realFetch(`${base}/api/mode`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ source: "mock" }) });
});
const T = { timeout: 20000 };
const tab = async (name) => userEvent.click(within(await screen.findByRole("navigation", { name: "Lab sections" })).getByRole("link", { name }));
const asJson = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const lab = { last: null, state: { counts: { approvals: 0 } }, reload: async () => {} };

describe("the Slack channel in the app", () => {
  it("Mock: the chip says nothing is posted, no button exists, and the page says where the stub is", async () => {
    render(<App />); await screen.findByTestId("scenario-four-layers", {}, T);
    await tab("Approvals");
    const chip = await screen.findByTestId("slack-chip", {}, T);
    expect(chip).toHaveTextContent("Mock: nothing posted");
    expect(screen.getByTestId("slack-note")).toHaveTextContent(/Switch to Real/);
    expect(screen.queryByTestId("slack-as")).toBeNull();
  });

  it("Real with the stub: a held call appears as a Slack message; a stranger's click is refused in words; a mapped approver's click decides it and the retry proceeds", async () => {
    render(<App />); await screen.findByTestId("scenario-four-layers", {}, T);
    await userEvent.click(screen.getByTestId("mode-real"));
    await waitFor(() => expect(screen.getByTestId("mode-seg")).toHaveTextContent("Real"));
    await screen.findByTestId("run-hold", {}, T);
    await userEvent.click(screen.getByTestId("run-hold"));
    await waitFor(() => expect(screen.getByTestId("decision")).toBeInTheDocument(), T);
    await tab("Approvals");
    await waitFor(() => expect(screen.getByTestId("slack-chip")).toHaveTextContent(/not configured: the in-process stub is in use/), T);
    const msg = await screen.findByTestId("slack-msg-apr-0001", {}, T);
    expect(within(msg).getByTestId("slack-body-apr-0001")).toHaveTextContent(/Request apr-0001/);
    expect(screen.getByTestId("slack-body-apr-0001").textContent).toMatch(/request_rebooking on bookings/);
    // a stranger
    await userEvent.selectOptions(screen.getByTestId("slack-as"), "stranger");
    await userEvent.click(screen.getByTestId("slack-approve-apr-0001"));
    await waitFor(() => expect(screen.getByTestId("slack-result")).toHaveTextContent(/user_not_mapped/), T);
    expect(screen.getByTestId("slack-result")).toHaveTextContent(/not mapped to an approver/);
    expect(screen.getByTestId("approval-apr-0001")).toHaveAttribute("data-status", "pending");
    // the requester
    await userEvent.selectOptions(screen.getByTestId("slack-as"), "user");
    await userEvent.click(screen.getByTestId("slack-approve-apr-0001"));
    await waitFor(() => expect(screen.getByTestId("slack-result")).toHaveTextContent(/self_approval/), T);
    // a mapped approver
    await userEvent.selectOptions(screen.getByTestId("slack-as"), "approver");
    await userEvent.click(screen.getByTestId("slack-approve-apr-0001"));
    await waitFor(() => expect(screen.getByTestId("approval-apr-0001")).toHaveAttribute("data-status", "approved"), T);
    await waitFor(() => expect(screen.getByTestId("slack-msg-apr-0001")).toHaveTextContent(/Approved/), T);
    expect(screen.getByTestId("slack-approve-apr-0001")).toBeDisabled();
    expect(screen.getByTestId("sigs-apr-0001")).toHaveTextContent(/priya\.nair at level 2/);
    const events = within(screen.getByTestId("slack-events"));
    expect(events.getAllByText("user_not_mapped").length).toBeGreaterThan(0);
  });
});

describe("the Slack panel on its own, with the answers Real can give", () => {
  const panel = (slack, mode = "live") => { override = (u) => (u.includes("/api/slack?") ? asJson({ mode, ...slack }) : null); return render(<SlackPanel mode={mode} vertical="airlines" lab={lab} />); };
  it("connected: the chip says connected, the mapped count is shown, and there are no stub buttons (the click happens in Slack)", async () => {
    panel({ transport: "real", state: "connected", error: null, mapped: 2, messages: [{ ref: "apr-0001", state: "posted", code: null, clickable: false, title: "Approval needed", body: "Request apr-0001" }], events: [] });
    expect(await screen.findByTestId("slack-chip")).toHaveTextContent(/^connected$/);
    expect(screen.getByText(/2 Slack people are mapped/)).toBeInTheDocument();
    expect(screen.queryByTestId("slack-approve-apr-0001")).toBeNull(); expect(screen.queryByTestId("slack-as")).toBeNull();
    expect(screen.getByTestId("slack-msg-apr-0001")).toHaveTextContent(/In Slack/);
  });
  it("error and a failed post are said in words, with the code, and say nothing can be approved from Slack", async () => {
    panel({ transport: "real", state: "error", error: "slack_auth_failed", mapped: 1, messages: [{ ref: "apr-0001", state: "failed", code: "slack_unreachable", clickable: false, title: null, body: "Request apr-0001" }], events: [{ n: 1, kind: "post", ref: "apr-0001", result: "failed", code: "slack_unreachable", by: null }] });
    expect(await screen.findByTestId("slack-chip")).toHaveTextContent("error: slack_auth_failed");
    expect(screen.getByTestId("slack-error")).toHaveTextContent(/Slack refused the token/);
    expect(screen.getByTestId("slack-failed-apr-0001")).toHaveTextContent(/slack_unreachable.*could not be reached.*nothing can be approved from Slack/s);
  });
  it("a half-set configuration shows the channel off, not a working stub", async () => {
    panel({ transport: "none", state: "error", error: "slack_config_invalid", mapped: 0, messages: [], events: [] });
    expect(await screen.findByTestId("slack-chip")).toHaveTextContent("error: slack_config_invalid");
    expect(screen.getByTestId("slack-error")).toHaveTextContent(/half set or malformed/);
  });
  it("connecting polls and updates the chip", async () => {
    let n = 0;
    override = (u) => (u.includes("/api/slack?") ? asJson({ mode: "live", transport: "real", state: ++n < 3 ? "connecting" : "connected", error: null, mapped: 1, messages: [], events: [] }) : null);
    render(<SlackPanel mode="live" vertical="airlines" lab={lab} />);
    expect(await screen.findByTestId("slack-chip")).toHaveTextContent("connecting");
    await waitFor(() => expect(screen.getByTestId("slack-chip")).toHaveTextContent(/^connected$/), { timeout: 6000 });
  });
  it("hostile text from the server renders as inert text: no element, no escape, control characters shown", async () => {
    panel({ transport: "stub", state: "not_configured", error: null, mapped: 5, stubUsers: [{ as: "approver", mapped: true, level: 2, person: "x".repeat(300) }, { as: "stranger", mapped: false, level: null, person: null }], messages: [{ ref: "apr-0001", state: "posted", code: null, clickable: true, title: "Approval needed", body: "<img src=x onerror=alert(1)> <script>alert(1)</script> ‮*bold* <!channel>" }], events: [] });
    const body = await screen.findByTestId("slack-body-apr-0001");
    expect(body.querySelector("img, script")).toBeNull();
    expect(body.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(body.textContent).toContain("\\u202e");
    expect(document.querySelectorAll("img, script").length).toBe(0);
  });
  it("every code the server can name has a sentence, and an unknown one is shown as itself", () => {
    for (const c of ["slack_config_invalid", "slack_not_connected", "user_not_mapped", "stale_payload", "unknown_action", "expired", "self_approval", "already_decided", "auth_too_weak", "slack_timeout", "slack_unreachable"]) expect(SLACK_CODE_TEXT[c]).toBeTruthy();
    expect(codeText("brand_new_code")).toContain("brand_new_code");
  });
});
