// A narrow adapter for the shared consumer agent. A case id chooses one existing preset; typed text never becomes
// a tool, route, argument or claim. Mock reads a committed table step. The Live path mints only this lab's own token,
// then uses actions.evaluate on the exact preset. There is no LLM and no automatic approval/retry.
import { enrichHop, validateHop } from './vendor-hop-detail/hopDetail.mjs';
import catalog from './vendor-hop-detail/hop-catalog.json' with { type: 'json' };
import { cleanFree } from './credentials.js';

export const CONSUMER_CASES = [
  { id: 'allowed', preset: 'allowed', mock: { scenario: 'four-layers', step: 5 },
    text: 'Read my booking', title: 'Check the details of my booking',
    prompt: 'Read my booking safely and explain every check.' },
  { id: 'hold', preset: 'hold', mock: { scenario: 'hold-and-retry', step: 0 },
    text: 'Request a rebooking with approval', title: 'Request a change that needs an approver',
    prompt: 'Request my rebooking. If it needs a person, show the reference and wait for approval.',
    followUp: 'Open Approvals to inspect the held call as a different approver; then explicitly retry with the same reference.' },
  { id: 'refused', preset: 'hard', mock: { scenario: 'hard-denial', step: 0 },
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

function enrich(raw, traceparent, n, real) {
  const known = Object.hasOwn(catalog.kinds, raw.kind);
  const h = enrichHop({ ...raw, kind: known ? raw.kind : 'policy-check', n, mock: !real, traceparent,
    ...(known ? {} : { title: raw.title || localTitle(raw.label), spec: LOCAL_SPEC }),
  }, catalog, {}, { tokens: real ? 'redact' : 'raw' });
  h.traceparent = [traceparent, h.traceparent];
  if (raw.title) h.title = raw.title;
  h.note = raw.note || 'Recorded by the lab: not an identity-provider, gateway or observability transcript.';
  const problems = validateHop(h, catalog, { tokens: real ? 'redact' : 'raw' });
  if (problems.length) throw new Error(`consumer hop is not demo-hop/1: ${problems.join('; ')}`);
  return h;
}
export const consumerCase = (id) => CONSUMER_CASES.find((c) => c.id === id) || null;
export const discovery = (_cast) => CONSUMER_CASES.map(({ id, text, title, prompt, followUp, preset, mock }) => ({
  id, text, title, prompt, ...(followUp ? { followUp } : {}), limits: { preset, source: `committed ${mock.scenario}, step ${mock.step + 1}` },
}));

// Every displayed layer comes from this exact engine result. No gateway, IdP, Slack or observability
// event is added. The token summary is already a decoded public teaching form, never a raw JWT.
function engineStages(result) {
  return (Array.isArray(result?.trace) ? result.trace : []).map((s) => ({
    kind: 'policy-check', label: `Lab engine — ${s.title}`, title: s.title,
    from: 'agent', to: s.verdict === 'hold' ? 'hitl' : 'authorize',
    verdict: s.verdict === 'pass' ? 'ok' : s.verdict === 'hold' ? 'held' : s.failedClosed ? 'error' : 'deny',
    note: `${cleanFree(s.reason || 'This layer was not reached.', 600)} Recorded by the lab: not an identity-provider, gateway or observability transcript.`,
    detail: { stage: s.stage, code: s.code, result: s.verdict },
  }));
}

export function consumerHops({ result, hops = [], traceparent, real = false }) {
  const withSummary = hops.map((h) => String(h.label).startsWith('policy decision point')
    ? { ...h, response: { ...h.response, body: { ...h.response?.body, ...(result?.tokenSummary ? { tokenSummary: result.tokenSummary } : {}) } } } : h);
  return [...withSummary, ...engineStages(result)].map((h, i) => enrich({
    ...h, kind: h.kind || 'lab-local', title: h.title || localTitle(h.label),
    from: h.from || 'agent', to: h.to || 'mcp',
  }, traceparent, i + 1, real));
}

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
export function liveConsumer({ id, workspace, cast, presets, runToken, runEvaluate }) {
  const c = consumerCase(id);
  const p = c && presets.get(c.preset);
  if (!p) return { error: 'preset_missing', detail: 'The named request is not available in this pack.', status: 422 };
  const mint = runToken({ ws: workspace, op: 'mint', params: { claims: p.claims } });
  if (!mint.outcome.ok) return { error: mint.outcome.code, detail: mint.outcome.detail, status: mint.status };
  const evaluated = runEvaluate({ ws: workspace, op: 'evaluate', params: { ...p.request, token: mint.outcome.result.labToken, explicitApprovalOnly: true } });
  if (!evaluated.outcome.ok) return { error: evaluated.outcome.code, detail: evaluated.outcome.detail, status: evaluated.status };
  const result = evaluated.outcome.result;
  const selection = enrich({ label: 'Browser chose the named consumer request', title: 'Local case selection', from: 'browser', to: 'agent', verdict: 'ok',
    request: { method: 'POST', url: '/api/consumer/run', body: { mode: 'live', case: id } }, response: { status: evaluated.status, body: { outcome: result.outcome } } }, evaluated.traceparent, 1, true);
  return {
    result, ...reply(result), mode: 'live', caseId: id, state: evaluated.state,
    traceparent: evaluated.traceparent, traceId: evaluated.traceId, hopsTruncated: evaluated.hopsTruncated,
    hops: [selection, ...consumerHops({ result, hops: [...mint.hops.slice(1), ...evaluated.hops.slice(1)], traceparent: evaluated.traceparent, real: true }).map((h, i) => ({ ...h, n: i + 2 }))],
  };
}

export function mockConsumer({ id, table, vertical }) {
  const c = consumerCase(id);
  const sc = c && table.verticals[vertical]?.scenarios.find((s) => s.id === c.mock.scenario);
  const step = sc?.steps[c.mock.step];
  if (!step?.result || step.op !== 'evaluate') return { error: 'recorded_case_missing', detail: 'That committed result is not available in this pack.', status: 404 };
  const result = step.result;
  const traceparent = `00-${result.id.replace(/[^a-f0-9]/g, '0').padEnd(32, '0')}-${result.id.replace(/[^a-f0-9]/g, '0').padEnd(16, '0')}-01`;
  const selection = enrich({ label: `Read the committed ${sc.title} result (step ${c.mock.step + 1})`, title: 'Local committed case selection', from: 'browser', to: 'agent', verdict: 'ok',
    request: { method: 'POST', url: '/api/consumer/run', body: { mode: 'mock', case: id } }, response: { status: result.http, body: { outcome: result.outcome } } }, traceparent, 1, false);
  return {
    result, ...reply(result), mode: 'mock', caseId: id, scenarioId: sc.id, state: sc.state, traceparent,
    hops: [selection, ...consumerHops({ result, traceparent }).map((h, i) => ({ ...h, n: i + 2 }))],
  };
}
