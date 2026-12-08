# AI Policies consumer-first agent and decision UI

**Status:** draft, owner requested conversion 2026-12-07  **Owner:** curtismu7  **Tier:** 2

## Goal

Open on an AirGuard Airlines site with one shared consumer agent, driving the existing AI Policies engine. Show details opens Agent + Evidence on the same conversation and run. Preserve the lab's evaluation, policy, approval, Slack and gateway contracts. Base the change on draft PR #52's `final-ui/convert`; its pending owner visual review remains separate.

## Acceptance criteria

1. `ConsumerViews` from merged AI-DEMO-Standalone `main` renders site, corner agent, full chat and Agent + Evidence with one `AgentColumn`, one header and no repeated run request on view changes.
2. Three workforce-assistant prompts from the lab's scenario contract produce an allowed, held-for-approver and refused outcome through the existing action API. Typed/custom requests stay bounded and cannot bypass the existing engine.
3. Details uses `AgentRunLayout` + `EvidenceColumn` with Sequence, Movie reel, Topology, Tokens and Flow. Every displayed hop comes from the selected evaluation result; no invented gateway, Slack or observability events appear. A real gateway check's exact answer/run is shown only after that check runs.
4. A hold displays the action, reason and expiry. Only the existing Approvals flow can decide it, with the recorded approver/auth-level checks. Approval is explicit, single-use and does not automatically retry a held action. Slack behavior and source labels stay intact. Mock Story acknowledges presentation of the committed hold and releases only its composer lock; the recorded Beat stays visible and no approval or retry is written. Live uses the engine's approval state and forward-only lab clock; no wall-clock countdown can declare a hold lapsed.
5. Evaluate, Policies, Approvals, Where it runs, Fail closed, Diagram and Talk track remain reachable after the agent view, including existing LastAction and RunObs behavior.
6. Mock reload restores only the permitted text chat and rebuilds only an eligible last Mock run. Real restores no run and issues no API write. Start over refuses a live hold through the established decision endpoint before clearing.
7. Real/stub tests cover allowed, held, refused and the real gateway-check UI; default Docker Mock starts without settings, and the explicit Docker overlay passes the documented shared settings file read-only with `STANDALONE_ENV` so `POST /api/gateway-check` can use it. No existing live service is changed by development.
8. Story is data-driven, starts only when mode is known, and Play for me never decides a Real hold. Recording support follows the current shared standard where it applies; no Real recording is created or committed.
9. Full tests, build, doctor, UI/pin/security checks, failing-first coverage and Mock/stub-Real browser proof at desktop/mobile, light/dark pass. Independent review examines the actual diff.

## Unhappy paths

- No evaluation yet, unreadable result, unknown prompt, gateway not configured or upstream failure: useful fixed error, no fabricated hops.
- Held approval denied, expired, already decided, wrong approver or insufficient auth level: preserve engine result and never replay.
- View switching/reload during or after a hold never repeats evaluation; a failed deny leaves the hold intact.
- Long or markup-like messages render inert; narrow/mobile layouts have no horizontal page overflow.
- Slack stays stubbed unless owner-run; recipient-visible delivery is not claimed.

## Review follow-up

- Default Docker Mock has no settings bind or settings-path override: an empty-home Compose resolution test protects clone-without-settings startup. The existing owner-managed shared file is mounted read-only, with `create_host_path: false`, only through `docker-compose -f docker-compose.yml -f docker-compose.shared-env.yml up --build -d`. No real file or container is used by that test.
- The lab-to-kit view-switch handoff currently uses the kit's `extra-view-switch` testid; pin that contract on each kit re-vendor rather than editing the kit locally.

## Out of scope

No LLM/model integration; no new or renamed Privilege object; no Slack integration or delivery implementation; no live calls in development; no tenant mutation or transfer; no real recording; no container restart, deployment, submodule pin, merge or changes to other labs.

## Protected / must not break

Existing engine, token verification, scope checks, masking, fail-closed behavior, canonical hashing, holds, approval auth/expiry/single-use semantics, Slack channel contract, Mock read-only behavior, netguard, gateway trace provenance, exact-run observability and all product-claim qualifiers.

## Verification plan

Run focused regression tests first, then the full `npm test`, build, doctor, conformance, kit/UI/pin, audit, gitleaks and forbidden-strings gates. Exercise every site/full/details state in a real browser at 1600 and 375 px, both themes; inspect network, console and screenshots. Real tests use only in-process gateway/Slack stubs. The owner verifies the live door after approving recreation of the settings-fixed container. Leave the final diff unmerged for independent review and owner action.
