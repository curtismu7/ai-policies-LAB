// The two Slack surfaces the lab uses, behind one small interface, so the whole approval flow is the same code whether Slack is the in-process stub or the real service:
//
//   chat.postMessage / chat.update   post an approval message with two buttons, and edit it when the request is decided or expires
//   a Socket Mode "interactive" payload   the click on a button, delivered over an OUTBOUND websocket (no public URL, no inbound port)
//
// transport = { kind, start(onInteraction), stop(), status() -> { state, code }, postMessage({text, blocks}) -> { channel, ts }, updateMessage({channel, ts, text, blocks}) }
// Every failure is a SlackError with a NAMED code and a fixed message: nothing Slack or the network said, no URL, no token, is ever put in an error.
// Node's own fetch and WebSocket (Node 26): no Slack SDK, so no dependency to vet. The real transport reaches only slack.com / *.slack.com, over https and wss.

export class SlackError extends Error {
  constructor(code) { super(code); this.name = 'SlackError'; this.code = code; }
}
const fail = (code) => new SlackError(code);

export const SLACK_API = 'https://slack.com/api/';
export const MAX_FRAME = 64 * 1024; // an inbound websocket message larger than this is dropped unread
const MAX_REPLY = 256 * 1024;       // a Web API answer larger than this is refused
export const isSlackHost = (host) => { const h = String(host).toLowerCase().replace(/\.$/, ''); return h === 'slack.com' || h.endsWith('.slack.com'); };
const isLoopback = (host) => /^(localhost|\[?::1\]?|127(\.\d{1,3}){3})$/i.test(String(host));

// Slack's `error` strings (fixed words) -> the lab's codes. Anything unlisted is slack_api_error: the word itself is never kept.
const API_ERRORS = {
  invalid_auth: 'slack_auth_failed', not_authed: 'slack_auth_failed', token_revoked: 'slack_auth_failed', token_expired: 'slack_auth_failed', account_inactive: 'slack_auth_failed', invalid_token: 'slack_auth_failed',
  channel_not_found: 'slack_channel_error', not_in_channel: 'slack_channel_error', is_archived: 'slack_channel_error', user_not_found: 'slack_channel_error', restricted_action: 'slack_channel_error', no_permission: 'slack_channel_error',
  missing_scope: 'slack_scope_missing', ratelimited: 'slack_rate_limited', rate_limited: 'slack_rate_limited',
  message_not_found: 'slack_update_failed', cant_update_message: 'slack_update_failed', edit_window_closed: 'slack_update_failed',
};

// ---- the stub ----------------------------------------------------------------------------------------------------------------------------------
// Keeps every posted message in memory and lets a test, or the page's "click as" buttons, deliver a Slack-shaped interactive payload. Nothing leaves the process.
export function createStubTransport({ channel = 'CSTUBDEMO01' } = {}) {
  let handler = null; let n = 0;
  const messages = [];
  return {
    kind: 'stub',
    async start(onInteraction) { handler = onInteraction; },
    async stop() { /* the stub keeps its messages across a mode switch */ },
    status: () => ({ state: 'stub', code: null }),
    async postMessage({ text, blocks }) {
      const m = { channel, ts: `1780000000.${String(++n).padStart(6, '0')}`, text, blocks, edits: 0 };
      messages.push(m);
      return { channel: m.channel, ts: m.ts };
    },
    async updateMessage({ channel: ch, ts, text, blocks }) {
      const m = messages.find((x) => x.channel === ch && x.ts === ts);
      if (!m) throw fail('slack_update_failed');
      m.text = text; m.blocks = blocks; m.edits += 1;
    },
    // What the lab's click handler receives, exactly as it would from Socket Mode. Resolves to the handler's answer.
    async deliver(payload) { if (!handler) throw fail('slack_not_connected'); return handler(payload); },
    messages: () => messages.map((m) => ({ ...m })),
  };
}

// ---- the real one ------------------------------------------------------------------------------------------------------------------------------
// `apiBase` is a constant in production (SLACK_API); a test passes a loopback base so the SAME code runs against a fake Slack on 127.0.0.1. Every URL is checked against
// the Slack hosts (or loopback, only when the base itself is loopback) before anything is sent, including the websocket address Slack hands back.
export function createRealTransport({
  botToken, appToken, channel, apiBase = SLACK_API, timeoutMs = 5000, connectTimeoutMs = 8000, reconnect = { max: 5, baseMs: 1000 },
  fetchImpl = (...a) => globalThis.fetch(...a), WebSocketImpl = globalThis.WebSocket, onChange = () => {},
} = {}) {
  const base = new URL(apiBase);
  const testMode = isLoopback(base.hostname); // only a loopback base (a test) may use plain http/ws and a loopback websocket
  if (!testMode && (base.protocol !== 'https:' || !isSlackHost(base.hostname))) throw fail('slack_config_invalid');

  let state = 'idle'; let code = null; // idle | connecting | connected | error
  let ws = null; let wanted = false; let attempts = 0; let timer = null; let handshake = null; let helloAt = 0; let onInteraction = null; let settle = null;
  const STABLE_MS = 10000; // a connection that lasted this long clears the reconnect count; one that hellos and drops at once does not
  const set = (s, c = null) => { if (state !== s || code !== c) { state = s; code = c; try { onChange({ state, code }); } catch { /* an observer never breaks the transport */ } } };

  async function call(method, token, body, { form = false } = {}) {
    const url = new URL(method, base);
    if (!(testMode ? isLoopback(url.hostname) : isSlackHost(url.hostname) && url.protocol === 'https:')) throw fail('slack_host_refused');
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
        headers: { authorization: `Bearer ${token}`, 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8' },
        body: form ? '' : JSON.stringify(body ?? {}),
      });
    } catch (e) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') throw fail('slack_timeout');
      if (/network blocked/.test(String(e?.message))) throw fail('slack_blocked');
      throw fail('slack_unreachable');
    }
    if (res.status === 429) throw fail('slack_rate_limited');
    if (!res.ok) throw fail('slack_http_error');
    let text;
    try { text = await res.text(); } catch { throw fail('slack_unreachable'); }
    if (text.length > MAX_REPLY) throw fail('slack_reply_too_large');
    let json;
    try { json = JSON.parse(text); } catch { throw fail('slack_bad_reply'); }
    if (json === null || typeof json !== 'object' || Array.isArray(json)) throw fail('slack_bad_reply');
    if (json.ok !== true) throw fail(typeof json.error === 'string' && Object.hasOwn(API_ERRORS, json.error) ? API_ERRORS[json.error] : 'slack_api_error');
    return json;
  }

  const wsUrlOk = (u) => {
    let url; try { url = new URL(u); } catch { return null; }
    if (testMode ? !(isLoopback(url.hostname) && (url.protocol === 'ws:' || url.protocol === 'wss:')) : !(url.protocol === 'wss:' && isSlackHost(url.hostname))) return null;
    return url;
  };

  function onMessage(data) {
    if (typeof data !== 'string' || data.length > MAX_FRAME) return; // binary or oversized: dropped unread
    let m; try { m = JSON.parse(data); } catch { return; }
    if (m === null || typeof m !== 'object') return;
    if (m.type === 'hello') { helloAt = Date.now(); if (handshake) { clearTimeout(handshake); handshake = null; } set('connected'); settle?.(); return; }
    if (m.type === 'disconnect') { try { ws?.close(); } catch { /* closing anyway */ } return; } // the close handler reconnects
    if (typeof m.envelope_id === 'string' && m.envelope_id.length > 0 && m.envelope_id.length <= 100) {
      // Fail closed: a click is acknowledged and acted on only while the socket is open. An ack that cannot be sent means the click is dropped.
      if (!ws || ws.readyState !== 1) return;
      try { ws.send(JSON.stringify({ envelope_id: m.envelope_id })); } catch { return; }
      if (m.type === 'interactive' && onInteraction) Promise.resolve().then(() => onInteraction(m.payload)).catch(() => { /* the bridge records its own refusals */ });
    }
  }

  // A failure that retrying cannot fix (a bad token, a host that is not Slack) ends the attempt; anything else (network, timeout, a closed socket) is retried, bounded.
  const PERMANENT = new Set(['slack_auth_failed', 'slack_bad_ws_host', 'slack_host_refused', 'slack_blocked', 'slack_scope_missing', 'slack_config_invalid']);
  function failed(c) { settle?.(); if (PERMANENT.has(c)) giveUp(c); else retry(c); }
  async function connect() {
    set('connecting');
    let opened;
    try { opened = await call('apps.connections.open', appToken, null, { form: true }); } catch (e) { return failed(e.code || 'slack_unreachable'); }
    if (!wanted) return undefined; // stopped while the request was out
    const url = wsUrlOk(opened.url);
    if (!url) return failed('slack_bad_ws_host');
    try { await call('auth.test', botToken, {}); } catch (e) { return failed(e.code || 'slack_unreachable'); }
    if (!wanted) return undefined;
    let sock;
    try { sock = new WebSocketImpl(url.href); } catch { return failed('slack_ws_failed'); }
    ws = sock;
    // every attempt (the first and each retry) has its own limit for the hello: a socket that opens and says nothing is closed, which retries (bounded)
    handshake = setTimeout(() => { handshake = null; if (ws === sock && state !== 'connected') { try { sock.close(); } catch { /* closing */ } } }, connectTimeoutMs);
    handshake.unref?.();
    sock.addEventListener('message', (ev) => onMessage(ev.data));
    sock.addEventListener('error', () => { /* the close event follows and carries the handling */ });
    sock.addEventListener('close', () => {
      if (ws !== sock) return;
      ws = null;
      if (handshake) { clearTimeout(handshake); handshake = null; }
      if (state === 'connected' && Date.now() - helloAt >= STABLE_MS) attempts = 0;
      if (wanted) retry('slack_ws_closed');
    });
    return undefined;
  }
  function giveUp(c) { set('error', c); settle?.(); }
  function retry(c) {
    if (!wanted) return;
    if (attempts >= reconnect.max) { giveUp(c); return; }
    set('connecting', c);
    const wait = reconnect.baseMs * 2 ** attempts; attempts += 1;
    timer = setTimeout(() => { timer = null; if (wanted) connect(); }, wait);
    timer.unref?.();
  }

  return {
    kind: 'real',
    status: () => ({ state, code }),
    // Resolves when the socket said hello or the attempt failed; never rejects. Bounded by connectTimeoutMs.
    async start(handler) {
      if (wanted) return;
      onInteraction = handler; wanted = true; attempts = 0;
      const done = new Promise((res) => { settle = res; });
      // start() never waits longer than this for the first answer; the attempt itself carries on under its own limits (the call timeout, the hello limit, bounded retries)
      const guard = setTimeout(() => settle?.(), connectTimeoutMs);
      guard.unref?.();
      connect();
      await done; clearTimeout(guard);
    },
    async stop() {
      wanted = false; if (timer) { clearTimeout(timer); timer = null; } if (handshake) { clearTimeout(handshake); handshake = null; }
      const s = ws; ws = null; try { s?.close(); } catch { /* closing */ }
      set('idle'); settle?.();
    },
    async postMessage({ text, blocks }) {
      if (state !== 'connected') throw fail('slack_not_connected'); // a message whose buttons nobody could click is never posted
      const r = await call('chat.postMessage', botToken, { channel, text, blocks, mrkdwn: false, link_names: false, unfurl_links: false, unfurl_media: false });
      if (typeof r.ts !== 'string' || typeof r.channel !== 'string') throw fail('slack_bad_reply');
      return { channel: r.channel, ts: r.ts };
    },
    async updateMessage({ channel: ch, ts, text, blocks }) { await call('chat.update', botToken, { channel: ch, ts, text, blocks }); },
  };
}
