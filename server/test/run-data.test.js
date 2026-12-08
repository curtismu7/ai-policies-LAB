import test from 'node:test';
import assert from 'node:assert/strict';
import { C, json, post, get, withServer } from './helpers.js';
import { VERTICALS } from '../src/cast.js';
import { discovery } from '../src/runData.js';
import { tokensOf } from '../../web/src/agent-run/tokenChain.js';
import { maskDeep } from '../src/mask.js';
import { buildPresets } from '../../shared/presets.js';

const W = (id = 'default') => ({ 'x-workspace': id });
const isolatedMock = { HOME: '/nonexistent', STANDALONE_ENV: '/nonexistent/standalone.env', AIP_LAB_MODE: 'mock' };
const isolated = { env: isolatedMock };
const run = async (url, mode, id, ws = 'default') => {
  const response = await post(url, '/api/consumer/run', { mode, vertical: 'finance', case: id }, W(ws));
  return { status: response.status, body: await json(response) };
};
const live = async (url, ws = 'default') => {
  const r = await post(url, '/api/mode', { source: 'real' }, W(ws));
  assert.equal(r.status, 200);
};

test('categorised prompts, Mock runs, exact hops and trace come from one read-only selected result', async () => {
  assert.deepEqual(discovery(C).map(({ id, category }) => ({ id, category })), [
    { id: 'allowed', category: 'Layers' }, { id: 'hold', category: 'Approval' }, { id: 'refused', category: 'Refusal' },
  ]);
  assert.equal(discovery(C).some((p) => 'tool' in p || 'claims' in p || 'route' in p || 'url' in p), false);
  await withServer(async (url) => {
    for (const [id, outcome, scenario] of [['allowed', 'allow', 'four-layers'], ['hold', 'hold', 'hold-and-retry'], ['refused', 'deny', 'hard-denial']]) {
      const before = await json(await get(url, `/api/state?mode=mock&vertical=finance&scenario=${scenario}`, W()));
      const r = await run(url, 'mock', id, `mock-${id}`);
      assert.equal(r.status, outcome === 'allow' ? 200 : 403);
      assert.equal(r.body.ok, true);
      assert.equal(r.body.result.outcome, outcome);
      assert.equal(r.body.caseId, id);
      assert.equal(r.body.mode, 'mock');
      assert.equal(r.body.state.counts.audit, before.state.counts.audit);
      assert.ok(r.body.hops.length > 1);
      assert.equal(r.body.token, undefined);
      assert.equal(JSON.stringify(r.body).includes('eyJ'), false, 'no raw token is returned to the named-run adapter');
      assert.deepEqual(r.body.console.prompts, discovery(C));
      assert.deepEqual(r.body.console.hops, r.body.hops);
      assert.deepEqual(r.body.console.tokens, []);
      assert.equal(r.body.console.trace.traceparent, r.body.traceparent);
      assert.deepEqual(r.body.console.trace.entries, r.body.result.trace);
      const stageCount = r.body.result.trace.length;
      assert.equal(r.body.hops.filter((h) => /^Local /.test(h.title)).length, 1);
      assert.ok(r.body.hops.some((h) => !/^Local /.test(h.title)));
      assert.equal(r.body.hops.slice(-stageCount).every((h) => h.kind === 'policy-check'), true);
    }
    const bad = await run(url, 'mock', 'arbitrary-tool-and-args');
    assert.equal(bad.status, 422);
    assert.equal(bad.body.error, 'unknown_case');
    const after = await json(await get(url, '/api/state?mode=mock&vertical=finance&scenario=four-layers', W()));
    const before = await json(await get(url, '/api/state?mode=mock&vertical=finance&scenario=four-layers', W()));
    assert.deepEqual(after.state, before.state);
  });
});

test('a named-run hold is terminal; approvals are unchanged until an explicit separate request', async () => {
  await withServer(async (url) => {
    await live(url);
    const r = await run(url, 'live', 'hold', 'consumer-hold');
    assert.equal(r.body.ok, true);
    assert.equal(r.body.state.approvals.length, 1);
    const a = r.body.state.approvals[0];
    assert.equal(a.status, 'pending');
    assert.equal(a.required.minAuthLevel, 2);
    const decisionResponse = await post(url, `/api/approvals/${a.ref}/decision`, { mode: 'live', vertical: 'finance', decision: { approver: C.castApprover, decision: 'approve', authLevel: 2 } }, W('consumer-hold'));
    assert.equal(decisionResponse.status, 200);
    const again = await run(url, 'live', 'hold', 'consumer-hold');
    assert.equal(again.status, 403);
    assert.equal(again.body.result.outcome, 'deny');
    assert.equal(again.body.result.code, 'approval_reference_required');
    assert.equal(again.body.state.approvals[0].uses.length, 0, 'consumer never carries an approval reference');
    // A replay is only an explicit old Evaluate call with the exact single-use reference.
    const retryResponse = await post(url, '/api/evaluate', { mode: 'live', vertical: 'finance', request: { route: `/mcp/${C.castApp}`, tool: C.castToolHold, arguments: { record: C.castRecord, newValue: C.castNewValue }, token: 'bad', approvalRef: a.ref } }, W('consumer-hold'));
    assert.equal(retryResponse.status, 401, 'token checks are never bypassed by a held reference');
    const noFieldsResponse = await post(url, '/api/consumer/run', { mode: 'live', vertical: 'finance', case: 'hold', token: 'bad', tool: 'anything', approvalRef: a.ref }, W('consumer-hold'));
    assert.equal(noFieldsResponse.status, 400);
  });
});

test('Real allowed and refused cases use real engine decisions and every hop has explicit local provenance', async () => {
  await withServer(async (url) => {
    await live(url);
    for (const [id, outcome] of [['allowed', 'allow'], ['refused', 'deny']]) {
      const r = await run(url, 'live', id, `live-${id}`);
      assert.equal(r.status, outcome === 'allow' ? 200 : 403);
      assert.equal(r.body.result.outcome, outcome);
      assert.equal(r.body.state.approvals.length, 0);
      assert.equal(r.body.state.audit.length, 1);
      const localHop = r.body.hops.find((h) => !String(h.label).startsWith('policy decision point'));
      assert.ok(localHop && typeof localHop.n === 'number');
      assert.ok(r.body.hops.every((h) => typeof h.label === 'string' && h.label.length > 0));
      assert.ok(r.body.hops.every((h) => h.note.includes('Recorded by the lab') || h.note.includes('observability')));
      assert.equal(r.body.hops.some((h) => h.kind === 'sign-in' || h.kind === 'gateway-discovery' || h.kind === 'tool-authorized'), false);
      const [token] = tokensOf(r.body.hops).filter((t) => t.raw);
      assert.ok(token, 'the Real local mint hop carries the raw teaching token');
      assert.equal(token.header.alg, 'RS256');
      const cast = VERTICALS[r.body.vertical] || C;
      const selected = buildPresets(cast).find((p) => p.id === (id === 'refused' ? 'hard' : id));
      assert.equal(token.payload.sub, selected.claims.sub, 'the token belongs to the selected named preset, not a guessed persona');
      if (id === 'refused') {
        assert.equal(token.payload.end_user, cast.castSecurity);
        assert.equal(token.payload.scope, `${cast.castApp}:admin`);
      }
      assert.equal(token.payload.sub, r.body.console.tokens[0].claims.sub);
      assert.deepEqual(r.body.console.tokens, [{ kind: 'lab-minted', label: 'MOCK: lab-issued teaching token, not an external credential', header: token.header, claims: token.payload }]);
      const mint = r.body.hops.find((h) => h.title === 'Local token minted');
      assert.equal(mint.response.body.access_token, token.raw);
      assert.equal(JSON.stringify(r.body.hops.filter((h) => h !== mint)).includes(token.raw), false, 'no other hop repeats the token');
      assert.equal(JSON.stringify(r.body.console.hops).includes(token.raw), false, 'the duplicate Console hop view stays masked');
      assert.equal(r.body.console.trace.traceparent, r.body.traceparent);
      assert.deepEqual(r.body.console.trace.entries, r.body.result.trace);
      assert.equal(JSON.stringify(r.body.hops).includes('client_secret'), false);
      const names = r.body.hops.map((h) => `${h.from}:${h.to}`);
      assert.ok(names.every((s) => s !== 'undefined:undefined'));
    }
    const info = await json(await get(url, '/api/info'));
    assert.equal(info.source, 'real');
  });
});

test('Real run: only the exact mint-hop response can expose a lab teaching token', async () => {
  await withServer(async (url) => {
    await live(url);
    const r = await run(url, 'live', 'allowed', 'run-token-paths');
    assert.equal(r.body.ok, true, JSON.stringify({ vertical: r.body.vertical, error: r.body.error, detail: r.body.detail }));
    const raw = r.body.hops[1].response.body.access_token;
    assert.match(raw, /^eyJ/);
    assert.equal(r.body.hops[1].response.body.label, 'MOCK: lab-issued teaching token, not an external credential');
    const variants = ['hops.0.response.body.access_token', 'hops.1.request.access_token', 'hops.1.response.body.token', 'result.access_token', 'console.tokens.0.raw'];
    for (const path of variants) {
      const body = path.split('.');
      const put = (object, keys) => { const [key, ...rest] = keys; if (!rest.length) object[key] = raw; else put(object[key] ??= {}, rest); };
      const candidate = structuredClone({ hops: r.body.hops, result: {}, console: { tokens: [{}] } });
      // The response aliases console.hops and hops by design. A forbidden mutation must not land back on the one
      // permitted mint path through that shared reference; each variant masks its independent mutated copy.
      candidate.hops = candidate.hops.map((h) => structuredClone(h));
      put(candidate, body);
      const masked = maskDeep(candidate);
      const at = body.reduce((object, key) => object?.[key], masked);
      assert.notEqual(at, raw, `${path} remains masked`);
      assert.equal(masked.hops[1].response.body.access_token, raw, 'the actual mint copy is still visible');
    }
  });
});

test('the named-run route is mode-aware and does not expose arbitrary URLs, headers or approval references', async () => {
  await withServer(async (url) => {
    const badResponse = await post(url, '/api/consumer/run', { case: 'allowed', mode: 'mock', vertical: 'finance', url: 'https://untrusted.invalid', token: 'abc', headers: {} }, W());
    assert.equal(badResponse.status, 400);
    const missingResponse = await post(url, '/api/consumer/run', { case: 'nope', mode: 'mock', vertical: 'finance' }, W());
    const missing = { status: missingResponse.status, body: await json(missingResponse) };
    assert.equal(missing.status, 422);
    assert.equal(missing.body.error, 'unknown_case');
  });
  await withServer(async (url) => {
    await live(url);
    const stale = await run(url, 'mock', 'allowed');
    assert.equal(stale.status, 409);
  }, { env: isolatedMock });
});
