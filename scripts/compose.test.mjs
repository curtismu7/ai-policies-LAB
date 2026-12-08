import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { portProblem } from '../server/src/safety.js';

// Every published port must be bound to loopback on the host. A small line parser (no YAML dependency).
export function publishedPorts(text) {
  const out = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)ports:\s*$/.exec(lines[i]);
    if (!m) continue;
    for (let j = i + 1; j < lines.length; j++) {
      const item = /^\s*-\s*["']?([^"'\s#]+)["']?/.exec(lines[j]);
      if (!item || lines[j].search(/\S/) <= m[1].length) break;
      out.push(item[1]);
    }
  }
  return out;
}
const root = new URL('../', import.meta.url);
const here = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const compose = (...args) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aip-compose-empty-home-'));
  // A real temporary home without any settings. Keep the installed Docker config so the Compose plugin remains available;
  // this test invokes only `config` and never touches a container or settings file.
  const dockerConfig = process.env.DOCKER_CONFIG || `${process.env.HOME}/.docker`;
  try { return JSON.parse(execFileSync('docker', ['compose', ...args], { cwd: root, encoding: 'utf8', env: { HOME: home, DOCKER_CONFIG: dockerConfig, PATH: process.env.PATH }, stdio: ['ignore', 'pipe', 'pipe'] })); }
  finally { fs.rmSync(home, { recursive: true, force: true }); }
};

test('docker-compose.yml publishes only on 127.0.0.1', () => {
  const ports = publishedPorts(here('docker-compose.yml'));
  assert.ok(ports.length > 0, 'the parser found the published port');
  for (const p of ports) assert.match(p, /^127\.0\.0\.1:/, `${p} must start with 127.0.0.1:`);
});

test('the parser flags an unbound or wildcard publish', () => {
  for (const bad of ['- "7500:7500"', '- "0.0.0.0:7500:7500"', '- 7500', '- "::1:7500:7500"']) {
    const ports = publishedPorts(`services:\n  a:\n    ports:\n      ${bad}\n`);
    assert.equal(ports.length, 1);
    assert.doesNotMatch(ports[0], /^127\.0\.0\.1:/);
  }
});

test('compose default host port and Dockerfile port are allowed ports and agree', () => {
  const compose = here('docker-compose.yml');
  const host = Number(/\$\{HOST_PORT:-(\d+)\}/.exec(compose)[1]);
  assert.equal(portProblem(host), null);
  const docker = here('Dockerfile');
  const port = Number(/^EXPOSE (\d+)/m.exec(docker)[1]);
  assert.equal(portProblem(port), null);
  assert.match(compose, new RegExp(`:${port}"`));
  assert.match(docker, /^ENV AIPLAB_BIND=0\.0\.0\.0$/m);
  assert.match(docker, /^USER node$/m);
});

test('Docker web build and server runtime contain the shared preset table', () => {
  const docker = here('Dockerfile');
  assert.match(docker, /^COPY shared shared$/m, 'web imports ../../shared/presets.js, outside the web/ copy');
  const runtime = docker.slice(docker.indexOf('\nFROM '));
  assert.match(runtime, /^COPY --from=build \/app\/shared shared$/m, 'server also imports ../../shared/presets.js after the final-stage copy');
});

test('the container is locked down: read-only fs, no capabilities, no new privileges', () => {
  const compose = here('docker-compose.yml');
  assert.match(compose, /read_only: true/);
  assert.match(compose, /cap_drop: \[ALL\]/);
  assert.match(compose, /no-new-privileges:true/);
});

test('default Docker Mock needs no shared settings file', () => {
  const overlay = here('docker-compose.shared-env.yml');
  const base = compose('-f', 'docker-compose.yml', 'config', '--format', 'json');
  const app = base.services['ai-policies-lab'];
  assert.equal(app.environment.STANDALONE_ENV, '', 'the app uses its normal optional-file default');
  assert.equal(app.volumes?.length || 0, 0, 'a fresh clone gets no bind requiring a missing owner file');
  assert.match(overlay, /source:\s*\$\{STANDALONE_ENV:-\$\{HOME\}\/Development\/\.env\}/, 'STANDALONE_ENV overrides the host source');
  assert.match(overlay, /target:\s*\/settings\/standalone\.env/);
  assert.match(overlay, /read_only:\s*true/, 'the opt-in settings bind is read-only');
  assert.match(overlay, /create_host_path:\s*false/, 'a missing settings file is never created as a host directory');
  const gateway = compose('-f', 'docker-compose.yml', '-f', 'docker-compose.shared-env.yml', 'config', '--format', 'json').services['ai-policies-lab'];
  assert.equal(gateway.environment.STANDALONE_ENV, '/settings/standalone.env');
  assert.match(gateway.volumes[0].source, /^\/(?:[^/]+\/)*aip-compose-empty-home-[^/]+\/Development\/\.env$/, 'host interpolation happens before the container path is set');
  assert.doesNotMatch(here('docker-compose.yml') + overlay, /APL_GW_(?:URL|APPS|KEY_)/, 'gateway keys are read from the file, not copied into container environment variables');
});

test('compose passes a usable SHELF_URL so the header Shelf button shows in Docker', () => {
  assert.match(here('docker-compose.yml'), /SHELF_URL:\s*\$\{SHELF_URL:-https:\/\/local\.ping-devops\.com:8443\/demo-shelf\}/);
});

test('docker-compose.yml allows the lab-proxy name for this lab by default, never the bare proxy name', () => {
  const compose = here('docker-compose.yml');
  assert.match(compose, /LAB_ALLOWED_HOSTS: \$\{LAB_ALLOWED_HOSTS:-ai-policies-lab\.local\.ping-devops\.com\}/);
  assert.doesNotMatch(compose, /LAB_ALLOWED_HOSTS:-(?:[^}]*,)?\s*local\.ping-devops\.com\s*[,}]/);
});
