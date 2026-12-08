// Integration-only server bootstrap for the vendored recordings pin. Deliberately outside src/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import test from 'node:test';
import { once } from 'node:events';
import { recordings as kitRecordings } from '../src/recordings/recordings.mjs';
import { checkRecording } from '../src/recordings/scrub.mjs';

const root = path.resolve(import.meta.dirname, '../..');
export const fixture = ({
  recordingId: 'consumer-allowed', useCase: 'consumer-allowed', vertical: 'airlines', outcome: 'Allowed', scenario: { useCase: 'consumer-allowed', vertical: 'airlines', outcome: 'Allowed' },
  meta: { useCase: 'consumer-allowed', vertical: 'airlines', outcome: 'Allowed', capturedAt: '2026-12-07T00:00:00.000Z', host: 'gateway.example', tool: 'change_flight', sourceKind: '/v1/chat/completions', input: { messages: [{ role: 'user', content: '[not kept]' }] } },
  externalGateway: { method: 'POST', host: 'gateway.example', path: '/v1/chat/completions', status: 200, ms: 42, request: { temperature: 0, input: { messages: [{ role: 'user', content: '[not kept]' }] } }, response: { choices: [{ index: 0, message: { role: 'assistant', content: '[not kept]', tool_calls: null }, finish_reason: 'stop' }], usage: { prompt_tokens: 26, completion_tokens: 11, total_tokens: 37 } } },
  hops: [{ ts: '2026-12-07T00:00:00.000Z', ms: 42, cat: 'agent', method: 'POST', host: 'gateway.example', path: '/v1/chat/completions', status: 200, phase: 'request', label: 'agent → model', detail: { tool: 'change_flight', temperature: 0, sourceKind: '/v1/chat/completions' } }],
});
const available = async (port) => { const s = net.createServer(); s.listen(port, '127.0.0.1'); await once(s, 'listening'); await new Promise((r) => s.close(r)); return port; };
export async function withRecordingServer(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aip-recording-fixture-'));
  fs.writeFileSync(path.join(dir, 'consumer-allowed.json'), JSON.stringify(fixture()));
  const fixtureResult = spawnSync(process.execPath, ['server/src/recordings/check-recordings.mjs', dir], { cwd: root, encoding: 'utf8' });
  assert.equal(fixtureResult.status, 0, `bad synthetic fixture: ${fixtureResult.stdout}\n${fixtureResult.stderr}`);
  const port = await available(7544);
  const child = spawn(process.execPath, ['server/src/index.js'], { cwd: root, env: { ...process.env, PORT: String(port), AIP_LAB_MODE: 'mock', MOCK_RECORDINGS: dir, ALLOW_MOCK_SIGNIN: '1', STANDALONE_ENV: path.join(dir, 'none.env'), HOME: dir }, stdio: ['ignore', 'pipe', 'pipe'] });
  const errors = []; child.stderr.on('data', (d) => errors.push(String(d))); child.stdout.on('data', () => {});
  const base = `http://127.0.0.1:${port}`;
  let i = 0;
  for (; i < 100; i += 1) {
    if (child.exitCode !== null) break;
    try { const r = await fetch(`${base}/api/health`); if (r.ok) break; } catch { /* still starting */ }
    await new Promise((r) => setTimeout(r, 50));
  }
  try {
    assert.equal(child.exitCode, null, errors.join(''));
    assert.notEqual(i, 100, 'recording fixture server did not start');
    const reply = await fetch(`${base}/api/consumer/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ case: 'allowed', mode: 'mock', vertical: 'airlines' }) });
    assert.equal(reply.status, 200, await reply.text());
    const data = await reply.json();
    assert.equal(data.recording?.id, 'consumer-allowed');
    const checked = checkRecording(fixture(), kitRecordings, data);
    assert.deepEqual(checked.problems, []);
    assert.deepEqual(checked.errors, []);
    assert.equal(data.consumer.outcome, 'Allowed');
    assert.equal(data.consumer.detail.meta.capturedAt, '2026-12-07T00:00:00.000Z');
    assert.equal(data.consumer.detail.meta.host, 'gateway.example');
    return await fn({ base, data, child, fixturePath: dir });
  } finally {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((r) => setTimeout(r, 5000))]);
    if (child.exitCode === null) child.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test.skip('the synthetic recording helper boots only under its explicit integration runner', { skip: !process.env.AIP_RECORDING_FIXTURE_SERVER }, async () => {
  await withRecordingServer(async () => {});
});
