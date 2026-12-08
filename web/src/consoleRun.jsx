// One named conversation and one selected evaluation, retained on Details until the shared Console kit is published.
// Typed text never becomes a tool call: only a named request from the server's discovery payload runs.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AgentColumn from "./agent-run/AgentColumn.jsx";
import EvidenceColumn from "./agent-run/EvidenceColumn.jsx";
import useRevealedHops from "./agent-run/useRevealedHops.js";
import useChatResume from "./agent-run/useChatResume.js";
import Beat from "./agent-run/Beat.jsx";
import { nowOf } from "./agent-run/nowLine.js";
import { Json } from "./components/JsonPane.jsx";
import { postJson } from "./api.js";

export const LAB_ID = "/ai-policies-lab/";
export const PROMPTS = [
  { id: "allowed", text: "Read my booking safely and explain every check.", outcome: "PERMIT" },
  { id: "hold", text: "Request my rebooking. If it needs a person, show the reference and wait for approval.", outcome: "HOLD", stops: true },
  { id: "refused", text: "Try the refused security action and explain why an approval cannot lift it.", outcome: "DENY", stops: true },
];
const EMPTY = { hops: [], key: 0, body: null };
const promptOf = (text, prompts) => prompts.find((p) => p.text === text) || null;
let sequence = 0;
const newId = () => `run-${Date.now()}-${++sequence}`;
export const isLocalHop = (h) => h?.note?.includes("Recorded by the lab") || h?.kind === "policy-check";

export default function ConsoleRun({ story, mode, modeKnown, liveState, onNavigate, onRun, onHost, resetSignal = 0, children }) {
  const [turns, setTurns] = useState([]);
  const [run, setRun] = useState(EMPTY);
  const [selected, setSelected] = useState(null);
  const [mockStoryHoldShown, setMockStoryHoldShown] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const runRef = useRef(run); runRef.current = run;
  const turnsRef = useRef(turns); turnsRef.current = turns;
  const modeRef = useRef(mode); modeRef.current = mode;
  const verticalRef = useRef(story?.vertical); verticalRef.current = story?.vertical;
  const live = useRevealedHops({ hops: run.hops, runKey: run.key, holds: "terminal" });
  const prompts = useMemo(() => story?.prompts?.map((p) => {
    const base = PROMPTS.find((item) => item.id === p.id);
    return { ...base, ...p, text: p.prompt || base?.text, outcome: p.id === "allowed" ? "allowed" : p.id === "hold" ? "held" : "refused" };
  }) || PROMPTS.map((p) => ({ ...p, outcome: p.id === "allowed" ? "allowed" : p.id === "hold" ? "held" : "refused" })), [story?.prompts]);

  const clear = useCallback((options = {}) => {
    generation.current += 1;
    setTurns([]); setSelected(null); setMockStoryHoldShown(false); setError("");
    setRun({ ...EMPTY, key: options.generation || runRef.current.key + 1 });
  }, []);

  const ask = useCallback(async (raw, restored = null, noHold = false) => {
    const said = String(raw || "").trim();
    if (turnsRef.current.some((t) => t.working)) return;
    const prompt = promptOf(said, prompts) || prompts.find((p) => p.id === restored?.ucId);
    if (!prompt) {
      setTurns((list) => [...list, { id: newId(), you: said, who: "AirGuard assistant", status: "nomatch", working: false,
        outcome: "INFO", text: "Choose one of the three named examples. This lab intentionally does not turn free text into a tool, token, route or approval reference." }]);
      return;
    }
    if (noHold) return; // an answered hold requires the existing explicit Evaluate retry, never an automatic run.
    const token = ++generation.current;
    const id = restored?.id || newId();
    setError(""); setSelected(null); setMockStoryHoldShown(false); setRun((old) => ({ ...EMPTY, key: old.key }));
    setTurns((list) => restored ? list.map((t) => t.id === id ? { ...t, working: true, interrupted: false } : t)
      : [...list, { id, you: said, ucId: prompt.id, working: true }]);
    const r = await postJson("/api/consumer/run", { case: prompt.id, mode: modeRef.current, vertical: verticalRef.current }).catch(() => ({ ok: false, status: 0, body: {} }));
    if (generation.current !== token || !turnsRef.current.some((t) => t.id === id)) return;
    if (r.body?.ok !== true || !r.body?.result) {
      setTurns((list) => list.map((t) => t.id === id ? { ...t, working: false, status: "error", outcome: "ERROR", text: r.body.detail || `The named request could not run (HTTP ${r.status || "unavailable"}). No other call was substituted.` } : t));
      return;
    }
    const body = r.body;
    const result = { who: "AirGuard assistant", text: body.text, outcome: body.outcome, hops: body.hops || [] };
    setRun((old) => ({ body, hops: result.hops, key: old.key + 1 }));
    setTurns((list) => list.map((t) => t.id === id ? { ...t, ...result, working: false } : t));
    onRun?.();
  }, [prompts, onRun]);

  useChatResume({ labId: LAB_ID, turns, setTurns, mode: mode === "live" ? "real" : "mock", modeKnown,
    rebuild: (t, { noHold } = {}) => { if (t.ucId === "allowed") ask(t.you, t, noHold); } });

  const context = useRef({ mode, vertical: story?.vertical, resetSignal });
  useEffect(() => {
    const old = context.current;
    context.current = { mode, vertical: story?.vertical, resetSignal };
    if (old.mode !== mode || old.vertical !== story?.vertical || old.resetSignal !== resetSignal) clear();
  }, [mode, story?.vertical, resetSignal, clear]);
  useEffect(() => { if (live.last) setSelected(live.last.n); }, [live.last, run.key]);

  const working = turns.some((t) => t.working);
  const result = run.body?.result || null;
  // Mock reads the scenario's final state, but the selected step is an earlier, still-pending result.
  // Its own approval record is authoritative; matching a reused ref in that final state would invent a consumed hold.
  // Refresh from the engine after Approvals or Slack changes it. A decision never changes the
  // original held evaluation or its evidence; it only releases this request's live approval card.
  const currentState = mode === "live" ? liveState?.state || liveState || run.body?.state : run.body?.state;
  const freshApproval = mode === "live"
    ? currentState?.approvals?.find((a) => a.ref === result?.approval?.ref)
    : result?.approval;
  const seenApproval = useRef(null);
  const approvalKey = result?.outcome === "hold" ? `${run.key}:${result.approval?.ref}` : null;
  if (freshApproval) seenApproval.current = approvalKey;
  // An older state response may not contain the just-created hold yet. Once this run's own reference
  // has been observed, subsequent refreshed state is authoritative and cannot be replaced by its snapshot.
  const stateObserved = seenApproval.current === approvalKey;
  const approval = result?.outcome === "hold" ? freshApproval || (mode === "live" && stateObserved ? null : result.approval) : null;
  const released = mode === "live" && result?.outcome === "hold" && stateObserved && !approval;
  // Expiry is decided only by the engine's forward-only lab clock. Beat's wall-clock timer
  // would otherwise call an open engine approval "Lapsed", so this card has no timer.
  const storyRecording = mode === "mock" && mockStoryHoldShown && result?.outcome === "hold";
  const held = approval?.status === "pending" && !storyRecording;
  const requestStatus = mode === "live" && result?.outcome === "hold" && !held ? approval?.status || (released ? "no longer pending" : null) : null;
  const denyHeld = useCallback(async () => {
    const current = runRef.current.body;
    if (modeRef.current !== "live") return true; // Mock holds are read-only recorded stages, never newly decided.
    const a = current?.state?.approvals?.find((x) => x.ref === current?.result?.approval?.ref && x.status === "pending");
    const approver = a?.eligible?.[0];
    if (!approver) return false;
    const r = await postJson(`/api/approvals/${encodeURIComponent(a.ref)}/decision`, {
      mode: "live", vertical: verticalRef.current,
      decision: { approver, decision: "deny", authLevel: a.required.minAuthLevel, comment: "Denied while starting the named conversation over." },
    }).catch(() => ({ ok: false }));
    if (r.body?.ok !== true || r.body?.result?.status !== "denied") return false;
    onRun?.();
    return true;
  }, [onRun]);
  const last = turns.at(-1);
  const status = working ? "running" : held ? "held" : last?.outcome === "HOLD" ? "handoff" : ["DENY", "ERROR"].includes(last?.outcome) ? "refused" : last ? "done" : "ready";
  const decision = result && !working ? { outcome: run.body.outcome, text: run.body.text } : null;
  const person = story?.cast?.castUser || "traveller";
  const agent = <AgentColumn agent={{ initials: "AG", name: "AirGuard assistant", actingFor: person }} status={status}
    now={nowOf(live)} turns={turns} live={live} scrollKey={`${last?.id || ""}:${live.shown.length}`}
    starter={{ title: "A booking request, bounded by policy", blurb: "Choose one named example. The agent cannot turn arbitrary text into an action." }}
    chips={{ label: "What to type", items: prompts.map((p) => ({ id: p.id, text: p.text, outcome: p.outcome, stops: p.stops, onPick: () => ask(p.text) })) }}
    composer={{ kind: "chat", onSubmit: ask, running: working, maxLength: 500, placeholder: "Choose an example, or ask what this assistant can do…", history: turns.filter((t) => t.ucId).map((t) => t.you),
      suggestions: { label: "Choose a named request to edit", items: prompts.map((p) => ({ id: p.id, text: p.text })) } }}
    panel={requestStatus ? <p className="muted" role="status" data-testid="named-request-state">The request behind this held result is now <strong>{requestStatus}</strong>. The result above is unchanged. <button type="button" onClick={() => onNavigate("evaluate")}>Offer its reference on Evaluate</button> to make an explicit retry; nothing was replayed.</p> : storyRecording ? <p className="muted" role="status" data-testid="named-recorded-hold"><strong>Recorded hold: {approval.ref}</strong> {result.reason || run.body.text} Open Approvals to inspect its recorded final state. Nothing was approved or replayed.</p> : null}
    beat={held ? <Beat title="Waiting for a person; no tool was run" generation={`${run.key}:${approval.ref}`} expiresAt={null} steps={[]}
      actions={<button type="button" className="primary" onClick={() => onNavigate("approvals", run.body.scenarioId)}>Open Approvals</button>}>
      <p><strong>Reference:</strong> <code>{approval.ref}</code></p>
      <p>{result.reason || run.body.text}</p>
      {mode === "live" && currentState?.clock?.now && <p className="muted">Lab clock: {currentState.clock.now}. Request expiry: {approval.expiresAt}. Only the engine’s advancing lab clock can expire this request.</p>}
      {(approval.required || approval.roles) && <p>Needs {approval.required?.approvers ?? approval.approvers} approver(s) with {(approval.required?.roles || approval.roles || []).join(" or ")} at authentication level {approval.required?.minAuthLevel ?? approval.minAuthLevel} or stronger. The requester cannot approve their own call.</p>}
      <p className="muted">After the named approver decides, use “Offer this reference on the Evaluate tab” and run it explicitly. This page never retries or consumes the approval automatically.</p>
    </Beat> : null}
    onStartOver={clear} />;
  const evidence = <EvidenceColumn hops={run.hops} shown={live.shown} selected={selected} onSelect={setSelected} onCloseDetail={() => setSelected(null)}
    decision={decision} started={Boolean(run.body)} runKey={run.key} working={working || live.playing} JsonView={Json} onReplay={live.replay}
    onSkip={live.playing ? live.skip : undefined} saveTurns={turns.filter((t) => t.ucId === run.body?.caseId).slice(-1)}
    starterCast={["browser", "agent", "authorize", "hitl"]} holds="terminal" real={mode === "live"}
    lead={<><p className="ev-muted">Actual local evaluation stages from this exact result. Real shows its own teaching token on the labelled mint hop only; Mock has none. No identity-provider, Slack, gateway or observability event is inferred.</p>{error && <p role="alert">{error}</p>}</>}
    hint="Choose a recorded stage to see what the local engine returned. Real Tokens decodes the labelled lab-minted token; Mock tokens reports none." />;
  const layoutProps = { labId: LAB_ID, onStartOver: clear, denyHeld, heldAt: "the lab's Approvals tab", evidence };
  // Mock Story acknowledges that this recorded hold was presented. The hold remains visible
  // evidence, no decision is written, and its explicit Evaluate-retry rule stays intact.
  const answerHold = useCallback(async () => {
    if (modeRef.current !== "mock") return false;
    setMockStoryHoldShown(true); // releases the composer: the shared Beat is replaced by read-only evidence
    return true;
  }, []);
  const runHops = useCallback(() => runRef.current.hops, []);
  const autoStory = useMemo(() => ({ runHops, held, answerHold, mode: mode === "live" ? "real" : "mock", modeKnown }), [runHops, held, answerHold, mode, modeKnown]);
  const host = useMemo(() => ({ ask, busy: working || live.playing, autoStory, prompts, clear }), [ask, working, live.playing, autoStory, prompts, clear]);
  useEffect(() => { onHost?.(host); }, [onHost, host]);
  return children({ agent, layoutProps, ask, busy: working || live.playing, user: person, autoStory, prompts });
}
