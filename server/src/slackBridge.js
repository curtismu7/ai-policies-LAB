// The Slack approval channel: posts a held call to Slack, takes the click on its button, and lets the lab's OWN engine decide. The engine stays the only decider; Slack is
// one more way for a mapped person to present "approve" or "deny" (the lab's own channel, built on Slack's public Web API and Socket Mode; it does not claim to be how
// Privilege delivers to Slack: our own tenant note says that delivery never fired).
//
//   Mock / no Slack settings   an in-process STUB of the two Slack surfaces (slackTransport.js): the whole flow runs offline, zero outbound
//   Real + both tokens         real Slack: chat.postMessage over https, the click over an OUTBOUND Socket Mode websocket; only slack.com / *.slack.com are reachable
//   Real + a bad/half config   the channel is OFF (slack_config_invalid); it never falls back to the stub, so a half-configured setup cannot look like a working one
//
// A click is accepted only if ALL hold: a well-formed block_actions payload with ONE known action id and a `<ref>.<nonce>` value; the nonce is one this lab issued; the channel and
// message ts are the ones it posted; the Slack user is mapped to a roster slot. Every other case fails closed with a named code, changes nothing and is listed on the page.
// What the engine then enforces is unchanged: roles, self-approval, sign-in level, single use, binding to the exact call, expiry, hard denials (which never open a message).
import crypto from 'node:crypto';
import { SLOTS } from './slackConfig.js';
import { SlackError, createRealTransport, createStubTransport } from './slackTransport.js';
import { cleanFree } from './credentials.js';

export const LIMITS = { records: 1000, events: 50, payload: 16 * 1024, text: 2800 };
export const ACTIONS = { aip_approve: 'approve', aip_deny: 'deny' };
// The stub's people: ids that mean nothing outside this process. Each declares level 2 ("push approval") so the default hold can be signed; the page says so.
export const STUB_USERS = { approver: 'USTUBAPPR1', approver2: 'USTUBAPPR2', security: 'USTUBSECUR', user: 'USTUBREQST', user2: 'USTUBREQS2', stranger: 'USTUBSTRNG' };
const STUB_LEVEL = 2;
const VALUE = /^(apr-\d{4,8})\.([0-9a-f]{16})$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- the message: plain text only ------------------------------------------------------------------------------------------------------------
// Built from the lab's own names (catalog, roster, ids it wrote) and passed through the shared masker. Slack `plain_text` is never read as mrkdwn and never expands a mention
// or a link, so nothing a visitor typed can become formatting or a ping. No argument name or value is ever included.
const c = (v, n = 60) => cleanFree(v, n);
const TITLE = { pending: 'Approval needed', approved: 'Approved', denied: 'Denied', expired: 'Expired', consumed: 'Approved and used', reset: 'Closed: the lab was reset' };
export function renderMessage(rec, view) {
  const status = view ? view.status : 'reset';
  const lines = [`Request ${c(rec.ref, 20)}`];
  if (view) {
    lines.push(`${c(view.tool)} on ${c(view.app)}, for ${c(view.requester)}`);
    lines.push(view.bound.kind === 'call' ? `Bound to the exact call (hash ${c(String(view.bound.callHash).slice(0, 12), 12)}...), single use` : `Bound to a fixed period of ${Number(view.bound.windowMin) || 0} minutes`);
    lines.push(`Needs ${Number(view.required.approvers) || 1} approver(s) holding ${view.required.roles.map((r) => c(r)).join(' or ')} at sign-in level ${Number(view.required.minAuthLevel) || 1} or stronger`);
    lines.push(`Signatures: ${view.approvals.length} of ${Number(view.required.approvers) || 1}`);
    lines.push(`The request expires ${c(view.expiresAt, 30)} (lab clock)`);
  }
  if (status === 'pending') lines.push('Only a person mapped in the lab can decide this. The lab decides, not Slack.');
  else if (status === 'expired') lines.push('Expired: a click now is ignored.');
  else if (status === 'reset') lines.push('A click now is ignored.');
  else lines.push(`Decided: ${status}. A click now is ignored.`);
  lines.push('Invented demo data from the AI Policies lab.');
  const title = TITLE[status] || 'Closed';
  const body = lines.join('\n').slice(0, LIMITS.text);
  const value = `${rec.ref}.${rec.nonce}`;
  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: title, emoji: false } },
    { type: 'section', text: { type: 'plain_text', text: body, emoji: false } },
    ...(status === 'pending' ? [{ type: 'actions', block_id: `aip_${rec.ref}`, elements: [
      { type: 'button', action_id: 'aip_approve', text: { type: 'plain_text', text: 'Approve', emoji: false }, style: 'primary', value },
      { type: 'button', action_id: 'aip_deny', text: { type: 'plain_text', text: 'Deny', emoji: false }, style: 'danger', value },
    ] }] : []),
  ];
  // The top-level `text` is only the notification fallback, but Slack reads it as mrkdwn: the three characters Slack asks to be escaped (& < >) are, so nothing in it can be a link or a mention.
  const text = `${title}: ${body.split('\n').slice(0, 2).join(' - ')}`.slice(0, 300).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return { title, text, body, blocks, status };
}

export function createSlackBridge({
  config = { state: 'none' }, workspaces, decide, log = () => {}, setAllowedDomains = () => {},
  makeReal = (cfg, onChange) => createRealTransport({ botToken: cfg.botToken, appToken: cfg.appToken, channel: cfg.channel, onChange }),
  stub = createStubTransport(),
} = {}) {
  let transport = null; let live = false; let lastCode = null;
  const byNonce = new Map(); const byRef = new Map(); const events = [];
  let seq = 0;

  const event = (rec, kind, result, code, by) => {
    events.push({ n: ++seq, at: new Date().toISOString(), ws: rec?.ws ?? null, vertical: rec?.vertical ?? null, ref: rec?.ref ?? null, kind, result, code: code ?? null, by: by ?? null });
    if (events.length > LIMITS.events) events.shift();
  };
  const refKey = (ws, vertical, ref) => `${ws}|${vertical}|${ref}`;
  const approversNow = () => (transport?.kind === 'stub'
    ? new Map(Object.entries(STUB_USERS).filter(([slot]) => slot !== 'stranger').map(([slot, id]) => [id, { slot, level: STUB_LEVEL }]))
    : config.state === 'ready' ? config.approvers : new Map());

  // ---- mode: Real switches the channel on, Mock off ----
  async function setLive(on) {
    if (on === live) return;
    live = on;
    if (!on) {
      const t = transport; transport = null; setAllowedDomains([]);
      if (t?.kind === 'real') await t.stop();
      return;
    }
    if (config.state === 'none') { transport = stub; await stub.start(handleInteraction); return; }
    if (config.state === 'invalid') { lastCode = config.code; log(`slack: off (${config.code})`); return; }
    setAllowedDomains(['slack.com']); // only now, with both tokens present and well-formed
    const t = makeReal(config, ({ state, code }) => { lastCode = code; log(`slack: ${state}${code ? ` (${code})` : ''}`); });
    transport = t;
    await t.start(handleInteraction);
    if (!live) await t.stop(); // switched back to Mock while the socket was still opening
  }
  function status() {
    if (!live) return { transport: 'none', state: 'not_configured', error: null, mapped: 0 };
    if (config.state === 'invalid') return { transport: 'none', state: 'error', error: config.code, mapped: 0 };
    if (!transport) return { transport: 'none', state: 'not_configured', error: null, mapped: 0 };
    if (transport.kind === 'stub') return { transport: 'stub', state: 'not_configured', error: null, mapped: approversNow().size };
    const s = transport.status();
    const state = s.state === 'connected' ? 'connected' : s.state === 'error' ? 'error' : 'connecting';
    return { transport: 'real', state, error: s.code, mapped: approversNow().size };
  }

  // ---- posting and keeping the message in step with the request ----
  const viewOf = (rec) => {
    const e = workspaces.peek(rec.ws, rec.vertical); const a = e?.approvals.find((x) => x.ref === rec.ref);
    return a ? e.approvalView(a) : null;
  };
  // One edit at a time per message, each reading the request's state when it RUNS, so two edits can never finish out of order and leave a stale message.
  function sync(rec) {
    rec.chain = (rec.chain || Promise.resolve()).then(() => doSync(rec));
    return rec.chain;
  }
  async function doSync(rec) {
    const view = viewOf(rec); const m = renderMessage(rec, view);
    const sig = `${m.status}|${view?.approvals.length ?? 0}`;
    if (rec.shown === sig) return;
    if (!transport || transport.kind !== rec.kind) { rec.syncCode = 'slack_not_connected'; return; }
    try { await transport.updateMessage({ channel: rec.channel, ts: rec.ts, text: m.text, blocks: m.blocks }); rec.shown = sig; rec.syncCode = null; rec.preview = m; event(rec, 'edit', 'ok', null); }
    catch (e) { rec.syncCode = e instanceof SlackError ? e.code : 'slack_unreachable'; event(rec, 'edit', 'failed', rec.syncCode); }
  }
  async function post(rec, view) {
    const m = renderMessage(rec, view);
    rec.preview = m;
    if (!transport) { rec.state = 'failed'; rec.code = config.state === 'invalid' ? config.code : 'slack_not_connected'; event(rec, 'post', 'failed', rec.code); return; }
    try {
      const r = await transport.postMessage({ text: m.text, blocks: m.blocks });
      rec.channel = r.channel; rec.ts = r.ts; rec.kind = transport.kind;
      if (byRef.get(refKey(rec.ws, rec.vertical, rec.ref)) !== rec) {
        // Reset ran while the post was in flight: the message exists but nothing may act on it. Close it (best effort) and keep no nonce.
        rec.state = 'failed'; rec.code = 'slack_not_connected';
        const closed = renderMessage(rec, null);
        try { await transport.updateMessage({ channel: r.channel, ts: r.ts, text: closed.text, blocks: closed.blocks }); } catch { /* the message stays; a click on it is stale_payload */ }
        return;
      }
      rec.state = 'posted'; rec.code = null; rec.shown = `${m.status}|${view.approvals.length}`;
      byNonce.set(rec.nonce, rec); event(rec, 'post', 'ok', null);
    } catch (e) { rec.state = 'failed'; rec.code = e instanceof SlackError ? e.code : 'slack_unreachable'; event(rec, 'post', 'failed', rec.code); }
  }

  // Called after every write of a workspace. New holds on the slack channel are posted; known ones are brought up to date (decided or expired in the lab -> the message says so).
  // `retry` is true after an evaluation: a post that failed is tried once more then (the engine returns the same pending request for the same call).
  async function afterAction({ ws, vertical, cast, engine, retry = false }) {
    if (!live || !engine) return;
    for (const a of engine.approvals) {
      if (a.required?.channel !== 'slack') continue;
      const key = refKey(ws, vertical, a.ref);
      let rec = byRef.get(key);
      if (!rec) {
        if (a.status !== 'pending') continue; // never post a request that is already closed
        if (byRef.size >= LIMITS.records) { rec = { ref: a.ref, ws, vertical, state: 'failed', code: 'slack_registry_full', nonce: '' }; byRef.set(key, rec); event(rec, 'post', 'failed', rec.code); continue; }
        rec = { ref: a.ref, ws, vertical, cast, nonce: crypto.randomBytes(8).toString('hex'), state: 'posting', code: null, signers: new Map(), channel: null, ts: null, kind: null };
        byRef.set(key, rec);
        await post(rec, engine.approvalView(a));
      } else if (rec.state === 'failed' && retry && a.status === 'pending' && rec.code !== 'slack_registry_full') {
        rec.state = 'posting';
        await post(rec, engine.approvalView(a));
      } else if (rec.state === 'posted') await sync(rec);
    }
  }

  // ---- the click ----
  async function handleInteraction(payload) {
    const refuse = (code, rec, by) => { event(rec, 'click', 'refused', code, by); return { ok: false, code }; };
    try {
      if (!isObj(payload) || payload.type !== 'block_actions') return refuse('unknown_action');
      if (JSON.stringify(payload).length > LIMITS.payload) return refuse('payload_too_large');
      const actions = payload.actions;
      if (!Array.isArray(actions) || actions.length !== 1 || !isObj(actions[0])) return refuse('unknown_action');
      const decision = typeof actions[0].action_id === 'string' && Object.hasOwn(ACTIONS, actions[0].action_id) ? ACTIONS[actions[0].action_id] : null;
      const m = typeof actions[0].value === 'string' ? VALUE.exec(actions[0].value) : null;
      if (!decision || !m) return refuse('unknown_action');
      const rec = byNonce.get(m[2]);
      if (!rec || rec.ref !== m[1] || rec.state !== 'posted') return refuse('stale_payload');
      if (!live || !transport || transport.kind !== rec.kind) return refuse('slack_not_connected', rec);
      const msgTs = payload.container?.message_ts ?? payload.message?.ts;
      if (payload.channel?.id !== rec.channel || msgTs !== rec.ts) return refuse('stale_payload', rec);
      const userId = typeof payload.user?.id === 'string' ? payload.user.id : '';
      const who = approversNow().get(userId);
      if (!who) return refuse('user_not_mapped', rec);

      // Idempotence: the same person pressing the same button again changes nothing; pressing the other one is refused.
      if (rec.signers.has(userId)) return rec.signers.get(userId) === decision ? (event(rec, 'click', 'duplicate', null, who.slot), { ok: true, duplicate: true }) : refuse('already_decided', rec, who.slot);

      const person = rec.cast[SLOTS[who.slot]];
      const { outcome } = decide({ ws: rec.ws, vertical: rec.vertical, cast: rec.cast, params: { ref: rec.ref, approver: person, decision, authLevel: Math.min(who.level, 3), comment: 'via Slack' } });
      if (!outcome.ok) {
        let code = outcome.code;
        if (code === 'not_pending') { const v = viewOf(rec); code = v?.status === 'expired' ? 'expired' : 'already_decided'; }
        event(rec, 'click', 'refused', code, who.slot);
        await sync(rec); // an expired or already-final request has its message edited (once)
        return { ok: false, code };
      }
      rec.signers.set(userId, decision);
      event(rec, 'click', 'accepted', null, who.slot);
      await sync(rec);
      return { ok: true, approval: outcome.result.status };
    } catch (e) {
      // Fail closed: anything unexpected is a refusal with a fixed code. The error's text is never kept (it could carry anything).
      event(null, 'click', 'refused', 'internal_error');
      return { ok: false, code: e instanceof SlackError ? e.code : 'internal_error' };
    }
  }

  // The stub's "click as": builds the payload Slack would send and gives it to the same handler. Only when the stub is the transport.
  async function stubClick({ ws, vertical, ref, decision, as }) {
    if (!live || transport?.kind !== 'stub') return { ok: false, code: 'slack_not_connected', http: 409 };
    if (typeof as !== 'string' || !Object.hasOwn(STUB_USERS, as)) return { ok: false, code: 'unknown_action', http: 400 };
    if (decision !== 'approve' && decision !== 'deny') return { ok: false, code: 'unknown_action', http: 400 };
    const rec = byRef.get(refKey(ws, vertical, typeof ref === 'string' ? ref : ''));
    if (!rec || rec.state !== 'posted') return { ok: false, code: 'stale_payload', http: 404 };
    const r = await stub.deliver({
      type: 'block_actions', user: { id: STUB_USERS[as] }, channel: { id: rec.channel }, container: { message_ts: rec.ts },
      actions: [{ action_id: decision === 'approve' ? 'aip_approve' : 'aip_deny', value: `${rec.ref}.${rec.nonce}` }],
    });
    return { ...r, http: r.ok ? 200 : 409 };
  }

  async function dropWorkspace(ws) {
    for (const [key, rec] of [...byRef]) {
      if (rec.ws !== ws) continue;
      byRef.delete(key); if (rec.nonce) byNonce.delete(rec.nonce);
      if (rec.state === 'posted' && transport && transport.kind === rec.kind) {
        const m = renderMessage(rec, null);
        try { await transport.updateMessage({ channel: rec.channel, ts: rec.ts, text: m.text, blocks: m.blocks }); event(rec, 'edit', 'ok', null); } catch (e) { event(rec, 'edit', 'failed', e instanceof SlackError ? e.code : 'slack_unreachable'); }
      }
    }
  }

  // What the page may see: words and counts, never a token, a channel id, a message ts or a Slack user id.
  function view(ws, vertical, cast) {
    const s = status();
    const mine = [...byRef.values()].filter((r) => r.ws === ws && r.vertical === vertical);
    return {
      ...s,
      ...(s.transport === 'stub' ? { stubUsers: Object.entries(STUB_USERS).map(([as, id]) => ({ as, level: as === 'stranger' ? null : STUB_LEVEL, mapped: as !== 'stranger', person: as === 'stranger' || !cast ? null : cast[SLOTS[as]] ?? null })) } : {}),
      messages: mine.map((r) => ({ ref: r.ref, state: r.state, code: r.code, syncCode: r.syncCode ?? null, via: r.kind, clickable: r.state === 'posted' && s.transport === 'stub' && r.preview?.status === 'pending', title: r.preview?.title ?? null, body: r.preview?.body ?? null })),
      events: events.filter((e) => e.ws === ws && e.vertical === vertical || (e.ws === null)).map(({ ws: _w, vertical: _v, ...rest }) => rest),
    };
  }

  return { setLive, status, afterAction, handleInteraction, stubClick, dropWorkspace, view, stub, isLive: () => live, lastCode: () => lastCode, _debug: { records: () => byRef.size } };
}
