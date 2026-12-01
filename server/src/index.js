import { installNetguard } from './netguard.js';
import { startHttpServer, createApp } from './app.js';
import { allPassed, runChecks } from './doctor.js';
import { assertBindAllowed, bindHost, parseAllowedHosts, resolvePort } from './safety.js';
import { modeFrom } from './config.js';
import { applySharedSettings } from './settings.js';
import { readSlackConfig, slackValuesFrom, describeConfig } from './slackConfig.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

installNetguard(); // before anything else can open a socket

// The one shared settings file (rulebook): ~/Development/.env, or STANDALONE_ENV. Optional; only this lab's own key is taken; never printed.
applySharedSettings();
const allowedHosts = parseAllowedHosts(process.env); // the lab-proxy's names; before any server or timer starts
const port = resolvePort();

const checks = await runChecks();
if (!allPassed(checks)) {
  for (const c of checks.filter((x) => x.level === 'fail')) console.error(`[ai-policies-lab] refusing to start: ${c.id}: ${c.detail}`);
  process.exit(1);
}
const mode = modeFrom(process.env); // refuses anything but mock or live
const host = assertBindAllowed(bindHost(), process.env);
// The Slack approval channel: its four settings come ONLY from the process environment or the lab's own untracked `.env` (repo root, beside the compose file). Write-only: nothing
// below prints a value; only the state word (none / ready / invalid) is logged.
const slackConfig = readSlackConfig(slackValuesFrom(process.env, path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env')));
const { url } = await startHttpServer({ port, host, app: createApp({ allowedHosts, port, slackConfig, slackLog: (line) => console.log(`[ai-policies-lab] ${line}`) }) });
console.log(`[ai-policies-lab] slack approval channel: ${describeConfig(slackConfig).state === 'ready' ? 'tokens present (used in Real mode only)' : slackConfig.state === 'invalid' ? `off, ${slackConfig.code}` : 'not configured (the in-process stub is used in Real mode)'}`);
console.log(`[ai-policies-lab] simulated lab at ${url} (opens in ${mode} mode; loopback; Mock has no outbound network, Real adds only the optional Privilege gateway check and the optional Slack channel)`);
console.log(`[ai-policies-lab] health: ${url}api/health`);
