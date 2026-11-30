import { useCallback, useEffect, useRef, useState } from "react";
import { getJson, postJson } from "../api";
import { visible } from "../safeText";
import { SourceTag } from "./Bits";

// The Slack approval channel (lab-built; server/src/slackBridge.js). The server holds every token and id: this panel only ever sees state words, counts and the lab's own invented
// message text. Mock calls nothing; Real with no Slack settings uses the in-process stub (clickable here, nothing leaves this machine); Real with the owner's own tokens posts
// to real Slack and the click happens in Slack.

// One plain sentence per code the server can name. A code with no sentence is shown as the code itself, never swallowed.
export const SLACK_CODE_TEXT = {
  slack_config_invalid: "The Slack settings are half set or malformed, so the channel is off. Nothing was sent.",
  slack_not_connected: "Slack is not connected, so nothing was posted.",
  slack_unreachable: "Slack could not be reached.",
  slack_timeout: "Slack did not answer in time.",
  slack_auth_failed: "Slack refused the token.",
  slack_rate_limited: "Slack asked the lab to slow down.",
  slack_channel_error: "Slack would not take a message for that channel or person (is the bot in the channel?).",
  slack_scope_missing: "The Slack app is missing a permission (scope).",
  slack_update_failed: "The message could not be edited.",
  slack_api_error: "Slack answered with an error the lab does not name.",
  slack_http_error: "Slack answered with an HTTP error.",
  slack_bad_reply: "Slack's answer could not be read.",
  slack_reply_too_large: "Slack's answer was larger than the lab accepts.",
  slack_host_refused: "The lab refused an address that is not Slack.",
  slack_bad_ws_host: "The lab refused a websocket address that is not Slack.",
  slack_blocked: "The lab's network guard refused the call.",
  slack_ws_closed: "The Slack connection closed.",
  slack_ws_failed: "The Slack connection could not be opened.",
  slack_registry_full: "The lab holds as many Slack messages as it allows; Reset to start again.",
  user_not_mapped: "That Slack user is not mapped to an approver in the lab, so the click did nothing.",
  unknown_action: "That click is not one the lab issued, so it did nothing.",
  stale_payload: "That click is for a message or request the lab no longer holds, so it did nothing.",
  already_decided: "That request was already decided; a decision is final.",
  expired: "That request has expired, so a late click is ignored.",
  self_approval: "The person the call acts for cannot approve it.",
  role_missing: "That person does not hold a role the request names.",
  auth_too_weak: "That person's declared sign-in is weaker than the request demands.",
  auth_level_not_available: "That person cannot present a sign-in that strong.",
  duplicate_approver: "That person already signed; a second signature counts once.",
  approval_unknown: "The lab has no such request.",
  payload_too_large: "That click was larger than the lab accepts.",
  internal_error: "The lab could not process that click and refused it.",
};
export const codeText = (code) => SLACK_CODE_TEXT[code] || `Refused (${code}).`;

const CHIP = {
  mock: ["Mock: nothing posted", "none"],
  stub: ["not configured: the in-process stub is in use", "warn"],
  connecting: ["connecting", "warn"],
  connected: ["connected", "ok"],
  error: ["error", "bad"],
};
function chipOf(mode, s) {
  if (mode !== "live" || !s || s.transport === "none" && s.state !== "error") return CHIP.mock;
  if (s.state === "error") return [`error: ${s.error || "unknown"}`, "bad"];
  if (s.transport === "stub") return CHIP.stub;
  return CHIP[s.state] || CHIP.error;
}

export default function SlackPanel({ mode, vertical, lab }) {
  const [slack, setSlack] = useState(null);
  const [fetchError, setFetchError] = useState(null);
  const [as, setAs] = useState("approver");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const live = mode === "live";

  const load = useCallback(() => {
    const mine = ++seq.current;
    return getJson(`/api/slack?vertical=${encodeURIComponent(vertical)}`).then((j) => { if (mine === seq.current) { setSlack(j); setFetchError(null); } }, (e) => { if (mine === seq.current) setFetchError(e.message); });
  }, [vertical]);
  // Reload when the mode, the vertical or the last action changes, and poll while the channel is still connecting.
  useEffect(() => { setSlack(null); setResult(null); }, [mode, vertical]);
  useEffect(() => { load(); }, [load, mode, lab.last?.at, lab.state?.counts?.approvals]);
  useEffect(() => {
    if (!live || slack?.state !== "connecting") return undefined;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [live, slack?.state, load]);

  const click = async (ref, decision) => {
    setBusy(true);
    try {
      const r = await postJson("/api/slack/stub-click", { mode, vertical, ref, decision, as });
      setResult(r.body?.ok ? { ok: true, text: r.body.duplicate ? "Pressed again: nothing changed (a double click counts once)." : `Decided through the stub: ${r.body.approval || "ok"}.` } : { ok: false, code: r.body?.error || `HTTP ${r.status}` });
      await Promise.all([load(), lab.reload()]);
    } finally { setBusy(false); }
  };

  const [chip, chipState] = chipOf(mode, slack);
  const stubUsers = slack?.stubUsers || [];
  return (
    <section className="panel slackpanel" data-testid="slack" aria-label="Slack approval channel">
      <h3 className="panel__sub">Slack approval channel <SourceTag source="invented" /></h3>
      <p>
        <span className="tag" data-state={chipState} data-testid="slack-chip">{chip}</span>
        {live && slack?.transport === "real" ? <span className="muted"> {slack.mapped} Slack {slack.mapped === 1 ? "person is" : "people are"} mapped to approvers.</span> : null}
      </p>
      {!live ? <p className="muted" data-testid="slack-note">Mock reads tables and posts nothing, to the stub or to Slack. Switch to Real: with no Slack settings the lab uses an in-process stub (nothing leaves this machine) and you can click its buttons here; with the owner's own tokens in the lab's <code>.env</code> it posts to the real Slack.</p> : null}
      {live && slack?.transport === "stub" ? <p className="muted" data-testid="slack-note">The stub stands in for Slack's two surfaces the lab uses (posting a message, and the button click that Socket Mode would deliver). It sends nothing anywhere. A click is accepted only from a person mapped to an approver; the stub's people declare sign-in level 2 (a push approval) for themselves.</p> : null}
      {live && slack?.transport === "real" ? <p className="muted" data-testid="slack-note">Real Slack: the lab posted the held call to one configured channel and waits for the click over an outbound websocket (only slack.com is reachable). The lab's own engine still decides; the Slack ids and tokens never appear here.</p> : null}
      {live && slack?.transport === "none" && slack?.state === "error" ? <p className="field-error" role="alert" data-testid="slack-error">{codeText(slack.error)}</p> : null}
      {live && slack?.transport === "real" && slack?.state === "error" ? <p className="field-error" role="alert" data-testid="slack-error"><code>{slack.error}</code>: {codeText(slack.error)} Switch to Mock and back to Real to try again.</p> : null}
      {fetchError ? <p className="field-error" role="alert">Could not read the Slack channel's state ({fetchError}).</p> : null}

      {live && slack?.messages?.length ? slack.messages.map((m) => (
        <article className="slackmsg" key={m.ref} data-testid={`slack-msg-${m.ref}`} data-state={m.state}>
          <h4 className="panel__sub">{m.state === "failed" ? "Not posted" : slack.transport === "stub" ? "In the stub" : "In Slack"}: <code>{m.ref}</code>{m.title ? <> <span className="tag" data-state={m.title.startsWith("Approval") ? "warn" : m.title.startsWith("Denied") || m.title.startsWith("Expired") ? "bad" : "ok"}>{m.title}</span></> : null}</h4>
          {m.state === "failed" ? <p className="field-error" role="alert" data-testid={`slack-failed-${m.ref}`}><code>{m.code}</code>: {codeText(m.code)} The request stays open here; nothing can be approved from Slack. Evaluate the same call again to retry the post.</p> : null}
          {m.body ? <pre className="slackmsg__body" data-testid={`slack-body-${m.ref}`}>{visible(m.body)}</pre> : null}
          {m.syncCode ? <p className="muted">The message could not be edited: <code>{m.syncCode}</code>.</p> : null}
          {slack.transport === "stub" && m.state === "posted" ? (
            <div className="seg">
              <button type="button" disabled={!m.clickable || busy} onClick={() => click(m.ref, "approve")} data-testid={`slack-approve-${m.ref}`}>Approve in Slack as {labelOf(stubUsers, as)}</button>
              <button type="button" disabled={!m.clickable || busy} onClick={() => click(m.ref, "deny")} data-testid={`slack-deny-${m.ref}`}>Deny in Slack as {labelOf(stubUsers, as)}</button>
            </div>
          ) : null}
        </article>
      )) : null}
      {live && slack?.transport === "stub" ? (
        <div className="filters">
          <label>Click as (a Slack user in the stub) <SourceTag source="invented" />
            <select value={as} onChange={(e) => setAs(e.target.value)} data-testid="slack-as">
              {stubUsers.map((u) => <option key={u.as} value={u.as}>{u.mapped ? `${u.person || u.as} (${u.as}, level ${u.level})` : "a stranger (not mapped to anyone)"}</option>)}
            </select>
          </label>
        </div>
      ) : null}
      {result ? (result.ok ? <p className="muted" role="status" data-testid="slack-result">{result.text}</p> : <p className="field-error" role="alert" data-testid="slack-result"><code>{result.code}</code>: {codeText(result.code)}</p>) : <p className="sr-only" role="status" data-testid="slack-result" />}
      {live && !slack?.messages?.length && !fetchError ? <p className="muted" data-testid="slack-empty">No Slack message yet. Evaluate a call that is held for a person and its rule's channel is Slack: the request is posted here.</p> : null}
      {live && slack?.events?.length ? (
        <details data-testid="slack-events"><summary>What the channel did ({slack.events.length})</summary>
          <div className="scroll"><table className="tbl tbl--wide"><thead><tr><th>Step</th><th>Request</th><th>Result</th><th>Code</th><th>By</th></tr></thead>
            <tbody>{slack.events.slice(-12).map((e) => <tr key={e.n}><td>{e.kind}</td><td>{e.ref ? <code>{e.ref}</code> : "-"}</td><td>{e.result}</td><td>{e.code ? <code>{e.code}</code> : "-"}</td><td>{e.by || "-"}</td></tr>)}</tbody></table></div>
        </details>
      ) : null}
    </section>
  );
}

function labelOf(users, as) {
  const u = users.find((x) => x.as === as);
  return !u ? as : u.mapped ? (u.person || u.as) : "a stranger";
}
