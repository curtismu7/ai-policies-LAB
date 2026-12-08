// Criterion 30, lab wiring. A committed recording can replace the bounded Mock hops only.
// Raw Live runs are held in the shared capture's memory and cleared by a workspace reset; nothing is written to disk.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCapture } from './recordings/capture.mjs';
import { loadRecordings } from './recordings/replay.mjs';
import { mockConsumer } from './consumer.js';
import config from '../../recordings/recordings.config.json' with { type: 'json' };
import pkg from '../../package.json' with { type: 'json' };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const madeUp = (useCase, params = {}, table) => {
  const id = String(useCase || '').replace(/^consumer-/, '');
  try {
    const run = mockConsumer({ id, table, vertical: params.vertical });
    const scenario = table.verticals[params.vertical]?.scenarios.find((s) => s.id === run.scenarioId);
    return { ...run, reply: run.text, params: { vertical: params.vertical }, startedAt: scenario?.steps[run.step]?.at };
  } catch { return null; }
};

export function createRecordings({ env = process.env, table, mode = () => 'mock', dir = path.resolve(HERE, '../../recordings'), runConfig = config } = {}) {
  const replay = loadRecordings({ dir, labVersion: pkg.version, env });
  const captures = new Map();
  const counters = new Map();
  const generations = new Map();
  const captureFor = (workspace) => {
    if (!captures.has(workspace)) captures.set(workspace, createCapture({ mode: () => mode() === 'live' ? 'real' : 'mock', scrub: { ...runConfig,
      forbidden: String(env.FORBIDDEN_STRINGS || '').split('\n').map((s) => s.trim()).filter(Boolean),
      mock: (useCase, params) => madeUp(useCase, params, table),
    } }));
    return captures.get(workspace);
  };
  return {
    replay: (id, vertical) => {
      const rec = replay.find(`consumer-${id}`, { vertical });
      const made = madeUp(id, { vertical }, table);
      const outcome = made?.outcome;
      return rec ? { ...rec, outcomeMatch: rec.outcome === outcome } : null;
    },
    afterLive: (workspace, id, run, vertical) => {
      const generation = (counters.get(workspace) || 0) + 1;
      counters.set(workspace, generation);
      generations.set(workspace, generation);
      captureFor(workspace).hold(`consumer-${id}`, { params: { vertical }, hops: run.hops,
        reply: run.text, outcome: run.outcome, startedAt: run.startedAt || new Date().toISOString(), labVersion: pkg.version, inFlight: false });
      return generation;
    },
    // The clear carries an integer, never a request value or an engine id. A clear queued before a new run
    // names the old generation and cannot delete that new run, even if the HTTP request arrives late.
    captureGeneration: (workspace) => generations.get(workspace) || 0,
    startOver: (workspace, generation) => {
      if (!Number.isInteger(generation) || generation < 1) return { ok: false, deleted: false };
      if (generations.get(workspace) !== generation) return { ok: true, deleted: false };
      captureFor(workspace).clear(); captures.delete(workspace); generations.delete(workspace);
      return { ok: true, deleted: true };
    },
    captureFor,
    clear: (workspace) => { captureFor(workspace).clear(); captures.delete(workspace); generations.delete(workspace); },
    doctorChecks: replay.doctorChecks,
    version: pkg.version,
  };
}

// The text checker reads every scenario through the exact same bounded Mock builder.
export function mockRuns(table) {
  if (!table) return [];
  return Object.keys(table.verticals).flatMap((vertical) => ['allowed', 'hold', 'refused'].map((id) => ({ useCase: `consumer-${id}`, params: { vertical }, ...madeUp(id, { vertical }, table) })));
}
