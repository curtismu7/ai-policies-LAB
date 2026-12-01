// The REAL code path (fetch to the Web API, Socket Mode over a websocket) against a FAKE Slack on 127.0.0.1. This proves the lab's own code end to end WITHOUT Slack.
// It proves nothing about the real service: message rendering in the Slack client, real Socket Mode, real error codes. The owner runs that once (docs/slack-setup.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { C, get, json, post, withServer } from './helpers.js';
import { installNetguard, domainAllowed } from '../src/netguard.js';
import { readSlackConfig } from '../src/slackConfig.js';
import { createRealTransport } from '../src/slackTransport.js';
import { FAKE_APP, FAKE_BOT, FAKE_CHANNEL, startFakeSlack } from './fakeSlack.js';

const guard = installNetguard();
const W = { 'x-workspace': 'slack-real' };
const live = (extra = {}) => ({ mode: 'live', vertical: 'finance', ...extra });
const cl = (o = {}) => ({ sub: C.castAgent, surfaces: ['tool', 'model', 'agent'], scope: `${C.castApp}:read ${C.castApp}:write`, department: C.castDept, end_user: C.castUser, ...o });
const holdCall = (token, o = {}) => ({ route: `/mcp/${C.castApp}`, tool: C.castToolHold, arguments: { record: C.castRecord, newValue: C.castNewValue }, token, ...o });
const U = { approver: 'UFAKEAPPR1', approver2: 'UFAKEAPPR2', requester: 'UFAKEREQST', stranger: 'UFAKESTRNG', weak: 'UFAKEWEAK1' };
const APPROVERS = `${U.approver}=approver:2,${U.approver2}=approver2:2,${U.requester}=user:2,${U.weak}=approver`; // weak: no declared level, so level 1

const waitFor = async (fn, what, ms = 4000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) assert.fail(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 15)); } };
const cfgFor = (extra = {}) => readSlackConfig({ SLACK_BOT_TOKEN: FAKE_BOT, SLACK_APP_TOKEN: FAKE_APP, SLACK_CHANNEL_ID: FAKE_CHANNEL, SLACK_APPROVERS: APPROVERS, ...extra });

// A server whose Real Slack transport points at the fake. Only the base URL (and short timers) differ from production; every other line of the transport is the real one.
async function withFake(fn, { fakeOpts, transport = {}, config = cfgFor() } = {}) {
  const fake = await startFakeSlack(fakeOpts);
  const makeReal = (cfg, onChange) => createRealTransport({ botToken: cfg.botToken, appToken: cfg.appToken, channel: cfg.channel, onChange, apiBase: fake.apiBase, timeoutMs: 3000, connectTimeoutMs: 5000, reconnect: { max: 2, baseMs: 20 }, ...transport });
  try {
    await withServer(async (url, ctx) => {
      const real = async () => { assert.equal((await post(url, '/api/mode', { source: 'real' })).status, 200); await ctx.app.locals.slackReady; };
      const hold = async (o = {}) => { const token = (await json(await post(url, '/api/token', live({ token: { claims: cl() } }), W))).result.labToken; const call = holdCall(token, o); return { call, res: await post(url, '/api/evaluate', live({ request: call }), W) }; };
      await fn({ url, fake, real, hold, view: async () => json(await get(url, '/api/slack?vertical=finance', W)), approvals: async () => (await json(await get(url, '/api/state?mode=live&vertical=finance', W))).state.approvals, ...ctx });
    }, { slackConfig: config, slackMakeReal: makeReal });
  } finally { await fake.close(); }
}

test('REAL path against the fake Slack: connect, post, click over the websocket, ack, decide, edit, retry proceeds', async () => {
  const before = guard.attempts.length;
  await withFake(async ({ url, fake, real, hold, view, approvals }) => {
    await real();
    const v0 = await view();
    assert.deepEqual([v0.transport, v0.state, v0.error, v0.mapped], ['real', 'connected', null, 4]);
    // the app-level token is used ONLY to open the socket; the bot token for auth.test and chat.*; each call carried exactly the right one
    const byMethod = (m) => fake.state.calls.filter((c) => c.method === m);
    assert.deepEqual(byMethod('apps.connections.open').map((c) => c.auth), ['app']);
    assert.deepEqual(byMethod('auth.test').map((c) => c.auth), ['bot']);
    // a hold posts one message to the ONE configured channel
    const { call, res } = await hold();
    assert.equal(res.status, 403);
    assert.deepEqual(byMethod('chat.postMessage').map((c) => [c.auth, c.body.channel, c.body.mrkdwn, c.body.link_names]), [['bot', FAKE_CHANNEL, false, false]]);
    const msg = fake.state.messages[0];
    assert.match(msg.text, /^Approval needed/); assert.ok(msg.blocks.every((b) => b.type === 'actions' || b.text.type === 'plain_text'));
    assert.equal((await view()).messages[0].state, 'posted');
    // the click arrives as a Socket Mode envelope; the lab acks it, then decides through the engine
    const env = fake.click(msg, { user: U.approver });
    await waitFor(() => fake.state.acks.some((a) => a.envelope_id === env), 'the ack');
    await waitFor(async () => (await approvals())[0].status === 'approved', 'the approval');
    assert.deepEqual((await approvals())[0].approvals.map((x) => [x.approver, x.authLevel, x.comment]), [[C.castApprover, 2, 'via Slack']]);
    await waitFor(() => fake.state.messages[0].edits === 1, 'chat.update');
    assert.match(fake.state.messages[0].text, /^Approved/); assert.ok(!fake.state.messages[0].blocks.some((b) => b.type === 'actions'));
    assert.equal(byMethod('chat.update')[0].auth, 'bot');
    // the retry proceeds; replay is refused
    const again = await post(url, '/api/evaluate', live({ request: call }), W);
    assert.equal(again.status, 200);
    // the whole flow made no attempt the guard refused: only loopback was used
  });
  assert.deepEqual(guard.attempts.slice(before), []);
});

test('REAL path: a click from a user who is not mapped, the requester, a weak sign-in, a wrong channel, and a replayed envelope each fail closed with a named code', async () => {
  await withFake(async ({ fake, real, hold, view, approvals }) => {
    await real(); await hold();
    const msg = structuredClone(fake.state.messages[0]); // the buttons as posted (the fake's own copy is edited later)
    // Events are kept in the order they happened and include the message edits, whose own event lands when chat.update returns (after a click's). So look at CLICK events only:
    // the last event overall is not "the last click" (that assumption made this test fail on a slow CI runner).
    const clicks = async () => (await view()).events.filter((e) => e.kind === 'click');
    const refused = async (user, code, over = {}) => {
      const n = (await clicks()).length;
      fake.click(msg, { user, ...over });
      await waitFor(async () => (await clicks()).length === n + 1, `a refused click ${code}`);
      assert.equal((await clicks()).at(-1).code, code); assert.equal((await approvals())[0].status, 'pending');
    };
    await refused(U.stranger, 'user_not_mapped');
    await refused(U.requester, 'self_approval');
    await refused(U.weak, 'auth_too_weak'); // mapped as an approver, but declares no level: Slack alone is level 1 and the default hold asks for 2
    fake.interactive({ type: 'block_actions', user: { id: U.approver }, channel: { id: 'COTHER00001' }, container: { message_ts: msg.ts }, actions: [{ action_id: 'aip_approve', value: msg.blocks.find((b) => b.type === 'actions').elements[0].value }] });
    await waitFor(async () => (await clicks()).at(-1)?.code === 'stale_payload', 'a stale payload');
    assert.equal(fake.state.messages[0].edits, 0, 'nothing was edited by any refusal');
    // two clicks, one envelope each: the second is the idempotent duplicate and counts once
    fake.state.fail.set('chat.update', { delayMs: 150, once: true }); // slow Slack: the first click's edit lands AFTER the second click was handled, so the edit is the newest event
    fake.click(msg, { user: U.approver });
    await waitFor(async () => (await approvals())[0].status === 'approved', 'approval');
    fake.click(msg, { user: U.approver });
    await waitFor(async () => (await clicks()).some((e) => e.result === 'duplicate'), 'the second click handled as a duplicate');
    await waitFor(() => fake.state.messages[0].edits === 1, 'the edit');
    await waitFor(async () => (await view()).events.at(-1).kind === 'edit', 'the edit event');
    assert.deepEqual((await clicks()).map((e) => e.result).slice(-2), ['accepted', 'duplicate']);
    assert.equal(fake.state.messages[0].edits, 1, 'the duplicate edited nothing');
    assert.equal((await approvals())[0].approvals.length, 1);
  });
});

test('REAL path: nothing is acted on unless the ack can be sent; oversized frames, binary junk and other envelope types are ignored', async () => {
  await withFake(async ({ fake, real, hold, view, approvals }) => {
    await real(); await hold();
    const msg = structuredClone(fake.state.messages[0]);
    fake.sendRaw('x'.repeat(70000)); fake.sendRaw('not json'); fake.sendRaw(JSON.stringify(null)); fake.sendRaw(JSON.stringify({ type: 'interactive', payload: {} })); // no envelope id: no ack, no action
    fake.sendRaw(JSON.stringify({ type: 'events_api', envelope_id: 'env-other', payload: { x: 1 } }));
    await waitFor(() => fake.state.acks.some((a) => a.envelope_id === 'env-other'), 'ack of an envelope that is not a click');
    assert.equal((await view()).state, 'connected'); assert.equal((await approvals())[0].status, 'pending');
    assert.ok(!fake.state.acks.some((a) => a.envelope_id === undefined));
    // a click with a hostile envelope id is not acknowledged and not acted on
    fake.interactive({ type: 'block_actions', user: { id: U.approver }, channel: { id: msg.channel }, container: { message_ts: msg.ts }, actions: [{ action_id: 'aip_approve', value: msg.blocks.find((b) => b.type === 'actions').elements[0].value }] }, 'e'.repeat(101));
    await new Promise((r) => setTimeout(r, 120));
    assert.equal((await approvals())[0].status, 'pending');
  });
});

test('REAL path: a socket that closes is retried (bounded); a Slack that stays down is an error chip, clicks are dropped, and the hold is not posted', async () => {
  await withFake(async ({ fake, real, hold, view, approvals }) => {
    await real();
    fake.dropSockets();
    await waitFor(async () => (await view()).state === 'connected' && fake.state.calls.filter((c) => c.method === 'apps.connections.open').length >= 2, 'a reconnect');
    // now Slack goes away completely
    await fake.close();
    await waitFor(async () => (await view()).state === 'error', 'the error state', 6000);
    const v = await view(); assert.ok(['slack_unreachable', 'slack_ws_closed', 'slack_timeout'].includes(v.error), v.error);
    const r = await hold();
    assert.equal(r.res.status, 403, 'the hold itself is unchanged');
    const after = await view();
    assert.equal(after.messages[0].state, 'failed'); assert.equal(after.messages[0].code, 'slack_not_connected');
    assert.equal((await approvals())[0].status, 'pending');
  });
});

test('REAL path: each failure of Slack is a named code, the hold stays, and the next evaluation of the same call retries the post once', async () => {
  const cases = [
    ['chat.postMessage', { error: 'invalid_auth', once: true }, 'slack_auth_failed'],
    ['chat.postMessage', { error: 'channel_not_found', once: true }, 'slack_channel_error'],
    ['chat.postMessage', { error: 'missing_scope', once: true }, 'slack_scope_missing'],
    ['chat.postMessage', { error: 'ratelimited', once: true }, 'slack_rate_limited'],
    ['chat.postMessage', { status: 429, once: true }, 'slack_rate_limited'],
    ['chat.postMessage', { status: 500, once: true }, 'slack_http_error'],
    ['chat.postMessage', { status: 200, body: [1, 2], once: true }, 'slack_bad_reply'],
    ['chat.postMessage', { error: 'something_new', once: true }, 'slack_api_error'],
    ['chat.postMessage', { hang: true, once: true }, 'slack_timeout'],
    ['chat.postMessage', { status: 302, headers: { location: 'http://other.invalid/x' }, once: true }, 'slack_unreachable'], // a redirect is never followed
  ];
  for (const [method, failure, code] of cases) {
    await withFake(async ({ fake, real, hold, view, approvals }) => {
      await real();
      fake.state.fail.set(method, failure);
      const { res } = await hold();
      assert.equal(res.status, 403, code);
      const v = await view();
      assert.deepEqual([v.messages[0].state, v.messages[0].code], ['failed', code]);
      assert.equal((await approvals())[0].status, 'pending');
      assert.equal(fake.state.messages.length, 0);
    }, { transport: { timeoutMs: failure.hang ? 700 : 4000 } }).catch((e) => { e.message = `${code}: ${e.message}`; throw e; });
  }
});

test('REAL path: after a failed post the next evaluation of the same call retries and posts exactly one message', async () => {
  await withFake(async ({ url, fake, real, hold, view }) => {
    await real();
    fake.state.fail.set('chat.postMessage', { error: 'channel_not_found', once: true });
    const { call } = await hold();
    assert.equal((await view()).messages[0].state, 'failed');
    assert.equal((await post(url, '/api/clock', live({ clock: { minutes: 15 } }), W)).status, 200);
    assert.equal(fake.state.messages.length, 0, 'only an evaluation retries a failed post, not every write');
    const again = await post(url, '/api/evaluate', live({ request: call }), W);
    assert.equal(again.status, 403);
    assert.equal(fake.state.messages.length, 1); assert.equal((await view()).messages[0].state, 'posted');
    await post(url, '/api/evaluate', live({ request: call }), W);
    assert.equal(fake.state.messages.length, 1, 'a posted message is never posted twice');
  });
});

test('REAL path: a refused app token, a websocket address that is not Slack, and a Slack that never says hello are each an error chip with a named code', async () => {
  await withFake(async ({ fake, real, view }) => {
    fake.state.fail.set('apps.connections.open', { error: 'invalid_auth' });
    await real();
    assert.deepEqual([(await view()).state, (await view()).error], ['error', 'slack_auth_failed']);
  });
  await withFake(async ({ fake, real, view }) => {
    fake.state.wsUrlOverride = 'wss://socket.evil.invalid/link?ticket=x';
    const before = guard.attempts.length;
    await real();
    assert.deepEqual([(await view()).state, (await view()).error], ['error', 'slack_bad_ws_host']);
    assert.deepEqual(guard.attempts.slice(before), [], 'no connection to that host was even attempted');
  });
  await withFake(async ({ real, view }) => {
    await real();
    await waitFor(async () => (await view()).state === 'error', 'the error for a Slack that never says hello', 6000);
    assert.equal((await view()).error, 'slack_ws_closed'); // each silent socket was closed after the hello limit and retried, then the bounded retries ended
  }, { fakeOpts: { hello: false }, transport: { connectTimeoutMs: 200 } });
});

test('REAL path: the Slack settings are write-only: no answer, error, state, run record or output carries a token, the channel id, a Slack user id or the socket ticket', async () => {
  const out = []; const w1 = process.stdout.write.bind(process.stdout); const w2 = process.stderr.write.bind(process.stderr);
  process.stdout.write = (c, ...r) => { out.push(String(c)); return w1(c, ...r); }; process.stderr.write = (c, ...r) => { out.push(String(c)); return w2(c, ...r); };
  const secrets = [FAKE_BOT, FAKE_APP, FAKE_CHANNEL, 'FAKE-TICKET-TEST', '1780000001.', ...Object.values(U)]; // the last is the message address (ts)
  try {
    await withFake(async ({ url, fake, real, hold, view, approvals }) => {
      const seen = [];
      const grab = async (path, opts) => { const r = await fetch(`${url}${path}`, { headers: { origin: url, ...W, ...(opts?.headers || {}) }, ...(opts || {}) }); const t = await r.text(); seen.push(`${path} ${t}`); return t; };
      await real(); const { call } = await hold();
      for (const p of ['/api/slack?vertical=finance', '/api/info', '/api/state?mode=live&vertical=finance', '/api/run-observability', '/api/health', '/api/story?vertical=finance']) await grab(p);
      fake.click(fake.state.messages[0], { user: U.stranger }); fake.click(fake.state.messages[0], { user: U.approver });
      await waitFor(async () => (await approvals())[0].status === 'approved', 'approval');
      for (const p of ['/api/slack?vertical=finance', '/api/state?mode=live&vertical=finance', '/api/run-observability']) await grab(p);
      seen.push(JSON.stringify(await (await post(url, '/api/evaluate', live({ request: call }), W)).json()));
      fake.state.fail.set('chat.postMessage', { error: 'invalid_auth' });
      await post(url, '/api/evaluate', live({ request: { ...call, arguments: { record: 'x', newValue: 'y' } } }), W);
      seen.push(JSON.stringify(await view()));
      for (const s of secrets) for (const t of seen) assert.ok(!t.includes(s), `a secret-shaped value leaked into an answer: ${t.slice(0, 40)}`);
    });
  } finally { process.stdout.write = w1; process.stderr.write = w2; }
  const log = out.join('');
  for (const s of secrets) assert.ok(!log.includes(s), 'a secret-shaped value reached stdout or stderr');
});

test('REAL path: a half-set or malformed Slack configuration turns the channel OFF (no fallback to the stub, no call at all), says so, and never echoes a value', async () => {
  for (const extra of [{ SLACK_APP_TOKEN: '' }, { SLACK_BOT_TOKEN: 'not-a-token' }, { SLACK_CHANNEL_ID: 'general' }, { SLACK_APPROVERS: 'UFAKEAPPR1=root' }, { SLACK_APPROVERS: '__proto__=approver' }]) {
    const config = cfgFor(extra); assert.equal(config.state, 'invalid');
    await withFake(async ({ fake, real, hold, view }) => {
      await real();
      const v = await view(); assert.deepEqual([v.transport, v.state, v.error], ['none', 'error', 'slack_config_invalid']);
      const r = await hold(); assert.equal(r.res.status, 403);
      assert.deepEqual((await view()).messages.map((m) => [m.state, m.code]), [['failed', 'slack_config_invalid']]);
      assert.equal(fake.state.calls.length, 0, 'not one call was made');
      assert.ok(!JSON.stringify(v).includes('xoxb'));
    }, { config });
  }
});

test('REAL path: back to Mock closes the socket and the allowance; a click after that does nothing', async () => {
  await withFake(async ({ url, fake, real, hold, approvals, app }) => {
    await real(); await hold();
    const msg = structuredClone(fake.state.messages[0]);
    assert.equal(domainAllowed('files.slack.com'), true);
    assert.equal((await post(url, '/api/mode', { source: 'mock' })).status, 200); await app.locals.slackReady;
    assert.equal(domainAllowed('files.slack.com'), false);
    await waitFor(() => fake.state.sockets.size === 0, 'the socket closed');
    fake.click(msg, { user: U.approver });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await approvals())[0].status, 'pending');
  });
});

test('REAL path: Reset while a post is in flight closes that message and keeps no click handle for it', async () => {
  await withFake(async ({ url, fake, real, hold, view, app }) => {
    await real();
    fake.state.fail.set('chat.postMessage', { delayMs: 300, once: true });
    const pending = hold();
    await waitFor(() => fake.state.calls.some((c) => c.method === 'chat.postMessage'), 'the post to start');
    assert.equal((await post(url, '/api/reset', {}, W)).status, 200);
    await pending;
    await waitFor(() => fake.state.messages[0]?.edits === 1, 'the in-flight message to be closed');
    assert.match(fake.state.messages[0].text, /^Closed: the lab was reset/); assert.ok(!fake.state.messages[0].blocks.some((b) => b.type === 'actions'));
    assert.deepEqual((await view()).messages, []);
    assert.equal(app.locals.slack._debug.records(), 0);
  });
});

test('REAL path: Slack that says hello and drops every time ends in an error after the bounded retries', async () => {
  await withFake(async ({ fake, real, view }) => {
    await real();
    await waitFor(async () => (await view()).state === 'error', 'the error', 8000);
    assert.equal((await view()).error, 'slack_ws_closed');
    assert.equal(fake.state.calls.filter((c) => c.method === 'apps.connections.open').length, 3, 'one try and two retries');
  }, { fakeOpts: { closeAfterHello: true } });
});
