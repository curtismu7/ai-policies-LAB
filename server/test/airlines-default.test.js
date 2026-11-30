// AirGuard Airlines (a fictional airline) is the default story. The three older packs still work by name or by a saved config.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_CAST, DEFAULT_VERTICAL, VERTICALS, buildRoster, loadCast, unfilled, verticalFrom } from '../src/cast.js';
import { buildStory, renderTalkTrackMarkdown } from '../src/story.js';
import { buildCatalog } from '../src/catalog.js';
import { defaultPolicy } from '../src/policies.js';
import { EXPECTED, runScenario, scenarioList } from '../src/scenarios.js';
import { DIAGRAM_NAMES, buildDiagram, rawDiagram } from '../src/diagramData.js';
import { MOCK_TABLE } from '../src/mockTable.js';
import { mockState } from '../src/service.js';
import { get, json, post, withServer } from './helpers.js';

// Retired names: the earlier airline brand, the other brands of the family, and the finance pack's own words. None may reach the airline run.
const RETIRED = [
  'Meridian Air', 'Meridian Journeys', 'Skyline Air', 'Northwind', 'Contoso', 'Tessera', 'Fabrikam', 'Harbor', 'Vellum', 'Larkspur',
  'payee', 'send_payment', 'close_account', 'payments-agent', 'reporting-agent', 'chat-agent', 'maya.chen', 'omar.reyes', 'lee.park', 'sam.jones', 'payments-approver',
];
// Whole names only: 'chat-agent' must not match the airline's own passenger-chat-agent.
const leaks = (value) => { const text = JSON.stringify(value); return RETIRED.filter((w) => new RegExp(`(?<![\\w-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text)); };

test('the default is the airlines pack: AirGuard Airlines, host airguard, a fictional airline on a .example host', () => {
  assert.equal(DEFAULT_VERTICAL, 'airlines');
  assert.equal(DEFAULT_CAST, VERTICALS.airlines);
  assert.deepEqual([DEFAULT_CAST.castBrand, DEFAULT_CAST.castHost], ['AirGuard Airlines', 'airguard']);
  assert.deepEqual([DEFAULT_CAST.castToolWrite, DEFAULT_CAST.castToolRead, DEFAULT_CAST.castToolHold], ['issue_refund', 'get_itinerary', 'request_rebooking']);
  assert.equal(verticalFrom(undefined), 'airlines'); assert.equal(verticalFrom('nope'), 'airlines');
  assert.equal(loadCast(null).castBrand, 'AirGuard Airlines');
  assert.equal(loadCast('/nonexistent').castBrand, 'AirGuard Airlines');
});
test('the airlines pack defines every token (no undefined token in the story, diagrams, catalog, policy or scenarios) and the full roster', () => {
  const cast = VERTICALS.airlines;
  const raw = JSON.stringify([buildStory(cast, 'airlines').talkTrack, DIAGRAM_NAMES.map((n) => rawDiagram(n))]);
  assert.deepEqual(unfilled(raw, cast), []);
  assert.deepEqual(unfilled(JSON.stringify([buildCatalog(cast), defaultPolicy(cast), scenarioList(cast)]), cast), []);
  assert.deepEqual(Object.keys(cast).sort(), Object.keys(VERTICALS.finance).sort());
  const roster = buildRoster(cast);
  assert.equal(new Set(roster.map((p) => p.id)).size, roster.length);
  assert.ok(roster.every((p) => !/@/.test(p.id)));
});
test('the airline run names no retired brand and none of the finance words: story, catalog, policy, scenarios (run through the engine), diagrams, talk track and the recorded table', () => {
  const cast = VERTICALS.airlines;
  assert.deepEqual(leaks(buildStory(cast, 'airlines')), []);
  assert.deepEqual(leaks([buildCatalog(cast), defaultPolicy(cast), buildRoster(cast)]), []);
  assert.deepEqual(leaks(DIAGRAM_NAMES.map((n) => buildDiagram(cast, n))), []);
  assert.deepEqual(leaks(renderTalkTrackMarkdown(cast)), []);
  for (const sc of scenarioList(cast)) {
    const { steps } = runScenario(cast, sc);
    assert.deepEqual(steps.map((s) => s.got), EXPECTED[sc.id], sc.id);
    assert.deepEqual(leaks([sc, steps]), [], sc.id);
  }
  assert.deepEqual(leaks(MOCK_TABLE.verticals.airlines), []);
  assert.deepEqual(leaks(fs.readFileSync(new URL('../../docs/talk-track.md', import.meta.url), 'utf8')), []);
  // and the guard can fail: the finance pack does carry those words
  assert.ok(leaks(buildStory(VERTICALS.finance, 'finance')).length > 0);
});
test('a fresh run with no config and no vertical says AirGuard Airlines (story, Mock state, a Live hold)', async () => {
  await withServer(async (url) => {
    const story = await json(await get(url, '/api/story'));
    assert.equal(story.vertical, 'airlines'); assert.equal(story.cast.castBrand, 'AirGuard Airlines');
    assert.deepEqual(story.verticals, ['airlines', 'finance', 'health', 'retail']);
    assert.deepEqual(leaks(story), []);
    const mock = await json(await get(url, '/api/state?mode=mock'));
    assert.equal(mock.vertical, 'airlines'); assert.deepEqual(leaks(mock), []);
    const c = story.cast;
    const claims = { sub: c.castAgent, surfaces: ['tool', 'model', 'agent'], scope: `${c.castApp}:read ${c.castApp}:write`, department: c.castDept, end_user: c.castUser };
    const minted = await json(await post(url, '/api/token', { mode: 'live', token: { claims } }));
    const hold = await post(url, '/api/evaluate', { mode: 'live', request: { route: `/mcp/${c.castApp}`, tool: c.castToolWrite, arguments: { record: c.castRecord, amount: 25000 }, token: minted.result.labToken } });
    const body = await json(hold);
    assert.equal(hold.status, 403); assert.deepEqual([body.result.outcome, body.result.code], ['hold', 'hold_for_approval'], 'a refund above the limit is held for a supervisor');
    assert.deepEqual(leaks(body), []);
    const live = await json(await get(url, '/api/state?mode=live'));
    assert.equal(live.vertical, 'airlines'); assert.deepEqual(leaks(live), []);
  });
});
test('the older packs still work: each renders its own brand by name, and a saved config for finance or retail keeps working', async () => {
  const brands = { finance: 'Fabrikam Bank', health: 'Contoso Health', retail: 'Northwind Retail', airlines: 'AirGuard Airlines' };
  for (const [v, brand] of Object.entries(brands)) {
    assert.equal(VERTICALS[v].castBrand, brand);
    assert.equal(mockState(MOCK_TABLE, v, 'four-layers').scenario.id, 'four-layers');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aip-airline-')); const f = path.join(dir, 'customer.config.json');
  try {
    fs.writeFileSync(f, JSON.stringify({ cast: { brand: 'Acme Air', host: 'acme' } }));
    await withServer(async (url) => {
      for (const v of Object.keys(brands)) assert.equal((await json(await get(url, `/api/story?vertical=${v}`))).cast.castBrand, 'Acme Air', `${v}: the saved brand`);
      assert.equal((await json(await get(url, '/api/story'))).cast.castHost, 'acme', 'a saved config overrides the default pack');
    }, { configFile: f });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  await withServer(async (url) => {
    for (const [v, brand] of Object.entries(brands)) { const s = await json(await get(url, `/api/story?vertical=${v}`)); assert.equal(s.vertical, v); assert.equal(s.cast.castBrand, brand); assert.ok(!/\{\{/.test(JSON.stringify(s))); }
  });
});

test('the intro on the default page names the customer; each other pack names its own brand', async () => {
  await withServer(async (url) => {
    const intro = async (q = '') => (await json(await get(url, `/api/story${q}`))).intro;
    assert.match(await intro(), /AirGuard Airlines sees this the first time rebooking-specialist can call request_rebooking\./);
    for (const v of ['finance', 'health', 'retail']) {
      const t = await intro(`?vertical=${v}`);
      assert.ok(t.includes(`${VERTICALS[v].castBrand} sees this`), v); assert.ok(!t.includes('AirGuard'), v);
    }
  });
});
