# Final UI conversion: ai-policies-LAB

Date: 2026-12-05
Standard: `docs/specs/2026-11-29-final-ui-standard.md` at `da1b968c1eb3b4824cc2a685fb261a6a5669a052`
Tier: 2
Classification: agent run **none** · business story **yes** · Story **no** · take/e2e **no**
State at commit: implementation and local verification complete; independent exact-diff review found one P2 and two P3 findings, addressed below; final review and PR/CI pending.

## Definition of done

- [x] **2 — Palette and shared packages.** The actual managed production/test files compare byte-for-byte with `git show da1b968c…`: **23/23 match**, with the sole exception of the owner-approved #913 TopMenu accessible-name lines (`A−, smaller text`; `A+, larger text`). All canonical pins validate against that content. CI compares the stylesheet against the same immutable commit. No shared working-tree files, #865, #868, #874 or #887 changes were imported. The stylesheet's historical-version/pin check passes; the pre-conversion local UI-standard script reports it as an older allowed shared copy until this record exists. The latest mutable-shared `check-drift.sh` therefore reports expected stylesheet drift, not an unsourced edit. The snapshot includes the optional diagram animation/controls, but this lab retains its existing no-animation DiagramKit integration. The incompatible canonical `diagramKit.test.js`, which imports another application's `agent-run/TopologyView.jsx`, is not vendored; the retained canonical/component tests cover the actual integration.
- [x] **3 — Header.** Canonical TopMenu owns the seven-section children navigation, compact sheet, Present, Talk track, View and Reset. `useShelfUrl` reuses the existing Shelf request; `check-shelf-link.mjs` reports **OK ai-policies-LAB**. Shelf precedes Help; compact navigation closes and restores focus. The compact sheet owns its own theme/text controls, so only one menu control is visible at each width. Desktop shows all seven destinations without navigation overflow at 1600px, uses icon-labelled tools at narrower widths, and keeps any remaining narrow navigation keyboard-scrollable. No second header row at 1600px.
- [x] **4 — Mode modal.** Canonical ModeModal retains honest Mock and local-engine Live descriptions; the real gateway, tenant and Slack are not called during conversion verification. Mock is read-only. The completed Live-to-Mock switch no longer performs a stale-closure reload; the mode effect owns loading the new workspace.
- [x] **5 — Agent run.** **N/A:** this is a seven-section, two-mode policy evaluator, not an Agent-run application. Flow remains absent. Shared rule-31 chat is **parked**, not invented locally: the mandated snapshot predates `shared/chat-agent` and contains no shared chat contract to vendor.
- [x] **6 — Story overlay.** **N/A:** the existing vertical packs provide business-story data, but the app has no Story overlay and this UI-only conversion does not introduce one.
- [x] **7 — Existing content and claims.** No tenant, Privilege object, product claim, or naming-convention object was created or changed. Existing illustrative names and UNVERIFIED claims remain intact.
- [x] **8 — Airline default.** The default stays AirGuard Airlines. Server test, doctor and production-browser evidence cover this default.
- [x] **9 — Take/e2e.** **N/A:** this application has no take/e2e harness to update. Instead the isolated local production server was exercised with the temporary external Chromium harness; `verify-live.mjs` covers the local-engine hold, eligible sign-in (`priya.nair`, level 2), allowed retry, consumed single-use grant and Reset with the in-process Slack stub.
- [x] **10 — Existing app documentation and generated content.** Existing README, CLAUDE.md, content-pack and shelf entry remain applicable, so no unrelated edits were made. `build-talk-track.mjs`, `build-mock-table.mjs` and `build-content-pack.mjs` completed with no generated-content drift. `content-pack.json` validates and the repo tests pin catalog D109.
- [x] **11 — Test and static-check results.** Node `v26.8.2`. Initial final gate: **388 server tests, 344 web tests across 19 files, 34 script tests passed**; the review-fix gate has **36 script tests**; production build and `PORT=7506 npm run doctor` (**22 checks**) passed. Subsequent header/menu regression checks pass. Production Chromium's four light/dark cells and interactions pass with **0 axe violations**, no horizontal page overflow, no favicon 404 and no unexpected console errors; the sole expected HTTP error is the local simulated gateway **409**. Conformance: **0 failures, 2 existing advisory warnings** (k8s and MODE). UI-pattern pages: **9 analyzed with advisory T5/S1 findings itemized below**; the earlier "9 clean" wording was incorrect. Current canonical `check-ui-patterns` also reports the selected immutable stylesheet's V1 mismatch with mutable shared `main` when no UI_PATTERN_BASE_SHA is set. Default pre-wave-5 T5/S1 gates pass without opting into enforcement; V1 is exact snapshot mismatch, not later drift. No-AI-attribution: **0 tracked hits**. CSS allowed the pinned older shared sheet; canonical package-token literal findings are advisory. An italic declaration in the snapshot RunObservability package is normalized in app-owned CSS without changing the canonical package or pin. Air offload was unavailable because its hostname did not resolve, so heavy checks ran locally with that fallback.
- [x] **12 — Browser.** Production Chromium at **1600×950 and 375×950**, each light and dark; 1100px header capture; long canonical decision/evidence input; empty approvals; menu focus restoration and Escape; desktop keyboard destination traversal; canonical-beta no-violation scans; diagram Simulate/Pause/Reset; Present and Help; Reset; approvals; consumed grant. Refreshed desktop, phone, diagram, approval and consumed-grant captures were visually inspected. No Real/tenant request was made.
- [ ] **Independent review.** **PENDING at commit.** A read-only independent reviewer will receive the exact committed `origin/main…HEAD` diff, not this summary. Any P0–P3 finding will be corrected failing-first before a DRAFT PR and fresh required CI. Publication results will be recorded in the PR body and UI-standard row, not claimed in advance here.

## Advisory T5/S1 findings — complete itemization

The frozen pre-wave-5 baseline treats these as advisory. Raw declarations are retained; app-owned end-of-sheet overrides normalize the rendered result without changing canonical bytes.

- **T5 — `web/src/components/VerifyMark.css:24,58,64`:** `.verify__badge` 0.8rem (12.8px); `.verify__note` 0.8rem (12.8px); `.verify__local` 0.7rem (11.2px). App override `.shell-bar .verify__badge, .shell-bar .verify__note, .shell-bar .verify__local` = 0.8125rem (13px).
- **T5 — `web/src/app.css:69,83,104,186,187,189`:** `.chip`, `.step-num`, `.tag`, `.check__word`, `.check__code`, `.check__more` = 12px / `font` shorthand 12px. Same-named app-owned normalization at the end of `app.css` = 0.8125rem (13px).
- **T5 — `web/src/run-observability/run-observability.css:57,73,84`:** `.ro-time`, `.ro-value`, `.ro-open` = 0.75rem (12px). App override `.shell-bar ~ .page .ro *, .shell-bar ~ .page .obs > .ro-muted` = max(1em, 0.8125rem), with intentional 22px `.ro h2` and 18px `.ro-lead` retained.
- **S1 — `web/src/app.css:117,118,119,124`:** `.tbl td[data-state=ok|warn|none|bad]` 4px left border. App override `.tbl td[data-state]` = 1px left border.
- **S1 — `web/src/run-observability/run-observability.css:30,62`:** `.ro-lane` and `.ro-row` 6px left border. App override `.shell-bar ~ .page .ro-lane, .shell-bar ~ .page .ro-row > td` = 1px left border. Checked computed style across Evaluate, Policies, Approvals, Where it runs and Fail closed; Diagram and Talk intentionally do not render RunObservability.
- **Canonical italic:** `run-observability.css:86 .ro-chain-missing` remains italic in raw source and is the sole enforced `check-css.sh` failure. The app-wide RunObservability override normalizes `font-style`; canonical bytes and its pin remain identical.

## Review corrections

- **P2:** compact industry picker was hidden by `.shell-bar .top-menu .hide-sm`; that broad container rule is removed and smaller-width direct-row hiding explicitly restores `.top-menu__ctl.hide-sm`. Picker changes are now verified at 1100px and 375px.
- **P3:** canonical `.shell-bar .hide-sm` also hid the mark nested in the compact sheet. Only `.sheet > .shell-bar__nav > .shell-verification` is restored as inline-flex; it is visible and >=13px at both widths.
- **P3:** `top-menu.css.sha256` was stale after re-vendor. Updated to the actual snapshot bytes and added `scripts/top-menu-pin.test.mjs`, which checks both pin files, their current-file hashes and the known snapshot CSS hash.

## Parked

- Shared rule-31 chat waits for a newer owner-approved canonical snapshot containing the complete shared chat-agent contract. No SDK, new dependency or lab-local replacement was added.

## Blocked

- No unresolved implementation blocker. Mutable-reference drift tools cannot recognize either this older mandated snapshot or its two-line #913 TopMenu exception; their reports are explained above and direct immutable comparisons are authoritative for this conversion.

## Expected red / observed baseline

- The newly added desktop navigation-overflow assertion failed before the header fix and passed after it. Additional real-browser geometry at 600–1600px caught and corrected intermediate-width page overflow. An exploratory compact Menu/View overlap test was removed after real-browser inspection proved the two buttons never coexist; its artificial jsdom geometry was not retained as evidence.
- The prior completed Live-to-Mock regression failed before the App state-loading correction and passes afterward. Existing Live gateway-check 409 and policy-hold 403 responses during local workflow walks are asserted application decisions, not hidden test failures.
- No merge, deployment, tenant call or Real external integration is part of this conversion.
