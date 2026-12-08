import { useCallback, useEffect, useMemo, useState } from "react";
import { applyFontSize } from "./top-menu/TopMenu";
import { useShelfUrl } from "./components/ShelfLink";
import VerifyMark from "./components/VerifyMark";
import EvaluateTab from "./components/EvaluateTab";
import PoliciesTab from "./components/PoliciesTab";
import ApprovalsTab from "./components/ApprovalsTab";
import WhereTab from "./components/WhereTab";
import FailClosedTab from "./components/FailClosedTab";
import DiagramTab from "./components/DiagramTab";
import TalkTrack from "./components/TalkTrack";
import HelpDialog from "./help-dialog/HelpDialog";
import { HELP_SECTIONS } from "./helpContent";
import LastAction from "./components/LastAction";
import useLab from "./hooks/useLab";
import useEvaluator from "./hooks/useEvaluator";
import { buildPresets } from "./presets";
import { getJson, postJson, resetWorkspace } from "./api";
import GatewayHop from "./components/GatewayHop";
import RunObs from "./components/RunObs";
import ModeModal from "./mode-modal/ModeModal.jsx";
import AgentRunLayout from "./agent-run/AgentRunLayout.jsx";
import ConsoleRun from "./consoleRun.jsx";
import ShellBar from "./top-menu/ShellBar.jsx";
import useAutoStory from "./story/useAutoStory.js";

export const TABS = [
  { id: "evaluate", label: "Evaluate" },
  { id: "policies", label: "Policies" },
  { id: "approvals", label: "Approvals" },
  { id: "where", label: "Where it runs" },
  { id: "closed", label: "Fail closed" },
  { id: "diagram", label: "Diagram" },
  { id: "talk", label: "Talk track" },
];
// The Real-or-mock modal's lines (it replaced the simulation banner). The lab calls its Real mode "Live". The lab's own engine decides in both modes, and every
// product claim stays "Ping release claim, UNVERIFIED on our tenant". Until the server has answered which mode it holds (and if that fails) the modal shows nothing (mode null).
const MODE_LINES = {
  mock: "Everything here is simulated: tables from the lab's own evaluation engine, read-only, with no real gateway, identity provider, chat tool, ticket system or tenant touched. Every product claim is a Ping release claim, UNVERIFIED on our tenant (release 2026-11-02); rule formats and hashes are the lab's own.",
  real: "Live: the lab's own local engine, still a simulation, evaluates your calls against RS256 tokens you mint here (throwaway key, loopback only). The real calls are the optional Privilege gateway check (when its settings are present) and the optional Slack approval channel: with no Slack settings the channel is an in-process stub and nothing leaves this machine; with the owner's own Slack tokens in the lab's .env the lab posts the held call to ONE Slack channel and takes the button click over an outbound websocket (only slack.com is reachable), and the lab's own engine still decides. Ping push, Jira and ServiceNow stay simulated. Every product claim is still a Ping release claim, UNVERIFIED on our tenant.",
};
// The tabs that run or show the engine: the run panel (rule 27) and the last action sit under them, not under the diagram or the talk track.
const WORKING_TABS = ["evaluate", "policies", "approvals", "where", "closed"];
const PRESENTER_TALK = { evaluate: ["say-first", "two-controls", "four-layers"], policies: ["four-layers"], approvals: ["hold", "bound", "slack", "period"], where: ["where", "hard"], closed: ["closed"], diagram: ["why-ai-policies"] };

const THEME_KEY = "aip.theme";
const FONT_KEY = "aip.font";
function initialTheme() {
  try { const t = localStorage.getItem(THEME_KEY); if (t === "light" || t === "dark") return t; } catch { /* storage blocked */ }
  return "auto";
}
function initialFont() {
  try { const f = localStorage.getItem(FONT_KEY); if (f === "S" || f === "M" || f === "L") return f; } catch { /* storage blocked */ }
  return "M";
}

const tabFromHash = () => { const h = window.location.hash.replace("#", ""); return TABS.some((t) => t.id === h) ? h : "evaluate"; };

export default function App() {
  const [vertical, setVertical] = useState("airlines");
  const [story, setStory] = useState(null);
  const [mode, setModeState] = useState(null);
  const [scenarioId, setScenarioId] = useState(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(tabFromHash());
  const [presenter, setPresenter] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [runHost, setRunHost] = useState(null);
  // Rule 27: where the page's gateway check (the card, in Real) is, so the run panel asks for THAT check's record and never shows an older one.
  const [check, setCheck] = useState({ phase: "checking" });
  const onCheck = useCallback((next) => setCheck(next.phase === "done" ? { phase: "done", runId: typeof next.runId === "string" ? next.runId : null } : { phase: next.phase, reason: next.reason }), []);
  const [resetSignal, setResetSignal] = useState(0);
  const [resetMsg, setResetMsg] = useState("");
  const [theme, setTheme] = useState(initialTheme);
  const [fontStep, setFontStep] = useState(initialFont);
  const pickTheme = (next) => {
    try { if (next === "auto") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, next); } catch { /* not remembered */ }
    setTheme(next);
  };
  // The picker only sets data-theme; the shared stylesheet does the rest ("auto" follows the system setting).
  useEffect(() => { if (theme === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { applyFontSize(fontStep); try { localStorage.setItem(FONT_KEY, fontStep); } catch { /* not remembered */ } }, [fontStep]);
  const lab = useLab({ mode, vertical, scenario: scenarioId });
  const ev = useEvaluator(lab);
  const presets = useMemo(() => (story ? buildPresets(story.cast) : []), [story]);

  // `known` is true only once the server has said which mode it holds (or a switch succeeded): until then, and when /api/info fails, the modal shows nothing.
  const [known, setKnown] = useState(false);
  useEffect(() => { getJson("/api/info").then((i) => { setModeState((m) => m || i.mode || (i.source === "real" ? "live" : "mock")); setKnown(true); }, () => setKnown(false)); }, []);
  useEffect(() => {
    let live = true; // a late story for a vertical the visitor has already left is dropped
    getJson(`/api/story?vertical=${encodeURIComponent(vertical)}`).then((j) => { if (live) { setStory(j); setError(null); } }, (e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [vertical]);
  useEffect(() => {
    const on = () => setTab(tabFromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  useEffect(() => { ev.setForm(null); ev.setDecision(null); }, [mode, vertical]); // eslint-disable-line react-hooks/exhaustive-deps
  // Rule 19: switching is a server call (POST /api/mode with exactly {source}), then the data reloads so the modal,
  // mode badge and every tab reflect the mode the server answered with.
  const [modeError, setModeError] = useState(null);
  const setMode = async (m) => {
    setModeError(null);
    const r = await postJson("/api/mode", { source: m === "live" ? "real" : "mock" });
    if (!r.ok) { setModeError(r.body?.detail || r.body?.error || `HTTP ${r.status}`); return; }
    if (m === "live" && mode !== "live") setCheck({ phase: "checking" }); // entering Real mounts the gateway card, which runs a new check
    // The mode change re-runs useLab's loader. Reloading through the old closure here can put the old mode's state back on the page.
    setModeState(r.body?.mode || m); setKnown(true);
  };
  const select = (id, scenarioId) => {
    setTab(id);
    // A named hold opens its own committed scenario, not whichever scenario the visitor last viewed.
    if (scenarioId && story?.scenarios?.some((s) => s.id === scenarioId)) setScenarioId(scenarioId);
    try { window.history.replaceState(null, "", `#${id}`); } catch { /* ignore */ }
  };
  const shelfUrl = useShelfUrl();
  useEffect(() => {
    const on = (e) => {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === "p" || e.key === "P") setPresenter((v) => !v);
      else if (e.key === "Escape") setPresenter(false);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  // Reset: the server clears this workspace's engines (requests, grants, receipts, the platforms' own state, outbox, audit and the clock); the diagram goes
  // back in place; the view reloads.
  const reset = useCallback(async () => {
    const ok = await resetWorkspace().catch(() => false);
    setResetSignal((n) => n + 1);
    ev.setForm(null); ev.setDecision(null);
    await lab.reload();
    setResetMsg(ok ? "Reset: your workspace's approvals, outbox, audit trail, edited policy and the lab clock are back to the start, and the diagram is back in place." : "Reset failed on the server; the view was reloaded.");
  }, [lab.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // Until the shared Console kit is published, Story's site/full/details targets all name this one Details page.
  // They are host-interface names, not restored consumer views; switches never clear or re-run the conversation.
  const auto = useAutoStory({ labId: "aip-details", site: { story: { header: story?.title, lead: story?.intro } }, prompts: runHost?.prompts || [], enabled: !!runHost,
    api: { view: "details", setView: () => {}, sendPrompt: runHost?.ask, answerHold: runHost?.autoStory?.answerHold,
      runHops: runHost?.autoStory?.runHops, busy: runHost?.busy || false, held: runHost?.autoStory?.held || false,
      mode: runHost?.autoStory?.mode, modeKnown: runHost?.autoStory?.modeKnown, open: () => {} } });
  const onRunHost = useCallback((host) => { setRunHost(host); }, []);
  const startOver = useCallback((options) => {
    if (options?.story) auto.demoStory?.onChange("demo");
    runHost?.clear(options);
  }, [auto.demoStory?.onChange, runHost?.clear]);
  const shellBar = {
    brand: { mark: "AIP", name: "AI Policies LAB" },
    nav: { items: TABS, current: tab, onSelect: select },
    mode: { value: !known || !mode ? null : mode === "live" ? "real" : "mock", onChange: (v) => setMode(v === "real" ? "live" : "mock"), realAvailable: true },
    vertical: { value: vertical, onChange: setVertical, options: story ? story.verticals : ["airlines"] },
    theme: { value: theme, onChange: pickTheme },
    fontSize: { value: fontStep, onChange: setFontStep },
    present: { active: presenter, onToggle: () => setPresenter((v) => !v) },
    talkTrack: { active: tab === "talk", onToggle: () => select("talk") },
    shelfUrl: shelfUrl || undefined,
    help: { onClick: () => setHelpOpen(true), title: "What this lab is, and what is simulated" },
    onReset: reset,
    demoStory: auto.demoStory,
  };

  const ready = story && mode && known;
  const props = { story, mode, vertical, lab };
  const details = (slot) => (
    <main className="page">
      {modeError && <p className="app-error" role="alert" data-testid="mode-error">{modeError}</p>}
      <p className="sr-only" role="status" aria-live="polite">{resetMsg}</p>
      {!presenter && story && <p className="page-intro">{story.intro}</p>}
      <div id={`panel-${tab}`} className="page-panel">
        {slot}
        {slot ? <section className="secondary-tools" aria-label="Lab details">
          <div className="secondary-tools__body">
            <div className="lab-verification" title="Open the lab's verification record"><VerifyMark id="ai-policies-lab" /></div>
            {error || lab.error ? <p className="app-error" role="alert">Could not load the lab ({error || lab.error}). Is the server running?</p> : !ready ? <p className="muted">Loading...</p> : (
          <>
            {mode === "live" && <GatewayHop onCheck={onCheck} />}
            {presenter && tab !== "talk" && (
              <aside className="presenter-say" data-testid="presenter-say" aria-label="Talk track">
                {story.talkTrack.filter((t) => (PRESENTER_TALK[tab] || []).includes(t.id)).map((t) => <p key={t.id}><strong>{t.title}.</strong> {t.say}</p>)}
              </aside>
            )}
            {tab === "evaluate" && <EvaluateTab {...props} ev={ev} scenarioId={scenarioId} setScenarioId={setScenarioId} step={step} setStep={setStep} />}
            {tab === "policies" && <PoliciesTab {...props} />}
            {tab === "approvals" && <ApprovalsTab {...props} ev={ev} />}
            {tab === "where" && <WhereTab {...props} ev={ev} presets={presets} />}
            {tab === "closed" && <FailClosedTab {...props} ev={ev} presets={presets} />}
            {tab === "diagram" && <DiagramTab vertical={vertical} resetSignal={resetSignal} last={lab.last} />}
            {tab === "talk" && <TalkTrack talk={story.talkTrack} />}
            {mode === "live" && WORKING_TABS.includes(tab) && <LastAction last={lab.last} />}
            {WORKING_TABS.includes(tab) && <RunObs source={mode === "live" ? "real" : "mock"} vertical={vertical} scenarioId={lab.scenario?.id} check={check} />}
          </>
            )}
          </div>
        </section> : null}
      </div>
    </main>
  );
  return (
    <div className={`app${presenter ? " app--presenter" : ""}`}>
      <ShellBar {...shellBar} />
      {error || lab.error || !ready ? details(null) : (
        details(
          <ConsoleRun story={story} mode={mode} modeKnown={known} liveState={lab.state} onNavigate={select} onRun={lab.reload} onHost={onRunHost} resetSignal={resetSignal}>
            {({ agent, layoutProps }) => <AgentRunLayout {...layoutProps} onStartOver={startOver} agent={agent} />}
          </ConsoleRun>,
        )
      )}
      {auto.bar}
      <HelpDialog isOpen={helpOpen} onClose={() => setHelpOpen(false)} sections={HELP_SECTIONS} docsUrl="https://github.com/curtismu7/ai-policies-LAB#readme" />
      <ModeModal mode={!known || !mode ? null : mode === "live" ? "real" : "mock"} lines={MODE_LINES} storageKey="aip-mode" />
    </div>
  );
}
