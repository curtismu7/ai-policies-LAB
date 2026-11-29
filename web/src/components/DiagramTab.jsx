import { useEffect, useMemo, useState } from "react";
import PatternDiagram from "./PatternDiagram";
import { getJson } from "../api";

const NAMES = [["layers-and-hold", "One call through the layers"], ["where-it-runs", "Where it can run"]];

/** C1 (spec #742): the engine's hops are platform calls — each hop's request URL host maps to the
 * diagram box that plays that role. A hop whose host maps nowhere (an unrecognised simulated
 * endpoint) draws nothing rather than being placed by guesswork. Verdict: the hop's own. */
const HOST_BOX = [
  [/issuer\.lab\.example\/token/, "gw"],            // the lab issuer signs — the gateway is where the token is verified
  [/\.well-known\/jwks/, "gw"],                     // the JWKS check happens at the gateway
  [/lab:\/\/approvals|approver/, "approver"],       // the approver's simulated console
  [/policy:\/\/evaluate/, "layers"],                // the four scope checks
  [/\$\{c\.app\}\.|upstream tool|\/api\//, "tool"], // the upstream tool call
];

export function hopBox(h) {
  const url = typeof h?.request === "object" ? (h.request?.url ?? "") : String(h?.request ?? "");
  for (const [re, box] of HOST_BOX) if (re.test(url)) return box;
  return null;
}

export function hopCalls(hops) {
  if (!Array.isArray(hops)) return [];
  return hops
    .map((h) => {
      const box = hopBox(h);
      return box ? { box, hop: { title: h.label, fact: h.label, verdict: h.verdict ?? "ok", request: h.request, response: h.response } } : null;
    })
    .filter(Boolean);
}

// Diagrams are diagram-studio/1 data loaded by name from the server (rule 17); nothing is drawn from hand-built nodes here.
export default function DiagramTab({ vertical, resetSignal, last = null }) {
  const [pattern, setPattern] = useState(null);
  const [error, setError] = useState(null);
  const [name, setName] = useState("layers-and-hold");
  useEffect(() => {
    let live = true; // a late answer for a diagram or vertical the visitor has already left is dropped
    setPattern(null);
    getJson(`/api/diagram?vertical=${encodeURIComponent(vertical)}&name=${name}`).then((j) => { if (live) setPattern(j); }, (e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [vertical, name]);
  // The engine's last-run hops ride on the arrows whose boxes play their role (C1): the expanded box
  // shows the platform call. A hop lands on every arrow leaving its box (the call fans out).
  const withHops = useMemo(() => {
    if (!pattern) return null;
    const calls = hopCalls(last?.hops);
    if (!calls.length) return pattern;
    const steps = pattern.steps.map((st) => ({ ...st }));
    for (const c of calls) {
      for (const st of steps) {
        if (st.from === c.box && !st.hop) { st.hop = c.hop; break; }
      }
    }
    return { ...pattern, steps };
  }, [pattern, last]);
  if (error) return <p className="field-error" role="alert">Could not load the diagram ({error}).</p>;
  return (
    <>
      <div className="seg" role="group" aria-label="Diagram">
        {NAMES.map(([id, label]) => <button key={id} type="button" aria-pressed={name === id} onClick={() => setName(id)} data-testid={`dg-${id}`}>{label}</button>)}
      </div>
      {withHops ? <PatternDiagram key={name} pattern={withHops} resetSignal={resetSignal} /> : <p className="muted">Loading...</p>}
    </>
  );
}
