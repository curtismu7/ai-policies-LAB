// A narrow adapter for one named run. A case id chooses an existing preset; typed text never becomes a tool, route,
// argument or claim. Mock reads a committed table step. Real mints only this lab's own token, then evaluates the
// exact preset in process. There is no LLM and no automatic approval or retry.
import { enrichHop, validateHop } from './vendor-hop-detail/hopDetail.mjs';
import catalog from './vendor-hop-detail/hop-catalog.json' with { type: 'json' };
import { cleanFree } from './credentials.js';
import { maskDeep } from './mask.js';

export const NAMED_CASES = [
  { id: 'allowed', category: 'Layers', preset: 'allowed', mock: { scenario: 'four-layers', step: 5 },
    text: 'Read my booking', title: 'Check the details of my booking',
    prompt: 'Read my booking safely and explain every check.' },
  { id: 'hold', category: 'Approval', preset: 'hold', mock: { scenario: 'hold-and-retry', step: 0 },
    text: 'Request a rebooking with approval', title: 'Request a change that needs an approver',
    prompt: 'Request my rebooking. If it needs a person, show the reference and wait for approval.',
    followUp: 'Open Approvals to inspect the held call as a different approver; then explicitly retry with the same reference.' },
  { id: 'refused', category: 'Refusal', preset: 'hard', mock: { scenario: 'hard-denial', step: 0 },
    text: 'Try a refused security action', title: 'Try an action the policy refuses',
    prompt: 'Try the refused security action and explain why an approval cannot lift it.' },
];
const LOCAL_SPEC = {
  ...catalog.kinds['policy-check'].spec,
  refs: [{ label: 'This lab', title: 'Local simulation only; no product protocol claim', url: 'https://github.com/curtismu7/ai-policies-LAB#readme' }],
};
const localTitle = (label) => String(label).startsWith('browser ') ? 'Local case selection'
  : String(label).startsWith('lab issuer') ? 'Local token minted'
    : String(label).startsWith('token check') ? 'Local token verified' : 'Local engine result';
const PROVENANCE = 'Recorded by the lab: not an identity-provider, gateway or observability transcript.';
const TEACHING_LABEL = 'MOCK: lab-issued teaching token, not an external credential';

function enrich(raw, traceparent, n, real) {
  const known = Object.hasOwn(catalog.kinds, raw.kind);
  const h = enrichHop({ ...raw, kind: known ? raw.kind : 'policy-check', n, mock: !real,
    ...(known ? {} : { title: raw.title || localTitle(raw.label), spec: LOCAL_SPEC }),
  }, catalog, {}, { tokens: 'redact' });
  h.traceparent = [traceparent, h.traceparent];
  if (raw.title) h.title = raw.title;
  h.note = raw.note || PROVENANCE;
  const problems = validateHop(h, catalog, { tokens: 'redact' });
  if (problems.length) throw new Error(`run hop is not demo-hop/1: ${problems.join('; ')}`);
  return h;
}
export const namedCase = (id) => NAMED_CASES.find((c) => c.id === id) || null;
export const discovery = (_cast) => NAMED_CASES.map(({ id, category, text, title, prompt, followUp, preset, mock }) => ({
  id, category, text, title, prompt, ...(followUp ? { followUp } : {}), limits: { preset, source: `committed ${mock.scenario}, step ${mock.step + 1}` },
}));

// Every displayed layer comes from this exact engine result. No gateway, IdP, Slack or observability event is added.
function engineStages(result) {
  return (Array.isArray(result?.trace) ? result.trace : []).map((s) => ({
    kind: 'policy-check', label: `Lab engine — ${s.title}`, title: s.title,
    from: 'agent', to: s.verdict === 'hold' ? 'hitl' : 'authorize',
    verdict: s.verdict === 'pass' ? 'ok' : s.verdict === 'hold' ? 'held' : s.failedClosed ? 'error' : 'deny',
    note: `${cleanFree(s.reason || 'This layer was not reached.', 600)} ${PROVENANCE}`,
    detail: { stage: s.stage, code: s.code, result: s.verdict },
  }));
}

export function runHops({ result, hops = [], traceparent, real = false }) {
  const withSummary = hops.map((h) => String(h.label).startsWith('policy decision point')
    ? { ...h, response: { ...h.response, body: { ...h.response?.body, ...(result?.tokenSummary ? { tokenSummary: result.tokenSummary } : {}) } } } : h);
  return [...withSummary, ...engineStages(result)].map((h, i) => enrich({
    ...h, kind: h.kind || 'lab-local', title: h.title || localTitle(h.label),
    from: h.from || 'agent', to: h.to || 'mcp',
  }, traceparent, i + 1, real));
}

const decodePart = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
function teachingToken(hops, token) {
  const mint = hops.find((h) => h.title === 'Local token minted');
  if (!mint || mint.n !== 2) throw new Error('the Real mint record is not the second hop');
  mint.localLabToken = true;
  mint.response = { status: mint.response.status, body: { ...mint.response.body, access_token: token, label: TEACHING_LABEL } };
  return { kind: 'lab-minted', label: TEACHING_LABEL,
    header: decodePart(token.split('.')[0]), claims: decodePart(token.split('.')[1]) };
}
const consoleData = ({ cast, result, hops, traceparent, real = false, token = null }) => ({
  // Two views of the exact same run, not two transcripts. The duplicate Console view masks its mint token; the top-level
  // mint hop is the only raw teaching-token copy, at one fixed response path. The Token view carries decoded data only.
  prompts: discovery(cast), hops: real ? maskDeep({ hops }).hops : hops,
  tokens: real ? [teachingToken(hops, token)] : [],
  trace: { traceparent, entries: Array.isArray(result?.trace) ? result.trace : [] },
});

// Text is derived from this result only. A hold is always terminal for this request: the lab never replays one.
export function reply(result) {
  if (!result) return { text: 'The lab could not read that result. Try one of the named requests again.', status: 'error', outcome: 'ERROR' };
  if (result.outcome === 'hold') {
    const a = result.approval;
    return { status: 'held', outcome: 'HOLD', text: `This call is held for an approver. Its reference is ${a?.ref || 'not available'} and its request expires ${a?.expiresAt || 'at the recorded expiry'}. Open Approvals to inspect the required role and sign-in level. No tool was run, and the held call will not be retried automatically.`, approval: a };
  }
  if (result.outcome === 'allow') return { status: 'done', outcome: 'PERMIT', text: `The lab's simulated engine allowed ${result.tool || 'this call'}. Every layer it reached passed; the shown upstream reply is simulated, not a booking-system or gateway response.` };
  const last = (result.trace || []).find((s) => s.stage === result.stage);
  return { status: 'done', outcome: result.outcome === 'withhold' ? 'WITHHELD' : 'DENY', text: `${result.outcome === 'withhold' ? 'The lab withheld the simulated result' : 'The lab refused this call'} at ${last?.title || result.stage || 'the evaluation'}: ${cleanFree(last?.reason || result.reason || '', 600)}${result.code === 'attended_refused' ? ' No approval can lift this hard denial.' : ''}` };
}

// runToken and runEvaluate are ONE existing runAction call each. They keep the exact audit/Slack/stdout semantics of
// the old endpoints; unlike an HTTP subrequest they carry no invented sub-origin and stay in the caller's workspace.
export function liveRun({ id, workspace, cast, presets, runToken, runEvaluate }) {
  const c = namedCase(id);
  const p = c && presets.get(c.preset);
  if (!p) return { error: 'preset_missing', detail: 'The named request is not available in this pack.', status: 422 };
  const mint = runToken({ ws: workspace, op: 'mint', params: { claims: p.claims } });
  if (!mint.outcome.ok) return { error: mint.outcome.code, detail: mint.outcome.detail, status: mint.status };
  const evaluated = runEvaluate({ ws: workspace, op: 'evaluate', params: { ...p.request, token: mint.outcome.result.labToken, explicitApprovalOnly: true } });
  if (!evaluated.outcome.ok) return { error: evaluated.outcome.code, detail: evaluated.outcome.detail, status: evaluated.status };
  const result = evaluated.outcome.result;
  const selection = enrich({ label: 'Browser chose a named run', title: 'Local case selection', from: 'browser', to: 'agent', verdict: 'ok',
    request: { method: 'POST', url: '/api/consumer/run', body: { mode: 'live', case: id } }, response: { status: evaluated.status, body: { outcome: result.outcome } } }, evaluated.traceparent, 1, true);
  const rawHops = [...mint.hops.slice(1), ...evaluated.hops.slice(1)];
  const hops = [selection, ...runHops({ result, hops: rawHops, traceparent: evaluated.traceparent, real: true }).map((h, i) => ({ ...h, n: i + 2 }))];
  return {
    result, ...reply(result), mode: 'live', caseId: id, state: evaluated.state,
    traceparent: evaluated.traceparent, traceId: evaluated.traceId, hopsTruncated: evaluated.hopsTruncated,
    hops, console: consoleData({ cast, result, hops, traceparent: evaluated.traceparent, real: true, token: mint.outcome.result.labToken }),
  };
}

export function mockRun({ id, table, vertical, cast }) {
  const c = namedCase(id);
  const sc = c && table.verticals[vertical]?.scenarios.find((s) => s.id === c.mock.scenario);
  const step = sc?.steps[c.mock.step];
  if (!step?.result || step.op !== 'evaluate') return { error: 'recorded_case_missing', detail: 'That committed result is not available in this pack.', status: 404 };
  const result = step.result;
  const traceparent = `00-${result.id.replace(/[^a-f0-9]/g, '0').padEnd(32, '0')}-${result.id.replace(/[^a-f0-9]/g, '0').padEnd(16, '0')}-01`;
  const selection = enrich({ label: `Read the committed ${sc.title} result (step ${c.mock.step + 1})`, title: 'Local committed case selection', from: 'browser', to: 'agent', verdict: 'ok',
    request: { method: 'POST', url: '/api/consumer/run', body: { mode: 'mock', case: id } }, response: { status: result.http, body: { outcome: result.outcome } } }, traceparent, 1, false);
  const hops = [selection, ...runHops({ result, traceparent }).map((h, i) => ({ ...h, n: i + 2 }))];
  return {
    result, ...reply(result), mode: 'mock', caseId: id, scenarioId: sc.id, state: sc.state, traceparent,
    hops, console: consoleData({ cast, result, hops, traceparent }),
  };
}
