// The PRODUCTION host rules of the real transport (the default base https://slack.com/api/), exercised with an injected fetch and WebSocket so nothing touches a network:
// the other Slack tests use a loopback base, which is the test-only branch. Also: the allowance in netguard follows the config, the fail-closed ack, the frame cap, and the bounded reconnect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealTransport, SLACK_API } from '../src/slackTransport.js';
import { createSlackBridge } from '../src/slackBridge.js';
import { readSlackConfig } from '../src/slackConfig.js';
import { FAKE_APP, FAKE_BOT, FAKE_CHANNEL } from './fakeSlack.js';

const waitFor = async (fn, what, ms = 3000) => { const t = Date.now(); for (;;) { if (await fn()) return; if (Date.now() - t > ms) assert.fail(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 10)); } };

function rig({ wsUrl = 'wss://wss-primary.slack.com/link/?ticket=FAKE-TICKET-TEST', onOpen = () => {}, sendThrows = false, reconnect = { max: 2, baseMs: 5 }, connectTimeoutMs = 3000 } = {}) {
  const calls = []; const made = []; const sockets = [];
  const fetchImpl = async (url, init) => {
    calls.push([String(url), init]);
    const method = new URL(url).pathname.replace('/api/', '');
    return new Response(JSON.stringify(method === 'apps.connections.open' ? { ok: true, url: wsUrl } : { ok: true, ts: '1.000001', channel: FAKE_CHANNEL }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  class FakeWS {
    constructor(url) { made.push(url); this.readyState = 1; this.l = {}; this.sent = []; this.closed = false; sockets.push(this); setTimeout(() => onOpen(this), 5); }
    addEventListener(t, f) { (this.l[t] ||= []).push(f); }
    emit(t, e) { for (const f of this.l[t] || []) f(e); }
    message(obj) { this.emit('message', { data: typeof obj === 'string' ? obj : JSON.stringify(obj) }); }
    send(x) { if (sendThrows) throw new Error('socket not open'); this.sent.push(JSON.parse(x)); }
    close() { this.closed = true; this.readyState = 3; queueMicrotask(() => this.emit('close', {})); }
  }
  const clicks = [];
  const t = createRealTransport({ botToken: FAKE_BOT, appToken: FAKE_APP, channel: FAKE_CHANNEL, fetchImpl, WebSocketImpl: FakeWS, reconnect, connectTimeoutMs });
  return { t, calls, made, sockets, clicks, start: () => t.start((p) => { clicks.push(p); }) };
}
const hello = (ws) => ws.message({ type: 'hello' });

test('production hosts: only https://slack.com/api/ for the Web API, with the right token on each call, never a redirect', async () => {
  const r = rig({ onOpen: hello });
  await r.start();
  assert.equal(r.t.status().state, 'connected');
  assert.ok(r.calls.every(([u]) => u.startsWith(SLACK_API)), 'every call went to https://slack.com/api/');
  assert.ok(r.calls.every(([, init]) => init.redirect === 'error'), 'no call follows a redirect');
  assert.deepEqual(r.calls.map(([u, i]) => [u.replace(SLACK_API, ''), i.headers.authorization === `Bearer ${FAKE_APP}` ? 'app' : i.headers.authorization === `Bearer ${FAKE_BOT}` ? 'bot' : '?']), [['apps.connections.open', 'app'], ['auth.test', 'bot']]);
  await r.t.postMessage({ text: 't', blocks: [] }); await r.t.updateMessage({ channel: FAKE_CHANNEL, ts: '1.000001', text: 't', blocks: [] });
  assert.deepEqual(r.calls.slice(2).map(([u, i]) => [u.replace(SLACK_API, ''), i.headers.authorization === `Bearer ${FAKE_BOT}`, i.redirect]), [['chat.postMessage', true, 'error'], ['chat.update', true, 'error']]);
  await r.t.stop();
});

test('production hosts: a websocket address that is not wss on a Slack host is refused before any socket is made', async () => {
  for (const bad of ['wss://socket.evil.invalid/x', 'wss://evilslack.com/x', 'wss://slack.com.evil.invalid/x', 'ws://wss-primary.slack.com/x', 'https://wss-primary.slack.com/x', 'wss://127.0.0.1:1/x', 'not a url', '']) {
    const r = rig({ wsUrl: bad, onOpen: hello });
    await r.start();
    assert.deepEqual([r.t.status().state, r.t.status().code], ['error', 'slack_bad_ws_host'], bad);
    assert.deepEqual(r.made, [], `no socket was opened for ${bad}`);
    assert.ok(!r.calls.some(([u]) => u.includes('auth.test')), 'the bot token was not even sent');
  }
  const good = rig({ onOpen: hello }); await good.start();
  assert.deepEqual(good.made, ['wss://wss-primary.slack.com/link/?ticket=FAKE-TICKET-TEST']); await good.t.stop();
});

test('netguard allowance follows the config: never for none or invalid, slack.com only for a ready one, cleared on leaving Real', async () => {
  const seen = []; const stub = { kind: 'real', start: async () => {}, stop: async () => {}, status: () => ({ state: 'connected', code: null }), postMessage: async () => ({}), updateMessage: async () => {} };
  const mk = (config) => createSlackBridge({ config, workspaces: { peek: () => null }, decide: () => ({}), setAllowedDomains: (d) => seen.push(d), makeReal: () => stub });
  const none = mk({ state: 'none' }); await none.setLive(true); await none.setLive(false);
  const bad = mk(readSlackConfig({ SLACK_BOT_TOKEN: FAKE_BOT })); await bad.setLive(true); await bad.setLive(false);
  assert.deepEqual(seen.filter((d) => d.length), [], 'no allowance for none or invalid');
  seen.length = 0;
  const ok = mk(readSlackConfig({ SLACK_BOT_TOKEN: FAKE_BOT, SLACK_APP_TOKEN: FAKE_APP, SLACK_CHANNEL_ID: FAKE_CHANNEL }));
  await ok.setLive(true); await ok.setLive(false);
  assert.deepEqual(seen, [['slack.com'], []]);
});

test('fail closed: a click whose acknowledgement cannot be sent is dropped; an oversized (but valid) frame is dropped unread; a click that can be acked is delivered', async () => {
  const click = (id) => ({ type: 'interactive', envelope_id: id, payload: { type: 'block_actions' } });
  const a = rig({ onOpen: (ws) => { hello(ws); ws.message(click('env-1')); } });
  await a.start(); await waitFor(() => a.clicks.length === 1, 'a delivered click');
  assert.deepEqual(a.sockets[0].sent, [{ envelope_id: 'env-1' }]);
  const big = { ...click('env-2'), payload: { type: 'block_actions', pad: 'x'.repeat(70000) } };
  a.sockets[0].message(big); await new Promise((r) => setTimeout(r, 40));
  assert.equal(a.clicks.length, 1); assert.equal(a.sockets[0].sent.length, 1, 'no ack, no action for the oversized frame');
  await a.t.stop();
  const b = rig({ sendThrows: true, onOpen: (ws) => { hello(ws); ws.message(click('env-3')); } });
  await b.start(); await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(b.clicks, [], 'the ack failed, so the click was not acted on');
  await b.t.stop();
});

test('a Socket Mode disconnect envelope closes the socket and a new one is opened', async () => {
  const r = rig({ onOpen: (ws) => { hello(ws); if (r.sockets.length === 1) setTimeout(() => ws.message({ type: 'disconnect', reason: 'refresh_requested' }), 5); } });
  await r.start();
  await waitFor(() => r.made.length >= 2, 'a second socket');
  assert.equal(r.sockets[0].closed, true);
  await r.t.stop();
});

test('reconnects are bounded even when every socket says hello and then drops; a socket that never says hello is closed and retried, then the attempt ends in an error', async () => {
  const flap = rig({ reconnect: { max: 2, baseMs: 5 }, onOpen: (ws) => { hello(ws); setTimeout(() => ws.close(), 5); } });
  await flap.start();
  await waitFor(() => flap.t.status().state === 'error', 'the error after bounded retries');
  assert.equal(flap.t.status().code, 'slack_ws_closed'); assert.equal(flap.made.length, 3, 'one try and two retries, never more');
  const mute = rig({ reconnect: { max: 1, baseMs: 5 }, connectTimeoutMs: 60, onOpen: () => {} });
  await mute.start();
  await waitFor(() => mute.t.status().state === 'error', 'the error for a socket that never says hello', 4000);
  assert.ok(mute.made.length >= 2 && mute.sockets.every((s) => s.closed), 'every silent socket was closed');
});
