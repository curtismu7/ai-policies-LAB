# Final UI conversion — 2026-12-05 (Tier 2)

## What and for whom
Convert AI Policies LAB for owners and presenters to the approved final shell without changing its policy engine, approval/Slack flows, diagrams, evidence or Mock/Real safety. Preserve the existing Evaluate, Policies, Approvals, Where it runs, Fail closed, Diagram and Talk track routes.

## Canonical boundary
- Vendor only from AI-DEMO-Standalone commit `da1b968c1eb3b4824cc2a685fb261a6a5669a052`, via `git show`, never shared `main` or its working tree.
- Apply only the two accessible-name lines from #913/commit `73f992b7` (`A−, smaller text` and `A+, larger text`) to the snapshot TopMenu. Do not import #865, #868, #874 or #887, or the later Shelf-fetch change.
- Keep the existing already-vendored diagram/evidence/privilege packages current with that snapshot. Do not add animation or Flow.
- `@xyflow/react@^12.12.0` already exists and is used by DiagramKit, so it remains. `motion` is not needed: neither the snapshot diagram package nor this lab imports it. A new server-only `@anthropic-ai/sdk` would be justified only by the shared Real chat dependency; its current npm release is maintained and Apache-2.0, but see the chat blocker below.
- The mandated snapshot predates `shared/chat-agent` (introduced 2026-12-05) and contains none of its files. Therefore shared rule-31 chat cannot be vendored without violating the stronger fixed-snapshot constraint. Chat is **not invented locally** and remains pending a newer owner-approved snapshot. Existing conversational UI and endpoints are unchanged.

## Acceptance criteria
1. The shell has brand, responsive Lab sections navigation, Mock/Real, vertical picker, Present, Help, View (theme and text size), and Shelf in canonical order. Below 600px a canonical Menu opens the shared sheet; focus, Escape, links and `aria-current` work.
2. The canonical mode modal, header and CSS are byte/pin verified except for the explicitly permitted #913 names. App CSS uses tokens, allowed breakpoints and no forbidden constructs.
3. All existing tests and behavior continue to pass: six Mock scenarios stay read-only, Live evaluation and approvals work, diagrams remain usable, Present and links remain functional. No Real/tenant calls are made during verification.
4. Regression tests for shell/menu behavior fail on `origin/main` and pass here. The full Node 26 gates, generated-content checks, canonical drift/CSS/pin/UI/security checks, production build and doctor are recorded.
5. An isolated production-bundle server is exercised in real Chromium in light/dark at 1600px and 375px with realistic data, keyboard/focus checks, axe and inspected screenshots.
6. An independent reviewer inspects the exact full committed diff. P0–P3 findings are fixed failing-first and reviewed again before the DRAFT PR is opened with evidence and fresh green CI.
7. Only this lab's row in the loose UI-standard status file is updated. No merge, deployment, Docker, submodule or shared-repository change.

## Unhappy paths
- Mode/vertical switches still refetch the correct workspace and retain the engine's refusal codes.
- Phone navigation closes without losing focus; the desktop navigation belt and page never horizontally scroll at 1600px, while narrower desktop widths can keyboard-scroll the belt to every link; long content and names wrap.
- Missing Shelf data never produces a broken link or an unhandled rejection.
- Mock remains read-only and makes zero outbound requests; no new Real/model endpoint is added.
- Missing dependencies/baseline reds and any unavailable Air runner are recorded rather than reported as application failures or hidden.

## Out of scope
Agent-run/Story conversion, Flow and Motion, hand-built rule-31 chat, new application behavior, tenant or Real calls, merges/deployments, shared/meta changes, and unrelated cleanup.
