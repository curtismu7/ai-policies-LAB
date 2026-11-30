// The Slack approval channel against the IN-PROCESS STUB: the whole flow, offline, with zero outbound attempts. Real Slack is never touched here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { C, get, json, post, put, withServer } from './helpers.js';
import { installNetguard } from '../src/netguard.js';
import { STUB_USERS, renderMessage } from '../src/slackBridge.js';

const guard = installNetguard();
const W = { 'x-workspace': 'slack-t' };
const live = (extra = {}) => ({ mode: 'live', vertical: 'finance', ...extra });
const cl = (o = {}) => ({ sub: C.castAgent, surfaces: ['tool', 'model', 'agent'], scope: `${C.castApp}:read ${C.castApp}:write ${C.castApp}:admin`, department: C.castDept, end_user: C.castUser, ...o });
const holdCall = (token, o = {}) => ({ route: `/mcp/${C.castApp}`, tool: C.castToolHold, arguments: { record: C.castRecord, newValue: C.castNewValue }, token, ...o });

// A server in Real mode with the stub active, a token, and the hold opened (apr-0001).
async function setup(url, slack, app, { hold = true } = {}) {
  assert.equal((await post(url, '/api/mode', { source: 'real' })).status, 200);
  await app.locals.slackReady;
  const token = (await json(await post(url, '/api/token', live({ token: { claims: cl() } }), W))).result.labToken;
  const call = holdCall(token);
  const out = hold ? await post(url, '/api/evaluate', live({ request: call }), W) : null;
  return { token, call, out };
}
const slackView = async (url, ws = W) => json(await get(url, '/api/slack?vertical=finance', ws));
const click = (url, ref, decision, as) => post(url, '/api/slack/stub-click', live({ ref, decision, as }), W);
const raw = (slack, over = {}, valueOver) => {
  const m = slack.stub.messages()[0];
  const btn = m.blocks.find((b) => b.type === 'actions').elements[0];
  return { type: 'block_actions', user: { id: STUB_USERS.approver }, channel: { id: m.channel }, container: { message_ts: m.ts }, actions: [{ action_id: 'aip_approve', value: valueOver ?? btn.value }], ...over };
};

test('STUB flow: a hold on the slack channel is posted, a mapped click decides it through the engine, the message is edited and the retry proceeds; nothing leaves the process', async () => {
  const before = guard.attempts.length;
  await withServer(async (url, { slack, app }) => {
    const { call, out } = await setup(url, slack, app);
    assert.equal(out.status, 403); assert.equal((await out.json()).result.code, 'hold_for_approval');
    const v = await slackView(url);
    assert.deepEqual([v.transport, v.state, v.error], ['stub', 'not_configured', null]);
    assert.equal(v.messages.length, 1); assert.deepEqual([v.messages[0].ref, v.messages[0].state, v.messages[0].clickable], ['apr-0001', 'posted', true]);
    const m = slack.stub.messages()[0];
    assert.match(m.text, /Approval needed/);
    const actions = m.blocks.find((b) => b.type === 'actions').elements;
    assert.deepEqual(actions.map((a) => a.action_id), ['aip_approve', 'aip_deny']);
    assert.match(actions[0].value, /^apr-0001\.[0-9a-f]{16}$/); assert.equal(actions[0].value, actions[1].value);
    // the message holds the tool and application names and nothing the caller typed: no argument name, no argument value
    const allText = JSON.stringify(m);
    assert.ok(allText.includes(C.castToolHold) && allText.includes(C.castApp));
    for (const typed of [C.castRecord, C.castNewValue, '"record"', 'newValue']) assert.ok(!allText.includes(typed), typed);
    // click as a mapped approver
    const r = await click(url, 'apr-0001', 'approve', 'approver');
    assert.equal(r.status, 200); const b = await r.json(); assert.deepEqual([b.ok, b.duplicate, b.approval], [true, false, 'approved']);
    const after = slack.stub.messages()[0];
    assert.equal(after.edits, 1); assert.match(after.text, /^Approved/); assert.ok(!after.blocks.some((x) => x.type === 'actions'));
    const state = await json(await get(url, '/api/state?mode=live&vertical=finance', W));
    assert.equal(state.state.approvals[0].status, 'approved'); assert.deepEqual(state.state.approvals[0].approvals.map((x) => [x.approver, x.authLevel, x.comment]), [[C.castApprover, 2, 'via Slack']]);
    assert.equal((await slackView(url)).messages[0].clickable, false);
    // the retry proceeds, and the approval is single-use
    const again = await post(url, '/api/evaluate', live({ request: call }), W);
    assert.equal(again.status, 200); assert.equal((await again.json()).result.outcome, 'allow');
    const replay = await post(url, '/api/evaluate', live({ request: { ...call, approvalRef: 'apr-0001' } }), W);
    assert.equal((await replay.json()).result.code, 'approval_consumed');
    // a late click on a consumed request is refused and changes nothing
    const late = await click(url, 'apr-0001', 'approve', 'approver2');
    assert.deepEqual([late.status, (await late.json()).error], [409, 'already_decided']);
  });
  assert.deepEqual(guard.attempts.slice(before), [], 'the stub makes no outbound attempt');
});

test('STUB: every refused click names its code, changes nothing and is listed for the page', async () => {
  await withServer(async (url, { slack, app }) => {
    await setup(url, slack, app);
    const expect = async (as, decision, code) => { const r = await click(url, 'apr-0001', decision, as); assert.equal(r.status, 409, as); assert.equal((await r.json()).error, code, as); };
    await expect('stranger', 'approve', 'user_not_mapped');
    await expect('user', 'approve', 'self_approval');          // the person the call acts for
    await expect('user2', 'approve', 'role_missing');           // mapped, but holds no approver role
    await expect('security', 'approve', 'role_missing');
    const s = await json(await get(url, '/api/state?mode=live&vertical=finance', W));
    assert.equal(s.state.approvals[0].status, 'pending'); assert.equal(s.state.approvals[0].approvals.length, 0);
    const v = await slackView(url);
    const clicks = v.events.filter((e) => e.kind === 'click');
    assert.deepEqual(clicks.map((e) => [e.result, e.code]), [['refused', 'user_not_mapped'], ['refused', 'self_approval'], ['refused', 'role_missing'], ['refused', 'role_missing']]);
    assert.equal(slack.stub.messages()[0].edits, 0);
    // stub-click with an invented person or decision is a 400, not a decision
    assert.equal((await click(url, 'apr-0001', 'approve', '__proto__')).status, 400);
    assert.equal((await click(url, 'apr-0001', 'maybe', 'approver')).status, 400);
    assert.equal((await click(url, 'apr-9999', 'approve', 'approver')).status, 404);
  });
});

test('STUB: a double click is idempotent (one signature); the other button after a decision is refused; a deny closes the request', async () => {
  await withServer(async (url, { slack, app }) => {
    await setup(url, slack, app);
    const p = raw(slack);
    const [a, b] = await Promise.all([slack.handleInteraction(p), slack.handleInteraction(p)]); // truly parallel
    assert.deepEqual([a.ok, b.ok], [true, true]); assert.equal([a, b].filter((x) => x.duplicate).length, 1);
    const s = await json(await get(url, '/api/state?mode=live&vertical=finance', W));
    assert.equal(s.state.approvals[0].approvals.length, 1); assert.equal(s.state.audit.filter((x) => x.kind === 'approval').length, 1);
    const deny = await slack.handleInteraction({ ...p, actions: [{ action_id: 'aip_deny', value: p.actions[0].value }] });
    assert.deepEqual([deny.ok, deny.code], [false, 'already_decided']);
  });
  await withServer(async (url, { slack, app }) => {
    await setup(url, slack, app);
    const r = await click(url, 'apr-0001', 'deny', 'approver');
    assert.equal(r.status, 200);
    assert.match(slack.stub.messages()[0].text, /^Denied/);
    const s = await json(await get(url, '/api/state?mode=live&vertical=finance', W));
    assert.equal(s.state.approvals[0].status, 'denied');
  });
});

test('STUB: unknown action ids, malformed values, an unknown nonce, another channel or message, and hostile payload shapes fail closed', async () => {
  await withServer(async (url, { slack, app }) => {
    await setup(url, slack, app);
    const good = raw(slack);
    const code = async (p) => (await slack.handleInteraction(p)).code;
    assert.equal(await code({ ...good, actions: [{ action_id: 'aip_approve_all', value: good.actions[0].value }] }), 'unknown_action');
    assert.equal(await code({ ...good, actions: [{ action_id: '__proto__', value: good.actions[0].value }] }), 'unknown_action');
    assert.equal(await code({ ...good, actions: [{ action_id: 'aip_approve', value: 'apr-0001' }] }), 'unknown_action');
    assert.equal(await code({ ...good, actions: [{ action_id: 'aip_approve', value: 'apr-0001.zzzzzzzzzzzzzzzz' }] }), 'unknown_action');
    assert.equal(await code({ ...good, actions: [{ action_id: 'aip_approve', value: { x: 1 } }] }), 'unknown_action');
    assert.equal(await code({ ...good, actions: [] }), 'unknown_action');
    assert.equal(await code({ ...good, actions: [good.actions[0], good.actions[0]] }), 'unknown_action');
    assert.equal(await code({ ...good, type: 'view_submission' }), 'unknown_action');
    for (const junk of [null, undefined, 7, 'x', [], { actions: 'x' }]) assert.equal(await code(junk), 'unknown_action');
    assert.equal(await code({ ...good, actions: [{ action_id: 'aip_approve', value: 'apr-0001.0123456789abcdef' }] }), 'stale_payload'); // well formed, never issued
    assert.equal(await code({ ...good, actions: [{ action_id: 'aip_approve', value: 'apr-0002.' + good.actions[0].value.split('.')[1] }] }), 'stale_payload'); // another ref with this nonce
    assert.equal(await code({ ...good, channel: { id: 'COTHER00001' } }), 'stale_payload');
    assert.equal(await code({ ...good, container: { message_ts: '1.000001' } }), 'stale_payload');
    assert.equal(await code({ ...good, user: { id: '__proto__' } }), 'user_not_mapped');
    assert.equal(await code({ ...good, user: {} }), 'user_not_mapped');
    assert.equal(await code({ ...good, pad: 'x'.repeat(20000) }), 'payload_too_large');
    const s = await json(await get(url, '/api/state?mode=live&vertical=finance', W));
    assert.equal(s.state.approvals[0].status, 'pending'); assert.equal(s.state.approvals[0].approvals.length, 0);
  });
});

test('STUB: an expired hold ignores a late click and its message is edited to say expired', async () => {
  await withServer(async (url, { slack, app }) => {
    await setup(url, slack, app);
    const p = raw(slack); // the buttons as they were posted
    assert.equal((await post(url, '/api/clock', live({ clock: { minutes: 61 } }), W)).status, 200); // the default hold lives 60 minutes
    assert.match(slack.stub.messages()[0].text, /^Expired/); assert.ok(!slack.stub.messages()[0].blocks.some((b) => b.type === 'actions'));
    assert.deepEqual(await slack.handleInteraction(p), { ok: false, code: 'expired' });
    const s = await json(await get(url, '/api/state?mode=live&vertical=finance', W));
    assert.equal(s.state.approvals[0].status, 'expired'); assert.equal(s.state.approvals[0].approvals.length, 0);
    // the edit happens once: the click did not edit it again
    assert.equal(slack.stub.messages()[0].edits, 1);
  });
});

test('STUB: a hard denial opens no message; an approval for another call never lifts it', async () => {
  await withServer(async (url, { slack, app }) => {
    const { token } = await setup(url, slack, app, { hold: false });
    const hard = { route: `/mcp/${C.castApp}`, tool: C.castToolHard, arguments: { record: C.castRecord }, token: (await json(await post(url, '/api/token', live({ token: { claims: cl({ end_user: C.castSecurity }) } }), W))).result.labToken };
    const d = await json(await post(url, '/api/evaluate', live({ request: hard }), W));
    assert.equal(d.result.code, 'attended_refused'); assert.equal(slack.stub.messages().length, 0, 'a hard denial is not a hold: nothing is posted');
    // now a real hold, approved through Slack, offered for the hard denial: still refused
    await post(url, '/api/evaluate', live({ request: holdCall(token) }), W);
    assert.equal((await click(url, 'apr-0001', 'approve', 'approver')).status, 200);
    const again = await json(await post(url, '/api/evaluate', live({ request: { ...hard, approvalRef: 'apr-0001' } }), W));
    assert.equal(again.result.code, 'attended_refused');
  });
});

test('STUB: the same evaluation twice posts one message; changed arguments post a second one; Reset closes the old buttons', async () => {
  await withServer(async (url, { slack, app }) => {
    const { call } = await setup(url, slack, app);
    await post(url, '/api/evaluate', live({ request: call }), W);
    assert.equal(slack.stub.messages().length, 1);
    await post(url, '/api/evaluate', live({ request: { ...call, arguments: { record: C.castRecord, newValue: 'other-1' } } }), W);
    assert.equal(slack.stub.messages().length, 2);
    const stale = raw(slack);
    assert.equal((await post(url, '/api/reset', {}, W)).status, 200);
    assert.deepEqual((await slackView(url)).messages, []);
    assert.match(slack.stub.messages()[0].text, /^Closed: the lab was reset/);
    assert.equal((await slack.handleInteraction(stale)).code, 'stale_payload');
    assert.equal((await post(url, '/api/reset', {}, W)).status, 200); // twice is fine
  });
});

test('STUB: a rule whose channel is not slack posts nothing; Mock posts nothing and its stub click is a 409', async () => {
  await withServer(async (url, { slack, app }) => {
    assert.equal((await post(url, '/api/mode', { source: 'real' })).status, 200); await app.locals.slackReady;
    const policy = (await json(await get(url, '/api/state?mode=live&vertical=finance', W))).state.policy.holds;
    policy[0].approval.channel = 'push';
    assert.equal((await put(url, '/api/policies/holds', live({ rules: policy }), W)).status, 200);
    const token = (await json(await post(url, '/api/token', live({ token: { claims: cl() } }), W))).result.labToken;
    await post(url, '/api/evaluate', live({ request: holdCall(token) }), W);
    assert.equal(slack.stub.messages().length, 0);
    assert.equal((await post(url, '/api/mode', { source: 'mock' })).status, 200); await app.locals.slackReady;
    const v = await json(await get(url, '/api/slack?vertical=finance', W));
    assert.deepEqual([v.mode, v.transport, v.state], ['mock', 'none', 'not_configured']);
    assert.equal((await post(url, '/api/slack/stub-click', { mode: 'mock', vertical: 'finance', ref: 'apr-0001', decision: 'approve', as: 'approver' }, W)).status, 409);
    assert.equal((await post(url, '/api/slack/stub-click', live({ ref: 'apr-0001', decision: 'approve', as: 'approver' }), W)).status, 409); // body says live, server says mock
  });
});

test('STUB: strict edges (unknown field, wrong method, a query parameter the lab does not take)', async () => {
  await withServer(async (url, { app }) => {
    await post(url, '/api/mode', { source: 'real' }); await app.locals.slackReady;
    assert.equal((await post(url, '/api/slack/stub-click', live({ ref: 'apr-0001', decision: 'approve', as: 'approver', extra: 1 }), W)).status, 400);
    assert.equal((await post(url, '/api/slack', {}, W)).status, 405);
    assert.equal((await get(url, '/api/slack/stub-click', W)).status, 405);
    assert.equal((await get(url, '/api/slack?token=x', W)).status, 400);
    assert.equal((await get(url, '/api/slack', { 'x-workspace': 'pw-abcdefghijklmnopqrstuvwx' })).status, 400);
  });
});

test('message text: plain_text only, built from lab names, masked, control characters inert, bounded; no mrkdwn, no mention, no argument', () => {
  const view = {
    tool: '<!channel> *bold* <@U01234567> <https://evil.example|click> ‮evil \u0000x', app: 'a'.repeat(500), requester: 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJlc2lnbmF0dXJl',
    bound: { kind: 'call', callHash: 'f'.repeat(64) }, required: { approvers: 1, roles: ['r', 'x'.repeat(200)], minAuthLevel: 2 }, approvals: [], expiresAt: '2026-11-02T10:00:00.000Z', status: 'pending',
  };
  const m = renderMessage({ ref: 'apr-0001', nonce: '0123456789abcdef' }, view);
  const all = JSON.stringify(m);
  assert.ok(!/mrkdwn/.test(all));
  for (const b of m.blocks.filter((x) => x.type !== 'actions')) assert.equal(b.text.type, 'plain_text');
  assert.ok(!/[\u0000‮]/.test(m.body));
  assert.ok(m.body.length <= 2800 && m.text.length <= 300);
  assert.ok(!m.body.includes('eyJzdWIi'), 'a credential-shaped value is masked');
  assert.ok(!/[<>]/.test(m.text), 'the fallback text has < and > escaped, so it cannot be a link or a mention');
  assert.ok(m.blocks.at(-1).elements.every((e) => e.text.type === 'plain_text'));
});

test('hostile ids are inert: __proto__ and constructor as a stub person, a ref or a workspace never reach a lookup that could be polluted', async () => {
  await withServer(async (url, { slack, app }) => {
    await setup(url, slack, app);
    for (const as of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) assert.equal((await click(url, 'apr-0001', 'approve', as)).status, 400, as);
    for (const ref of ['__proto__', 'constructor', 'apr-0001\n', '../x']) assert.equal((await click(url, ref, 'approve', 'approver')).status, 404, ref);
    assert.equal(({}).polluted, undefined);
  });
});

test('the events list is bounded to 50 and a refused click with no request still shows its code', async () => {
  await withServer(async (url, { slack, app }) => {
    await setup(url, slack, app);
    for (let i = 0; i < 70; i++) await slack.handleInteraction({ type: 'nope' });
    const v = await slackView(url);
    assert.equal(v.events.length, 50); assert.ok(v.events.every((e) => e.code === 'unknown_action' || e.kind === 'post'));
    assert.ok(!JSON.stringify(v).includes('1780000000'), 'no message address (ts) in the page data');
  });
});
