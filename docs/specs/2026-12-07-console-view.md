# AI Policies Console data preparation

**Status:** preparation, blocked by unpublished shared ConsoleViews. **Owner:** curtismu7. **Tier:** 2.

## Goal

Retain the validated Agent + Evidence work in draft #55 while removing the lab's consumer view and consumer-only recording work. Supply actual run data for the shared ConsoleViews once the coordinator publishes and names its commit. Existing Details remains temporarily; no Console JSX or CSS is hand-built.

## Acceptance criteria

1. The three existing bounded named requests are grouped into Layers, Approval and Refusal. Free text cannot create a case or supply tool, route, token, argument or approval fields.
2. Each Mock/Real response exposes `console: { prompts, hops, tokens, trace }`. These come from the same selected result and trace as Details; no run substitutes a fabricated external event.
3. Mock's committed selections do not synthesize a token. Real's local mint hop alone carries the lab's explicitly mock-issued raw RS256 token, labelled MOCK; `console.tokens` carries its decoded header and claims. No upstream/client credential is exposed and client secrets remain write-only.
4. Details uses the shared AgentRunLayout, AgentColumn and EvidenceColumn with one selected conversation/run. Start over remains the established server Reset followed by clearing the local run.
5. ConsumerViews, the site and consumer-only recording wiring are gone. The pinned AgentColumn still requires its inert consumerView context; that canonical kit coupling cannot be repaired locally. This is separately disclosed, never edited away in the lab.
6. Hold safety, expiry and roles, distinct approvers, single-use approvals and explicit Evaluate retries are preserved. A named run never carries an approval reference or automatically retries.

## Unhappy paths

- Unknown or edited input receives the existing bounded guidance; no run request.
- A failed or late response is an error or discarded, never evidence for a new run.
- A named hold ends that request. On Start over the shared control uses the existing hold-deny guard; a failure does not clear. The global Reset clears server history before local evidence.
- No token in a Mock record means no Console tokens, not a new token.

## Out of scope

A lab-owned Console, shared-kit edits, live gateway or Slack calls, credentials, new Privilege objects, deployments, submodule pins and merging. Console view/default switching and rules 29.2–29.9 wait for the published component.

## Verification

Fail-first tests on a branch with the old consumer response and UI wiring; then generic run-data and Details integration tests. Isolated Mock and in-process Real only. Full local tests/build/doctor/pins/security gates and real Chromium evidence for the retained Details page precede commit/push. Independent review examines a saved exact diff.

Final preparation report must include `BLOCKED: kit, ConsoleViews not published` and the Real test count. The extra kit coupling is `BLOCKED: coordinated AgentColumn consumer-context removal needed for a consumer-file-free vendored kit`.
