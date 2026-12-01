import test from 'node:test';
import assert from 'node:assert/strict';
import { allPassed, runChecks } from '../src/doctor.js';
import { MOCK_TABLE } from '../src/mockTable.js';

test('every doctor check passes on a clean default environment', async () => {
  const c = await runChecks({ env: { HOME: '/nonexistent' }, slackEnvFile: '/nonexistent/.env' });
  assert.ok(allPassed(c), JSON.stringify(c.filter((x) => x.level === 'fail')));
  for (const id of ['node', 'mode', 'bind', 'port-range', 'settings-file', 'policies', 'token', 'canonical', 'scenarios', 'mock-table', 'slack', 'story-tokens', 'verticals', 'story-hosts', 'story-keys', 'masking', 'mock-masking', 'diagrams', 'netguard', 'tenant']) assert.ok(c.some((x) => x.id === id), id);
});

test('a port outside 7500-7549 fails, and a wildcard bind needs the opt-in', async () => {
  for (const p of ['5010', '7200', '7499', '7550']) assert.equal((await runChecks({ env: { PORT: p } })).find((c) => c.id === 'port-range').level, 'fail', p);
  assert.equal((await runChecks({ env: { PORT: '7509' } })).find((c) => c.id === 'port-range').level, 'pass');
  assert.equal((await runChecks({ env: { PORT: '7509', AIPLAB_BIND: '0.0.0.0' } })).find((c) => c.id === 'bind').level, 'pass');
});

test('the mode must be mock or live; mock is the default; a bare MODE (another app\'s) is ignored', async () => {
  assert.equal((await runChecks({ env: { AIP_LAB_MODE: 'prod' } })).find((c) => c.id === 'mode').level, 'fail');
  assert.equal((await runChecks({ env: { AIP_LAB_MODE: 'live' } })).find((c) => c.id === 'mode').level, 'pass');
  const { modeFrom } = await import('../src/config.js');
  assert.equal(modeFrom({}), 'mock'); assert.equal(modeFrom({ MODE: 'live' }), 'mock'); assert.equal(modeFrom({ AIP_LAB_MODE: 'live' }), 'live');
  assert.throws(() => modeFrom({ AIP_LAB_MODE: 'prod' }), /not available/);
});

test('a drifting Mock table fails the doctor and says how to fix it', async () => {
  const bad = JSON.parse(JSON.stringify(MOCK_TABLE)); bad.verticals.finance.scenarios[0].steps[0].got = 'allow:allowed';
  const c = (await runChecks({ table: bad })).find((x) => x.id === 'mock-table');
  assert.equal(c.level, 'fail'); assert.match(c.detail, /npm run mock-table/);
});

test('the settings file: absent is fine, a world-readable one is flagged, its values are never printed', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aip-env-'));
  const f = path.join(dir, '.env'); fs.writeFileSync(f, 'SECRET_THING=hunter2hunter2\n', { mode: 0o644 });
  try {
    const c = (await runChecks({ env: { STANDALONE_ENV: f } })).find((x) => x.id === 'settings-file');
    assert.equal(c.level, 'info'); assert.ok(!JSON.stringify(c).includes('hunter2'));
    fs.chmodSync(f, 0o600);
    assert.equal((await runChecks({ env: { STANDALONE_ENV: f } })).find((x) => x.id === 'settings-file').level, 'pass');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the Slack check reports only the state: none, ready, or half-set; no value is ever printed', async () => {
  const slack = async (env) => (await runChecks({ env, slackEnvFile: '/nonexistent/.env' })).find((x) => x.id === 'slack');
  const none = await slack({}); assert.equal(none.level, 'pass'); assert.match(none.detail, /in-process stub/);
  const ready = await slack({ SLACK_BOT_TOKEN: 'xoxb-FAKE-TEST-ONLY-not-a-token', SLACK_APP_TOKEN: 'xapp-FAKE-TEST-ONLY-not-a-token', SLACK_CHANNEL_ID: 'CFAKETEST01', SLACK_APPROVERS: 'UFAKEAPPR1=approver:2' });
  assert.equal(ready.level, 'pass'); assert.match(ready.detail, /1 Slack user\(s\) mapped/); assert.ok(!/FAKE|CFAKE|UFAKE/.test(JSON.stringify(ready)));
  const half = await slack({ SLACK_BOT_TOKEN: 'xoxb-FAKE-TEST-ONLY-not-a-token' });
  assert.equal(half.level, 'info'); assert.match(half.detail, /OFF/); assert.ok(!/FAKE/.test(JSON.stringify(half)));
});
