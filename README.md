# AI Policies LAB

A simulation of Ping's "AI Policies: Scope and HITL" release claims: four layered scope checks read from a verified token, and a third outcome beside allow and block that holds a call for a person, with approvals that are single-use, bound to the exact call and never a bypass.

Tier: Demo
Repo: https://github.com/curtismu7/ai-policies-LAB

Third-party notice: `elkjs` 0.12.2 (`web/package.json`) supplies graph layout for the diagram. Its package declares `EPL-2.0 OR GPL-3.0-or-later`; the unmodified dependency and its [Eclipse Public License 2.0](docs/ELKJS-LICENSE.md) are included, and source is available from the [elkjs project](https://github.com/kieler/elkjs) and as `node_modules/elkjs` after `npm install`.
Catalog: D109

**Tier: Demo.** Source: the Ping ID4AI Workforce H2 2026 deck, slide 52 (with 35, 36 and 48), release 2026-11-02. **Every product claim is a Ping release claim, UNVERIFIED on our tenant.** Nothing here calls a real gateway, identity provider, chat tool, ticket system or tenant, and nothing leaves your machine.

## What is simulated

**Mock mode (default).** Everything runs offline in one process and is read-only. Six scripted scenarios (four layers one at a time; hold, sign, retry; a hard denial no approval can lift; a fixed period with two approvers; findings that cannot hold; fail closed) were run through the lab's own engine, and the tables the pages show are generated from that run (`server/src/mockTable.json`; a doctor check and a test fail if it drifts). Every write is refused with 409.

**Live mode (owner-run, still local).** The same engine evaluates your own calls. You **mint a real RS256 token** (a throwaway RSA key generated in memory when the server starts; the token is labelled mock-issued and is not a credential for anything), edit its claims, tamper with it, build a request, and read the decision trace: every layer's verdict in order, what stopped the call and why. You edit the policy (six rule layers, validated on save), approve as any person in a fake roster, and move a **lab clock** forward so token lifetime, approval expiry and periods can be seen. The Mock or Real modal the page opens with, and the mode chip, say which mode you are in. Live never leaves loopback and never touches a gateway or a tenant.

What it shows:

1. **Evaluate.** A request builder (route, tool, arguments as JSON text, headers, an approval reference, a simulated upstream reply, an optional lab fault) and the token editor, then the decision trace through the request step, token verification, **surface scope** (derived from the route, refused before any policy is consulted; the identity caps the key), **application policy** (and the claims the token must carry), **action scope** (read from the verified token, never from a header or an argument), **end-user scope** (the person behind the agent must resolve to a real user), the **attended and unattended questions** (deny is a hard denial; allow then deny is a hold), request inspection, the simulated call and reply inspection. The canonical hash of the call is shown and a hash calculator shows four spellings of one call agreeing and a different call differing.
2. **Policies.** The four layers plus the attended/unattended rules and the inspection rules, one JSON editor each. Save validates every rule and saves nothing if one is wrong: a rule naming a person who could never be identified, an unknown tool, scope, role or application, a wrong-typed condition, an approval nobody could ever sign, or an inspection rule that tries to hold is refused with the reason.
3. **Approvals.** The inbox, the **Slack approval channel** (below: an in-process stub by default, real Slack when the owner configures it) and the approvers' outbox (Ping push, Jira or ServiceNow: simulated rows, never sent), decide as any person with the authentication level they signed in with, and every refusal: self-approval, a missing role, too weak a sign-in, a duplicate signature (counts once), a decision that is already final, expiry. A replay attempt and a retry with changed arguments.
4. **Where it runs.** A hold can only happen before the call is made. Findings on the request refuse the call; findings on the reply withhold the result; neither can pause for a person.
5. **Fail closed.** An evaluation error denies, an argument of the wrong type denies, a tampered token denies, hostile arguments deny; a rule naming something that does not exist is refused on save. Fault injection makes any stage throw so you can watch it deny.
6. **Diagram.** ReactFlow, drawn from diagram-studio/1 data loaded by name: movable boxes, Simulate, speed, Reset (restores box positions). Two diagrams: one call through the layers, and where it can run.
7. **Talk track,** with a "Why it matters" entry (challenge, technical and business lines, marked as Ping claims). Also in `docs/talk-track.md`. Four vertical packs (airlines, finance, health, retail) change every name; the default is airlines (AirGuard Airlines, a fictional airline), and a saved config that names `finance`, `health` or `retail` keeps working.

### What is lab-invented

The deck gives claims; our own notes give measured behaviour on our tenant; the console swagger of 2026-10-31 (schema only) gives field names. Everything else here is the lab's own. Fields are tagged in the app as "deck claim", "console swagger name (schema only)", "lab reading", "lab-invented" or "measured (our note)". The Policies tab tags every editable field (the full table). The other tabs tag their own fields one by one: on Evaluate the claims, route, tool, arguments, headers, approval reference, reply, fault and every layer of the trace; on Approvals the roster, the authentication levels, the lab clock, each request's status and its requirements, and the outbox; on Where it runs each row of the table; on Fail closed each rule and the canonical form; on Diagram the boxes, the labels and the one deck claim. "measured (our note)" and "console swagger name" appear only in the table on Policies (nothing on the other tabs comes from them). The tags are the lab's own judgement, listed in `server/src/data.js` (`FIELD_SOURCES`) and `web/src/sources.js`:

- **Deck claims (slide 52):** the four layers and what each decides, the two questions, allow-then-deny as hold and a refused attended form as a hard denial, no held connection (reference, owning expiry, retry), single-use approvals bound to the exact call or a period with approvers, roles and a minimum authentication strength, the three delivery routes, the grant as an input, where it can run, fails closed on error and on a wrong type.
- **Lab reading.** The order of the layers after the surface check; deny-attended with allow-unattended read as a hard denial; the retry returning the same request while it is unsigned; and **the last line of the slide, which is cut off in the PDF**: a rule naming something that does not exist is refused when saved and is a denial if it ever reaches evaluation. That is a lab reading of a partly-cut-off deck line, not the deck's words.
- **Measured (our note), not the deck.** `AI-DEMO2/docs/privilege-agent-features.md` row 8 (transaction grants bound to the exact call versus capability grants for any call to the target until expiry, multiple approvers, an Archive tab) and `AI-DEMO2/privilege/AGENT-APPROVALS-DEMO.md` and `privilegeAiPoliciesDemo.js` (a hold is a Cedar forbid on the unattended action with an approval-count condition, a hard refusal is a forbid with no approval path, a PingFederate token's scope gates tools; Slack and Mattermost notifications never dispatched on our tenant). The lab's "call" and "period" bindings are its reading of them. The lab does not run Cedar: see `privilege-demo` for Cedar enforcement, and note that `agent-gateway-inspector` is adding the same slide-52 ideas. Neither is imported or touched.
- **Console swagger names (schema only):** `ApproverNotifications`, `Hitl`, `RetiredAt` on approvals and the `context.behaviour` name. A name proves a field exists, not how it behaves. The lab does not model them.
- **Lab-invented:** the rule formats of all six layers, the approval record and its states, the 1 to 3 authentication levels, the freeze-at-creation and re-check-at-use rules, the claim names (`surfaces`, `scope`, `end_user`, `department`), issuer, audience and key id, the route prefixes (`/llm/`, `/mcp/`, `/a2a/`), the three inspection finding kinds, the roster, the lab clock and **the canonical form of a call**. The deck says "a canonical hash of method + target + arguments"; the definition (sorted keys after NFC, number formats, refused inputs) is the lab's, written so one approval cannot cover a call it was not given for. `canon.js` states each rule and `canon.test.js` pins it.

### Known limits of the model

- Policy rules are first-match for holds (the first matching rule that says unattended deny supplies the approval requirements); every matching action rule and every matching end-user rule must pass (a test pins the second: one end-user rule that does not name the person is a denial).
- A call-bound approval is spent when the call is MADE: a refusal by request inspection keeps it; a withheld reply spends it. A period approval is counted, never spent, and covers any call to that tool by that person until it ends.
- Approval requirements are frozen when the request is created and re-checked when a retry would use the grant: a policy tightened in between needs a new approval; a loosened one still covers.
- A hold that could never complete (too few eligible people, the person the call acts for never counts) is refused instead of opened.
- Numbers in the arguments must be exact in a double: at most 15 significant digits with a fraction or exponent, and whole numbers up to 2^53 - 1. Arguments are at most 4096 characters, nesting 6, 40 keys per object, 50 items per array, 400 values, strings of 1000 characters; a call that breaks a limit is denied, never truncated. Credential-shaped text is masked by a lab-written heuristic that does not find every secret, so do not type a real one.
- A token is at most 4096 characters and lives 1 to 1440 lab minutes; a policy layer holds at most 30 rules; a workspace keeps at most 200 approvals, 500 audit entries and 300 outbox entries (a full workspace refuses new work, an approval decision included, with 409 `workspace_full` before anything changes, so the audit trail never passes 500 entries: Reset to start again); the clock moves forward only, 1 to 10080 minutes per move; one answer shows at most 40 hops.
- State is per `X-Workspace` id. **At the cap nothing is ever evicted:** the lab holds at most 500 workspaces; a NEW id at the cap is refused with HTTP 503 `workspaces_full` (fixed JSON), existing workspaces keep working and keep all their state, a Reset of your own workspace frees its slot, and a workspace untouched for an hour expires and frees one too. Flooding the lab with new ids can therefore refuse newcomers but cannot wipe anyone (a test creates ids in parallel). An id that looks like a credential is refused, never echoed.
- **Inspection reads everything the call carries.** Request inspection reads every string value, every number (as the digits it prints as) and every argument KEY at any depth (at most 500 values are walked); reply inspection reads the WHOLE reply, and only the stored and shown copy is cut to 400 characters. A reply longer than 200000 characters (the scan limit; over HTTP the 32 KB body limit applies first) is withheld and marked failed-closed instead of being half read. The three finding kinds stay a deliberately tiny stand-in: a card number is found by length and the Luhn check, so digits glued to a card (`12 4111 1111 1111 1111`) can still hide one.
- One person, one voice: a signer can neither sign a request twice nor deny what they signed (409 `duplicate_approver`); a different approver can still deny.
- Routes: a known `/api` route called with the wrong method answers 405 with `Allow`; an unknown one is 404. A path with a file extension (or a dot-segment, or broken percent-encoding) that is not a real file is a fixed JSON 404 and never the page; the single-page app answers only for paths that can be pages.
- The lab has no sign-in: you choose who acts and which authentication level they signed with, so you can try the wrong person.
- **LAB READING, not the deck's order:** a held call that request inspection would refuse on every retry is never opened (`inspection_would_refuse`: no approval, no outbox row). It is the same idea as refusing an unfillable hold: a flow that can never complete is refused now. The deck puts inspection after the hold; the lab does not open an approval nobody can usefully sign.
- An approval request stores the argument NAMES and the call hash, never the values (the hash is over the real arguments, which are not kept).
- Keys sent twice inside an arguments OBJECT of an HTTP request body are resolved last-wins by the JSON body parser before the lab sees them (a duplicate cannot be seen after that). Send the arguments as text (`argumentsText`, which the Evaluate tab does) and duplicate keys are refused.
- A lab fault injected into the token stage answers 403, not 401: the fault stands for an evaluation error inside the stage, not for a token that failed to verify.
- The Mock drift test regenerates the table from the same Engine; a second test replays every scripted step through the real Live HTTP API in all four verticals and compares the results with the table.
- **Masking is a heuristic, with stated limits.** One masker for everything: the shared masker 1.4.0 (`server/src/shared/mask.js`, copied unchanged from shared-masker commit 9bc664a; `server/src/mask.js` and `server/src/credentials.js` are the lab's thin adapters). It reads free text, claim values, argument values and every answer through the same views: invisible and format characters, controls, look-alike letters, HTML, percent and backslash encodings, white space inside a keyword (`pass<TAB>word`, `pass<U+1680>word`, `pass<U+2028>word`) and line breaks. It finds assignments (`password: x`, `login: bob / x`, `password - x`, `my password is x`, `Bearer<TAB>x`), URL passwords, tokens, JWTs, key blocks and long opaque runs, and it masks object KEYS as well as values (`{"password hunter2xyz": ...}` loses the key text), reading a key by its words (`password`, `token`, `api_key`, `userPassword`, look-alikes, numbering). A mark names its rule, for example `[masked:assignment]`. Text is masked as typed and BEFORE it is cut. `cleanFree` then makes each control or bidi-control character one space and collapses white space; it deletes nothing, because deleting the characters between the letters of a value the masker did not find would make that value readable. Text that was only encoded is shown as typed, not decoded. The canonical form of a call is parsed and its DATA is masked, then written again. The lab's own mock-issued token (at `result.labToken` of the mint answer, as a JWT) and the 64-hex call hash, 32-hex trace id and `traceparent` the lab writes are left alone ONLY when the value has exactly that shape, so a visitor who types a key named `hash` gets no free pass. The lab's own story, diagrams, `/api/info` and Mock tables are masked as prose (credential-word key names are not read there, so `"authLevels": {"1": "password"}` is not a pair); every answer that carries anything a visitor typed is masked with keys read.
  **Not masked (pinned with literal outputs in `server/test/masker-adoption.test.js`):** a passphrase of plain words (`passphrase: correct horse battery` is left; unquoted, only the first word is masked, quoted the whole phrase is), a bare random key of 31 characters or fewer with no keyword before it (32 and more are `[masked:opaque]`), a long hex run with no digit, a `ghp_` token with fewer than 16 characters after the prefix, `password hunter_xyz` (an underscore is not a symbol), `session: Ab1x23`, a lowercase dictionary word after a bare keyword (`password hunter`), a short random password with no keyword (`p@ssw0rd`), and a keyword glued to its value (`passwordhunter2xyz`). The lab's own masker used to mask the first six of these, so this adoption is a loss there and a gain on the leaks listed above (a keyword broken by U+1680, TAB or U+2028; `login: bob / x`; `password - x`; `Bearer<TAB>x`; `password<TAB>x`; secret object keys; the false positive `the token is accepted`).
  **False positives you will see:** a 32-character or longer id with a digit (`payments-report-2026-q4-final-v2`) reads as `[masked:opaque]` (a rule id of that shape is refused at save), `Session: Q3-review2` is masked as a cookie, a workspace id that STARTS with a credential word and a hyphen (`password-reset`, `token-abc`) is refused as credential-looking (`w-password-reset` is fine), and a claim named like a weak credential word (`pin`, `session`, `sid`, `auth`, `login`, `code`, `key`) is refused. Measured on the shared corpora run through the lab's adapter: 3754 leak probes (338 structured), none survives; 1926 ordinary strings (109 structured), none changes. Do not type a real secret.
- **HTTP edge.** A Content-Type charset other than utf-8 is a 415 `unsupported_charset` with a fixed body (nothing typed is answered or logged). A known route called with another method is a 405 with `Allow`, read from ONE route table in `app.js` (`API_ROUTES`); an unknown path is the fixed JSON 404. A credential-looking workspace id (`isCredentialId`: `pw-`, `token-`, `sk-` prefixes, 24 or more hex characters, anything the masker flags) is a 400 `bad_workspace` before a workspace slot exists and is never echoed. The page shell answers only GET or HEAD for a page address (`isPageAddress`) from a client that accepts `text/html`; a missing asset, map, icon or dotfile is the JSON 404. The last handler sends 400, 413, 415 or 500 with a fixed code and never the error message. Every JSON answer, including these, passes the response mask on values and keys.

## Run from a clone

Prerequisites: Node 26 or newer. Docker only if you use the Docker form. Mock mode works with no setup at all: no tenant, no credentials, no settings file.

```
git clone https://github.com/curtismu7/ai-policies-LAB.git
cd ai-policies-LAB
npm ci
npm run build
npm start
```

Open http://localhost:7500/. Or in one step: `./scripts/run.sh` (installs and builds if needed, runs the doctor, starts).

Default Docker Mock mounts no settings file. For the optional Real gateway check, put `APL_GW_URL`, `APL_GW_APPS` and an `APL_GW_KEY_<NAME>` in the owner-managed shared settings file (`${HOME}/Development/.env`, or the host path in `STANDALONE_ENV`), then use the overlay: `docker compose -f docker-compose.yml -f docker-compose.shared-env.yml up --build -d`. It mounts that file read-only at `/settings/standalone.env` and sets the container's own `STANDALONE_ENV` there. Compose refuses a missing file; it never creates or writes one. Review the configuration before recreating a container, and do not restart the running demo just to develop against it. No gateway key is copied into the image or container environment.

## Settings file

All standalone apps read one settings file, `~/Development/.env`, which must be mode 600. `STANDALONE_ENV` overrides its path. This lab needs none of it. It parses the file (`util.parseEnv`) and takes exactly one optional key; no other key from the file ever enters the server's environment:

- `AIP_LAB_MODE` (optional): `mock` (default) or `live`, the mode the page opens in. The header toggle switches per visit. A bare `MODE` in the shared file is ignored, because it may belong to another app.

The shared file holds no `PORT`: the lab keeps its port default in code. Admin or worker credentials never belong in that file, and this lab uses none. It holds no credential for any real system. The doctor reports whether the file exists and its mode, and never prints a value.

## Ports, and what to do if the port is taken

```
Ports: ai-policies-LAB listens on 7500 (set with PORT, default 7500).
Port range for this app: 7500-7549.

If the port is taken:
1. Find what is using it:
   lsof -iTCP:7500 -sTCP:LISTEN -n -P
2. If it is an old copy of this app, stop that process: kill <PID>.
3. If it is something else, stop it, or start this app on another port:
   PORT=<other port> npm start
4. Do not use 8080, 5173, 3000, 4000, 4400, 4510, 4600-4601, 18080, 19080 or 19090.
```

Other variables: `VITE_PORT` (Vite dev server, default 7501, `npm run dev -w web`), `HOST_PORT` (Docker host port, default 7500). Keep all of them inside 7500-7549.

## Mock and live modes

The header has a **Mock / Live** toggle on every page, and the Mock or Real modal the page opens with and the mode chip show the same mode. Mock reads tables generated from the engine (six scripted scenarios per vertical; a scenario picker on the Evaluate tab) and is read-only: every write control is off and the API answers 409. Live drives this workspace's engine (one per vertical): it mints tokens, evaluates your calls, keeps the approvals, outbox, audit trail and lab clock, and lets you edit the policy.

## Health, doctor and reset

```
npm run doctor   # 22 checks, including one real mint-hold-approve-retry cycle through the HTTP API; PORT=7509 npm run doctor to use a spare port
npm run reset    # clears the default workspace (approvals, outbox, audit trail, clock, edited policy); the UI Reset also restores the diagram
```

`GET /api/health` returns `demo-health/1`. **Status codes are honest, and the browser logs them.** An evaluation answers 200 (allow), 401 (a token that does not verify) or 403 (deny, hold, or a withheld result) and the body's `result.outcome` says which; a refused write (self-approval, a missing role, a rule refused on save) is its own 4xx (403, 404, 409, 422). A browser writes every 4xx to its console as an error message: that is expected here, because the refusals are the point of the demo. The workspace id comes in `X-Workspace`; every hop carries a W3C `traceparent`, and every write answers with the raw hops. Presenter mode: press `P` (Esc leaves); the Mock or Real modal is a one-time dialog per mode per browser session, and while it is open it takes every key, so close it first ("Got it" or Escape). `npm run mock-table`, `npm run talk-track` and `npm run content-pack` regenerate the generated files. See `docs/safety.md`.

## Run observability (rule 27)

Under the Evaluate, Policies, Approvals, Where it runs and Fail closed tabs, **What each layer logged for this run** shows what a run left behind, with an origin tag on every row and "not logged" where nothing was recorded. It is the family's shared panel (`web/src/run-observability/`, vendored byte for byte with a sha256 pin that `scripts/run-observability.pin.test.mjs` checks; the collector is `server/src/runObservability.js`). It is an **excerpt**: addresses, ids, emails and credential-shaped text are masked, and a token, an argument, an agent key or a gateway address is never part of a row. The panel follows the toggle: it never shows a record made in the other mode.

| Layer | Mock: the recorded scenario (`simulated`) | Real: the page's gateway check (`response`) |
|---|---|---|
| Person | the person behind the agent, as information: the `end_user` claim of the token the lab minted (a name on the roster, or nobody), and an approver's name, typed on the page. The lab has no sign-in | not logged: no person signs in, the call is made with an agent access key |
| Agent | the lab checking a token it minted itself, as information (verifying a credential is not a policy decision). There is no OBO exchange and no act claim | not logged: the caller is an agent access key, and the gateway's log of it is not read |
| Authorize | not logged: this lab does not call PingOne Authorize | not logged |
| Privilege | the lab's own policy engine, not PingOne Privilege (Ping release claims, UNVERIFIED on our tenant): each layer a call reached (surface, application, action, end user, attended and unattended, request inspection, reply inspection) as allowed or refused; a hold is **information**; the lab's own stops (a value of the wrong type, a layer that throws, a withheld reply, a policy edit its validator will not save) are **blocked**; an approver's answer is allowed, refused or information | not logged: Privilege's policy log is not read, and the lab's own engine stays in the lab in Real too |
| Agent gateway | the lab's simulated gateway. A credential that does not verify is its own **refused** row (HTTP 401); a call it cannot read, or the simulated call failing closed, is **blocked**; its answer to every other call restates the layer that decided, so it is **information** | what the lab received from the gateway: `tools/list` (allowed when it returns tools, refused on 401 or 403) and one probe for a tool nothing grants (refused on 401, 403, a JSON-RPC error or `isError`; allowed if the gateway lets it through). Another status, or an answer that cannot be read as a tool result, is information |
| Resource server | not logged: this lab has no tool server, so the simulated call and its reply have no row | not logged: the tool behind the gateway wrote no log the lab can read |

- **A count is rows, not calls.** One evaluation is several rows (the credential check, the person, each layer it reached, the gateway's answer), and every Mock row names its scripted step. Each layer that passes is its own `allowed` row because the lab models each as a separate policy layer; a layer after the one that said no was never reached and has no row.
- **Time is when the lab recorded it.** Mock rows carry the **lab clock** of the recorded scenario (it starts at 2026-11-02 09:00 UTC and moves only when a scenario moves it), so the steps of one scenario can share a time; their order is kept. Real rows carry the wall-clock time of each gateway reply (when the call started plus how long it took, never the moment the helper had also closed its session). Nothing is given an invented spacing.
- **Where a run leaves logs.** The container's stdout. In Live, each decision the engine makes is one line, written when the action ran: `<iso> ai-policies-lab decision step=<step> layer=<layer> actor=<name> result=<passed|stopped|unclear|no-reply> cause=<cause> [ev=<evaluation>] [approval=<ref>] labtime=<lab clock> run=<id>`. In Real, each answer from the gateway is one line with the same shape (no `labtime`); a call that got no reply is `result=no-reply` and has no row, because a row is an answer the gateway gave; the record names that call in the gateway layer's note, so the line and the record agree. An action refused before any layer ran (a body the lab does not take, a full workspace) is one line with `run=-` and no row. A line never holds a token, an argument, an agent key or a gateway address, and uses none of the words the family's log matchers read. Mock reads recorded tables: nothing runs, so it writes no line. The audit trail itself lives in memory and is gone on a restart or Reset.
- **Where the logs can stream.** The family log collector (`shared/ping-log-collector`) does not list this container today, so nothing ships these lines until its source list names it; the SIEM time would then be Docker's wall-clock time for the line, and the lab clock stays inside the line as `labtime`. Privilege's own records of the agent key (its gateway log, its SIEM index, the console Activity Logs) are not read by this lab.
- **Not logged today, and why.** PingOne Authorize has no container log (and this lab does not call it); the PingFederate `audit.log` is not shipped; the gateway's refusal and block line shapes are unconfirmed; the PingOne audit reader does not exist. Real therefore shows only what the lab received, as `response` rows, never as `logged`.
- **What the panel leaves out.** Minting a token (a refused mint too), moving the clock, a policy edit that was saved or reset, and the simulated call itself are not decisions about a call and have no row or line (a policy edit the validator refuses does). The engine's own decisions are never in a Real record: in Real they are the "What Privilege did" panel (simulated) and the stdout lines.
- **Reset.** Reset clears the lab's engine and leaves the gateway check record alone: the check is not part of the engine. Mock is a recorded table, so a Live action never changes it.
- **Not verified.** Nothing here was run against a real gateway: Real was exercised only against an in-process fake. The reading of each reply (401 and 403, a JSON-RPC error, `isError`, another status) is the lab's own. The shared gateway client does not say which of its requests (the opening handshake or the call itself) got a status or a JSON-RPC error, so such a row says "while the lab was opening or making" the call and does not name a step. A failure carrying exactly the client's "unreachable" or "timed out" words is read as no connection and shown as no reply; a gateway refusal that used those exact words could, in rare cases, be read this way. It is never shown as allowed.
- **Settings.** None. This lab reads no logs, so it has no `RUN_OBS_*` variable, vendors the core only, and the compose file never mounts the Docker socket (a test pins all three).

## Slack approval channel

The lab's own approver channel (the deck says requests reach approvers as a Slack DM; it does not say how, and on our tenant the console's own Slack delivery never fired, so this is **not** a claim about how Privilege does it). A hold whose rule channel is `slack` is posted with **Approve** and **Deny** buttons; a click from a person the lab has mapped to an approver is handed to the same engine that decides everything else (role, no self-approval, sign-in level, single use, bound to the exact call, expiry, a hard denial is never lifted).

| Mode | What happens |
|---|---|
| Mock | Nothing is posted: Mock is read-only tables. The chip says so. |
| Real, no Slack settings (default) | An **in-process stub** of the two Slack surfaces the lab uses (`chat.postMessage` and a Socket Mode interactive payload). The Approvals tab shows the message and a "click as" picker (a stranger, the requester, an approver ...). Zero outbound calls. |
| Real, both tokens in the lab's own `.env` | **Real Slack**, owner-run: `chat.postMessage` over https to ONE channel (or user), the click over an outbound Socket Mode websocket (`apps.connections.open`; no public URL, no inbound port). Only `slack.com` and `*.slack.com` are reachable, and only now. Setup: [docs/slack-setup.md](docs/slack-setup.md), app manifest: [docs/slack-app-manifest.json](docs/slack-app-manifest.json). |
| Real, a half-set or malformed setting | The channel is **off** (`slack_config_invalid`); it does not fall back to the stub. |

Settings (the lab's own untracked `.env` beside `docker-compose.yml`, or the environment; never the shared `~/Development/.env`): `SLACK_BOT_TOKEN`, `SLACK_APP_TOKEN`, `SLACK_CHANNEL_ID`, `SLACK_APPROVERS` (`U0123ABCD=approver:2,...`: a Slack user id, a roster slot, and the sign-in level the owner declares for that person; a Slack click is level 1 unless declared). **Write-only**: no API returns them, nothing logs them, the page never shows them, and a bad value is a code (`slack_config_invalid`), never echoed.

A click fails closed with a named code, changes nothing and shows on the page: `user_not_mapped`, `unknown_action`, `stale_payload` (another channel, message, or a reset lab), `already_decided`, `expired` (the message is edited to say so), `self_approval`, `role_missing`, `auth_too_weak`. A double click is idempotent. A Slack failure on the post is its own code (`slack_unreachable`, `slack_timeout`, `slack_auth_failed`, `slack_rate_limited`, `slack_channel_error`, `slack_scope_missing`, `slack_not_connected` ...): the hold stays open, nothing can be approved from Slack, and evaluating the same call again retries the post. The message is Slack `plain_text` built from the lab's own names (no argument names or values, no mrkdwn, no mentions), masked and bounded.

**Verified, and not.** Verified here: the whole flow against the stub (`server/test/slack-stub.test.js`) and against a fake Slack on `127.0.0.1` with a real HTTP and WebSocket exchange (`server/test/slack-real-fake.test.js`), the netguard rules and the secrecy of the settings. **Not verified: anything against the real Slack service** (the message as the Slack client renders it, real Socket Mode, real error codes) until the owner runs the checklist in `docs/slack-setup.md`.

## Docker (optional)

```
HOST_PORT=7500 docker compose up --build -d
```

The container publishes to 127.0.0.1 only (a test pins it), runs as a non-root user with a read-only file system and no capabilities. Use OrbStack, not Docker Desktop. `AIP_LAB_MODE=live` opens the page in Live mode.

## Tests

```
npm test    # server (node --test), web (vitest, drives the UI against the real server), scripts
```

The shared checks are run by hand, because the scripts are not shipped into this repo's CI: `bash <AI-DEMO-Standalone>/scripts/check-drift.sh .`, `bash <AI-DEMO-Standalone>/scripts/check-css.sh .` and `node <demo-kit-base>/scripts/conformance.mjs . --new`.

On Node 26: 747 tests (388 server, 325 web, 34 scripts; before the Slack channel it was 699: 348, 317, 34); the web count includes the vendored run-observability panel's own tests. On the MacBook Air, two tests that read the dotfile `.env.example` fail, because the air-test archive drops dotfiles: that is environmental, not a defect in the branch.

## Troubleshooting

- **The page says "Could not load the lab".** The server is not running, or it is on another port. Start it (`npm start`) and check `PORT`.
- **Port is taken.** See "Ports, and what to do if the port is taken" above.
- **`npm start` refuses to start.** Run `npm run doctor`; the first failing line says why (Node older than 26, a port outside 7500-7549, a drifting mock table).
- **A button is greyed out.** Mock is read-only. Switch to Live in the header.
- **A call is denied and I do not know why.** Read the decision trace: the first non-pass layer names the stage, the code and the reason; every layer after it says it was not reached.
- **The mock table is out of date after an engine change.** Run `npm run mock-table`; the doctor and a test tell you when it drifts.

## Ownership

- Owner: the Ping demo family owner (Demo tier).
- License: MIT (see `LICENSE`).
- Found a problem? Open an issue on the repo.

## Known equivalent mutants

Mutation testing of this lab leaves a few changes that cannot be told from the original by any input, so no test can kill them: `>=` against `>` where an approval grant ends inside `grantProblem` (the sweep that runs first already marks it expired at that instant); the end-user-only or requester-only half of the self-approval check (the requester is the end user whenever one exists, and an agent identity is never a person); and dropping the issuer or audience check in token verification (only the lab's own key signs, and it always sets both). The deliberate 4xx answers (403 holds and denials, 401 bad tokens, 409 and 422 refusals, 405) are logged by the browser as console messages: those are the only console errors.

Mutation testing (a hand-run list, not part of CI): 75 changes to the masking, control-character, route, inspection, cap, signer, limit and web code were applied one at a time before the shared masker was adopted; 69 were caught by the tests and the 6 that survived are equivalent changes (the five above and a no-op edit of a route regex that Express never reaches). That regex list no longer exists. After the adoption, 15 changes to the adapter wiring and the HTTP edge were applied one at a time, and all 15 were caught: response mask removed, 415 gate removed, the `isCredentialId` check removed, one 405 table entry removed, `Allow` dropped, `isPageAddress` widened to everything, `hash` opaque whatever its shape, `labToken` opaque at any path, `cleanFree` deleting instead of making controls inert, the canonical form matched as text instead of data, every answer masked as prose, `scrub` leaving keys alone, `isCredentialKey` always false, prose masking on the live state, and the error handler echoing the message (the first run of this list let two survive, `every answer as prose` and `prose on the live state`; a test was added and both are killed).

## Not done

No SE k8s build (deferred by the owner, 2026-10-31). Every product claim stays UNVERIFIED until it is measured on a tenant that has the release. Cedar is not evaluated; the Intent, Purpose and Behaviour signals, AIGuard content inspection and Privilege's own notification delivery (Ping push, Jira, ServiceNow; and Slack as Privilege would do it) are not modelled; the lab's own Slack channel is built but not yet run against real Slack (the lab's three finding kinds are a deliberately tiny stand-in).

---

## Real mode: through the PingOne Privilege gateway

Real mode here is one live call through the SE PingOne Privilege gateway
(the SE Privilege gateway host, in the shared settings file) with an agent access key from the shared settings
file (`~/Development/.env`, or the file `STANDALONE_ENV` names).

**Privilege objects this lab uses:**

| Object | Value |
|---|---|
| Gateway | the SE Privilege gateway (host in the shared settings file) |
| Agentic App | `aggregate-limited` — client path `/aggregate-limited/mcp` |
| Caller | agent access key `APL_GW_KEY_LAB_AGENT` (write-only, never shown) |
| Backend | `aggregate` = the gateway's MCP aggregate over `opensearch` (9 tools) + `banking-mcp` (33 tools); `aggregate-limited` = the same members with a tool filter |

**What runs in Real:** the **Privilege gateway check** (`POST /api/gateway-check`, card on the
page) — one live `tools/list` through the gateway with the key, then one `tools/call` probe of a
tool no policy grants, so you see the gateway's own refusal shape. The gateway's words come
back unaltered (keys scrubbed). Settings keys: `APL_GW_URL`, `APL_GW_APPS`,
`APL_GW_KEY_<NAME>` (optional `APL_GW_VERSION`).
