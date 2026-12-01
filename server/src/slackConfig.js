// The Slack settings: four values, read ONLY from the lab's own untracked `.env` (beside the compose file) or the process environment, never from the shared
// ~/Development/.env. Write-only: nothing here is ever returned by an API, logged, put in an error message or shown. A bad value is a named code and is never echoed.
//
//   SLACK_BOT_TOKEN   xoxb-...   posts and edits the approval message (scope chat:write)
//   SLACK_APP_TOKEN   xapp-...   opens the Socket Mode websocket (scope connections:write); sent only to apps.connections.open
//   SLACK_CHANNEL_ID  C... | G... | D... | U...   ONE channel (or one user, for a DM) that gets the approval messages
//   SLACK_APPROVERS   U0123ABCD=approver:2,U0456EFGH=approver2   Slack user id = lab roster slot [: the sign-in level the owner declares for that person]
//
// Neither token present: the lab uses its in-process stub (nothing leaves the machine). Both present and well-formed: real Slack, in Real mode only. One of them, or a
// malformed value: `slack_config_invalid`, the Slack channel is off (it does NOT fall back to the stub, so a half-configured real setup never looks like a working one).
import fs from 'node:fs';
import { parseEnv } from 'node:util';

export const SLACK_KEYS = ['SLACK_BOT_TOKEN', 'SLACK_APP_TOKEN', 'SLACK_CHANNEL_ID', 'SLACK_APPROVERS'];
// The roster slot a Slack user stands for. Each resolves to a person in every vertical (cast.js): the engine then applies its own rules (role, self-approval, level).
export const SLOTS = { user: 'castUser', user2: 'castUser2', approver: 'castApprover', approver2: 'castApprover2', security: 'castSecurity' };
export const MAX_APPROVERS = 20;

const BOT = /^xoxb-[A-Za-z0-9-]{8,200}$/;
const APP = /^xapp-[A-Za-z0-9-]{8,300}$/;
const CHANNEL = /^[CGDUW][A-Z0-9]{6,14}$/;
const SLACK_USER = /^[UW][A-Z0-9]{6,14}$/;

// Only the four Slack keys of the lab's own .env file; anything else in it is ignored and never enters the environment.
export function readLabEnvFile(file) {
  try {
    const parsed = parseEnv(fs.readFileSync(file, 'utf8'));
    return Object.fromEntries(SLACK_KEYS.filter((k) => typeof parsed[k] === 'string' && parsed[k].trim() !== '').map((k) => [k, parsed[k].trim()]));
  } catch { return {}; } // no file, or not readable: no Slack settings
}

// "U0123ABCD=approver:2,U0456EFGH=security" -> Map(slackId -> { slot, level }); or an error code (never the text).
export function parseApprovers(text) {
  const map = new Map();
  if (text === undefined || text === '') return { ok: true, map };
  const parts = String(text).split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length > MAX_APPROVERS) return { ok: false, code: 'too_many_approvers' };
  for (const part of parts) {
    const m = /^([A-Z0-9]+)=([a-z0-9]+)(?::([123]))?$/.exec(part);
    if (!m || !SLACK_USER.test(m[1]) || !Object.hasOwn(SLOTS, m[2])) return { ok: false, code: 'bad_approver_entry' };
    if (map.has(m[1])) return { ok: false, code: 'duplicate_slack_user' };
    map.set(m[1], { slot: m[2], level: m[3] ? Number(m[3]) : 1 });
  }
  return { ok: true, map };
}

// -> { state: 'none' } | { state: 'invalid', code } | { state: 'ready', botToken, appToken, channel, approvers }
export function readSlackConfig(values = {}) {
  const v = (k) => (typeof values[k] === 'string' ? values[k].trim() : '');
  const bot = v('SLACK_BOT_TOKEN'); const app = v('SLACK_APP_TOKEN');
  if (!bot && !app) return { state: 'none' };
  if (!bot || !app) return { state: 'invalid', code: 'slack_config_invalid', why: 'both tokens are needed' };
  if (!BOT.test(bot)) return { state: 'invalid', code: 'slack_config_invalid', why: 'the bot token is not xoxb- shaped' };
  if (!APP.test(app)) return { state: 'invalid', code: 'slack_config_invalid', why: 'the app-level token is not xapp- shaped' };
  const channel = v('SLACK_CHANNEL_ID');
  if (!CHANNEL.test(channel)) return { state: 'invalid', code: 'slack_config_invalid', why: 'SLACK_CHANNEL_ID is missing or not a Slack id' };
  const approvers = parseApprovers(values.SLACK_APPROVERS);
  if (!approvers.ok) return { state: 'invalid', code: 'slack_config_invalid', why: `SLACK_APPROVERS: ${approvers.code}` };
  return { state: 'ready', botToken: bot, appToken: app, channel, approvers: approvers.map };
}

// The settings from the process environment overlaid on the lab's own .env file (the environment wins, as compose passes it in).
export function slackValuesFrom(env = process.env, file) {
  const fromFile = file ? readLabEnvFile(file) : {};
  return Object.fromEntries(SLACK_KEYS.map((k) => [k, typeof env[k] === 'string' && env[k] !== '' ? env[k] : fromFile[k]]).filter(([, x]) => x !== undefined));
}

// A config that is safe to hand to anything that logs or serialises: no token, no id, only words and counts.
export const describeConfig = (c) => ({ state: c.state, ...(c.code ? { code: c.code, why: c.why } : {}), ...(c.state === 'ready' ? { mapped: c.approvers.size } : {}) });
