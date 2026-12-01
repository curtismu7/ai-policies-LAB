// The Slack settings and the transport's own guards: parsing, write-only behaviour, and the hosts the real transport will ever talk to.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeConfig, parseApprovers, readLabEnvFile, readSlackConfig, slackValuesFrom, SLOTS } from '../src/slackConfig.js';
import { createRealTransport, createStubTransport, isSlackHost, SlackError } from '../src/slackTransport.js';
import { domainAllowed, installNetguard, netguardSelfTest, setAllowedDomains } from '../src/netguard.js';
import { FAKE_APP, FAKE_BOT, FAKE_CHANNEL } from './fakeSlack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ok = { SLACK_BOT_TOKEN: FAKE_BOT, SLACK_APP_TOKEN: FAKE_APP, SLACK_CHANNEL_ID: FAKE_CHANNEL };

test('no settings is "none" (the stub); both tokens, a channel and a mapping is "ready"', () => {
  assert.deepEqual(readSlackConfig({}), { state: 'none' });
  assert.deepEqual(readSlackConfig({ SLACK_BOT_TOKEN: '  ', SLACK_APP_TOKEN: '' }), { state: 'none' });
  const c = readSlackConfig({ ...ok, SLACK_APPROVERS: 'UABCDEF123=approver:2, WABCDEF456=security' });
  assert.equal(c.state, 'ready');
  assert.deepEqual([...c.approvers], [['UABCDEF123', { slot: 'approver', level: 2 }], ['WABCDEF456', { slot: 'security', level: 1 }]]);
  assert.deepEqual(readSlackConfig(ok).approvers.size, 0);
});

test('a half-set or malformed value is "invalid" with a fixed reason that never echoes the value', () => {
  const secret = 'xoxb-SHOULD-NEVER-BE-ECHOED-1234';
  const bad = [
    { SLACK_BOT_TOKEN: FAKE_BOT }, { SLACK_APP_TOKEN: FAKE_APP }, { ...ok, SLACK_BOT_TOKEN: 'xoxp-not-a-bot-token' }, { ...ok, SLACK_BOT_TOKEN: secret + ' extra' }, { ...ok, SLACK_APP_TOKEN: 'xoxb-wrong-kind-of-token' },
    { ...ok, SLACK_CHANNEL_ID: '' }, { ...ok, SLACK_CHANNEL_ID: 'general' }, { ...ok, SLACK_CHANNEL_ID: 'C!!' },
    { ...ok, SLACK_APPROVERS: 'U1=approver' }, { ...ok, SLACK_APPROVERS: 'UABCDEF123=root' }, { ...ok, SLACK_APPROVERS: 'UABCDEF123=__proto__' }, { ...ok, SLACK_APPROVERS: 'UABCDEF123=approver:9' },
    { ...ok, SLACK_APPROVERS: 'UABCDEF123=approver,UABCDEF123=security' }, { ...ok, SLACK_APPROVERS: Array.from({ length: 21 }, (_, i) => `UABCDEF${String(i).padStart(3, '0')}=approver`).join(',') },
  ];
  for (const v of bad) {
    const c = readSlackConfig(v);
    assert.equal(c.state, 'invalid', JSON.stringify(Object.keys(v)));
    assert.equal(c.code, 'slack_config_invalid');
    for (const secretValue of [FAKE_BOT, FAKE_APP, FAKE_CHANNEL, secret, 'UABCDEF123', 'general']) assert.ok(!JSON.stringify(c).includes(secretValue), secretValue);
  }
  assert.ok(!JSON.stringify(readSlackConfig({ ...ok, SLACK_BOT_TOKEN: secret + ' extra' })).includes('EVER-BE-ECHOED'));
});

test('describeConfig is words and counts only', () => {
  const d = describeConfig(readSlackConfig({ ...ok, SLACK_APPROVERS: 'UABCDEF123=approver:2' }));
  assert.deepEqual(d, { state: 'ready', mapped: 1 });
  assert.deepEqual(describeConfig(readSlackConfig({ SLACK_BOT_TOKEN: FAKE_BOT })), { state: 'invalid', code: 'slack_config_invalid', why: 'both tokens are needed' });
});

test('the slots are exactly the five roster slots and each exists in every vertical pack', async () => {
  const { VERTICALS } = await import('../src/cast.js');
  assert.deepEqual(Object.keys(SLOTS), ['user', 'user2', 'approver', 'approver2', 'security']);
  for (const cast of Object.values(VERTICALS)) for (const key of Object.values(SLOTS)) assert.equal(typeof cast[key], 'string');
  assert.equal(parseApprovers('UABCDEF123=constructor').ok, false);
});

test('the lab .env is read for the four Slack keys only; the environment wins; a missing file is no settings', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aip-slack-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, `SLACK_BOT_TOKEN=${FAKE_BOT}\nSLACK_APP_TOKEN=${FAKE_APP}\nSLACK_CHANNEL_ID=${FAKE_CHANNEL}\nAIP_LAB_MODE=live\nOTHER_SECRET=nope\n`, { mode: 0o600 });
  assert.deepEqual(Object.keys(readLabEnvFile(file)).sort(), ['SLACK_APP_TOKEN', 'SLACK_BOT_TOKEN', 'SLACK_CHANNEL_ID']);
  assert.equal(slackValuesFrom({ SLACK_CHANNEL_ID: 'CENVWINS001' }, file).SLACK_CHANNEL_ID, 'CENVWINS001');
  assert.deepEqual(readLabEnvFile(path.join(dir, 'missing')), {});
  assert.deepEqual(slackValuesFrom({}, undefined), {});
  fs.rmSync(dir, { recursive: true });
});

test('the real transport talks only to Slack: any other base, plain http, or a lookalike host is refused when it is built', () => {
  const mk = (apiBase) => createRealTransport({ botToken: FAKE_BOT, appToken: FAKE_APP, channel: FAKE_CHANNEL, apiBase });
  assert.doesNotThrow(() => mk('https://slack.com/api/'));
  assert.doesNotThrow(() => mk(undefined));
  for (const bad of ['http://slack.com/api/', 'https://evilslack.com/api/', 'https://slack.com.evil.invalid/api/', 'https://evil.invalid/api/', 'https://api.example/api/', 'ftp://slack.com/']) assert.throws(() => mk(bad), (e) => e instanceof SlackError, bad);
  assert.equal(isSlackHost('slack.com') && isSlackHost('wss-primary.slack.com') && isSlackHost('SLACK.COM.'), true);
  for (const h of ['evilslack.com', 'slack.com.evil.invalid', 'slack.co', 'notslack.com', 'slack.com.evil.com', '']) assert.equal(isSlackHost(h), false, h);
});

test('the stub never touches a network: it keeps messages in memory, edits them, and delivers a payload to the handler', async () => {
  const stub = createStubTransport();
  const got = [];
  await stub.start(async (p) => { got.push(p); return { ok: true }; });
  const r = await stub.postMessage({ text: 't', blocks: [] });
  await stub.updateMessage({ channel: r.channel, ts: r.ts, text: 'u', blocks: [] });
  assert.equal(stub.messages()[0].text, 'u'); assert.equal(stub.messages()[0].edits, 1);
  await assert.rejects(stub.updateMessage({ channel: 'x', ts: 'y', text: '', blocks: [] }), (e) => e.code === 'slack_update_failed');
  assert.deepEqual(await stub.deliver({ type: 'block_actions' }), { ok: true });
});

test('netguard: only slack.com and *.slack.com while the allowance is set; lookalikes and everything else stay refused; the self-test is unchanged', async () => {
  const guard = installNetguard();
  try {
    assert.equal(domainAllowed('slack.com'), false, 'off by default');
    setAllowedDomains(['slack.com']);
    for (const h of ['slack.com', 'files.slack.com', 'wss-primary.slack.com', 'SLACK.COM', 'slack.com.']) assert.equal(domainAllowed(h), true, h);
    for (const h of ['evilslack.com', 'slack.com.evil.invalid', 'slack.co', 'example.invalid', '']) assert.equal(domainAllowed(h), false, h);
    // a lookalike is refused at fetch, at the socket and at DNS, and recorded
    const before = guard.attempts.length;
    await assert.rejects(fetch('https://evilslack.com/', { signal: AbortSignal.timeout(1500) }), /network blocked/);
    await assert.rejects(fetch('https://slack.com.evil.invalid/', { signal: AbortSignal.timeout(1500) }), /network blocked/);
    assert.deepEqual(guard.attempts.slice(before), ['fetch:evilslack.com', 'fetch:slack.com.evil.invalid']);
    guard.attempts.length = before;
    setAllowedDomains([]);
    assert.equal(domainAllowed('slack.com'), false, 'cleared');
    const t = await netguardSelfTest();
    assert.equal(t.ok, true, t.detail); assert.equal(t.blocked, 6);
  } finally { setAllowedDomains([]); guard.restore(); }
});

test('files: .env stays untracked and dockerignored, the example names the four keys with no value, compose passes exactly those four, no Slack file logs', () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  assert.match(read('.gitignore'), /^\.env$/m); assert.match(read('.dockerignore'), /^\.env$/m);
  const example = read('.env.example');
  for (const k of ['SLACK_BOT_TOKEN', 'SLACK_APP_TOKEN', 'SLACK_CHANNEL_ID', 'SLACK_APPROVERS']) assert.match(example, new RegExp(`^# ?${k}=\\s*$`, 'm'), k);
  assert.ok(!/xox[bp]-|xapp-/.test(example));
  const compose = read('docker-compose.yml');
  assert.deepEqual([...compose.matchAll(/^\s+(SLACK_[A-Z_]+):/gm)].map((m) => m[1]).sort(), ['SLACK_APPROVERS', 'SLACK_APP_TOKEN', 'SLACK_BOT_TOKEN', 'SLACK_CHANNEL_ID']);
  assert.ok(!/env_file/.test(compose), 'only the four named keys are passed in, never the whole file');
  for (const f of ['slackConfig.js', 'slackTransport.js', 'slackBridge.js']) {
    const src = read(`server/src/${f}`);
    assert.ok(!/console\.|process\.std(out|err)/.test(src), `${f} writes nothing itself`);
  }
  assert.ok(!/SLACK_/.test(read('server/src/settings.js')), 'the shared settings file never carries Slack keys');
});
