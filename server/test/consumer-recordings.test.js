import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp, startHttpServer } from '../src/app.js';
import { createHealth } from '../src/health.js';
import { createRunLog } from '../src/runObs.js';
import { createRecordings } from '../src/recordedConsumer.js';
import { MOCK_TABLE } from '../src/mockTable.js';
import { mockConsumer } from '../src/consumer.js';
import { findLeaks } from '../src/recordings/scrub.mjs';

const OPTS = { cast: [{ name: 'emma.hartley', email: 'emma.hartley@airguard.example' }, { name: 'priya.nair', email: 'priya.nair@airguard.example' }, { name: 'rebooking-specialist', email: 'assistant@airguard.example' }, { name: 'airlines', email: 'airlines@airguard.example' }, { name: 'finance', email: 'finance@airguard.example' }, { name: 'health', email: 'health@airguard.example' }, { name: 'retail', email: 'retail@airguard.example' }], realHosts: ['gateway.example'] };
const load = (vertical = 'airlines') => mockConsumer({ id: 'allowed', table: MOCK_TABLE, vertical });
const raw = (vertical = 'airlines') => { const r = load(vertical); return { hops: r.hops, text: r.text, outcome: r.outcome }; };

async function withApp(opts, run) {
  const health = createHealth({ runChecks: async () => [], intervalMs: 3_600_000 });
  const app = createApp({ health, env: { STANDALONE_ENV: '/nonexistent/standalone.env' }, runLog: createRunLog({ write: () => {} }), ...opts });
  const { server, url } = await startHttpServer({ port: 0, host: '127.0.0.1', app });
  const root = url.replace(/\/$/, '');
  const post = async (route, body = {}, workspace = 'one') => fetch(root + route, { method: 'POST', headers: { origin: root, 'content-type': 'application/json', 'x-workspace': workspace }, body: JSON.stringify(body) });
  try { await run({ post, root }); } finally { health.stop(); await new Promise((r) => server.close(r)); }
}

test('synthetic Live capture is a scrubbed download, per workspace, refused in Mock and forgotten on reset', async () => {
  const recordings = createRecordings({ table: MOCK_TABLE, mode: () => 'live', runConfig: OPTS });
  await withApp({ recordings, env: { AIP_LAB_MODE: 'live', STANDALONE_ENV: '/nonexistent/standalone.env' } }, async ({ post }) => {
    const first = await post('/api/consumer/run', { case: 'allowed', mode: 'live', vertical: 'airlines' });
    assert.equal(first.status, 200);
    const generation = (await first.json()).captureGeneration;
    assert.equal(generation, 1);
    await post('/api/recordings/clear', { generation }); // Start over uses this generation, not a scenario name
    assert.equal((await post('/api/recordings/capture', { useCase: 'consumer-allowed' })).status, 404);
    const next = await post('/api/consumer/run', { case: 'allowed', mode: 'live', vertical: 'airlines' });
    const nextGeneration = (await next.json()).captureGeneration;
    assert.equal(nextGeneration, 2); // a cleared generation is never reused
    const delayedStart = await post('/api/consumer/run', { case: 'allowed', mode: 'live', vertical: 'airlines' });
    assert.equal((await delayedStart.json()).captureGeneration, 3);
    const staleClear = await post('/api/recordings/clear', { generation });
    assert.equal((await staleClear.json()).deleted, false);
    assert.equal((await post('/api/recordings/capture', { useCase: 'consumer-allowed' })).status, 200); // a delayed old clear cannot delete run 2
    assert.equal((await post('/api/recordings/clear', { generation: 'consumer-allowed' })).status, 422);
    assert.equal((await post('/api/recordings/clear', { generation, useCase: 'consumer-allowed' })).status, 400);
    const captured = await post('/api/recordings/capture', { useCase: 'consumer-allowed' });
    assert.equal(captured.status, 200);
    assert.match(captured.headers.get('content-disposition'), /attachment/);
    const text = await captured.text();
    const rec = JSON.parse(text);
    assert.equal(rec.format, 'recording/1');
    assert.equal(rec.useCase, 'consumer-allowed');
    assert.deepEqual(rec.params, { vertical: 'airlines' });
    assert.equal(rec.outcome, 'PERMIT'); // capture normalizes the lab's own allow/hold/deny result to a shared recording outcome
    assert.deepEqual(findLeaks(rec, OPTS), []);
    assert.equal((await post('/api/recordings/capture', { useCase: 'consumer-allowed' }, 'other')).status, 404);
    assert.equal((await post('/api/consumer/run', { case: 'allowed', mode: 'live', vertical: 'airlines' })).status, 200);
    await post('/api/reset', {});
    assert.equal((await post('/api/recordings/capture', { useCase: 'consumer-allowed' })).status, 404);
  });
  await withApp({ recordings }, async ({ post }) => {
    assert.equal((await post('/api/recordings/capture', { useCase: 'consumer-allowed' })).status, 404);
  });
});

test('an owner-reviewed recording replays only exact parameters, with the same outcome and labelled hops', async () => {
  const source = createRecordings({ table: MOCK_TABLE, mode: () => 'live', runConfig: OPTS });
  source.afterLive('one', 'allowed', raw(), 'airlines');
  const response = await source.captureFor('one').handle({ method: 'POST', body: { useCase: 'consumer-allowed' } });
  assert.equal(response.status, 200);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aip-recording-test-'));
  const file = path.join(dir, 'allowed.json');
  try {
    fs.writeFileSync(file, response.body); // test fixture only: the server and capture route write no file
    fs.writeFileSync(path.join(dir, 'recordings.config.json'), JSON.stringify(OPTS));
    const current = new Date();
    const replay = createRecordings({ table: MOCK_TABLE, dir, env: {} });
    const rec = replay.replay('allowed', 'airlines');
    assert.equal(rec.outcomeMatch, true);
    assert.ok(rec.hops.every((h) => h.source === 'recorded' && h.recordedAt === current.toISOString().slice(0, 10)));
    assert.equal(replay.replay('allowed', 'finance'), null);
    assert.equal(createRecordings({ table: MOCK_TABLE, dir, env: { MOCK_RECORDINGS: 'off' } }).replay('allowed', 'airlines'), null);
    const recJson = JSON.parse(response.body);
    recJson.labVersion = 'historic';
    fs.writeFileSync(file, JSON.stringify(recJson));
    assert.equal(createRecordings({ table: MOCK_TABLE, dir }).replay('allowed', 'airlines'), null);
    recJson.labVersion = '0.1.0'; recJson.recordedAt = '2020-01-01';
    fs.writeFileSync(file, JSON.stringify(recJson));
    const stale = createRecordings({ table: MOCK_TABLE, dir });
    assert.equal(stale.replay('allowed', 'airlines'), null);
    assert.match(stale.doctorChecks().map((c) => c.detail).join(' '), /older than 90 days/);
    fs.writeFileSync(file, '{broken');
    const corrupt = createRecordings({ table: MOCK_TABLE, dir });
    assert.equal(corrupt.replay('allowed', 'airlines'), null);
    assert.match(corrupt.doctorChecks().map((c) => c.detail).join(' '), /not valid JSON/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
