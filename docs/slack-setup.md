# Slack approvals: owner setup (about 10 minutes, once)

The lab has its own Slack approval channel. By default it is an in-process stub and needs none of this. These steps point it at **your own** Slack workspace so a held call is posted to a real channel and you click Approve or Deny in Slack. Nothing here is created for you: you do every step in Slack yourself, and no token is ever typed into a chat, a file in git or a test.

What stays true: the lab's own engine decides (role, no self-approval, sign-in level, single use, exact call, expiry); Slack is one more way for a person you have mapped to present "approve" or "deny". The lab makes only **outbound** calls, to `slack.com` and `*.slack.com`, and only in **Real** mode, and only when both tokens are present. There is no public URL, no inbound port and no request signing to set up (Socket Mode).

## 1. Create the app from the manifest
1. Open the Slack developer site, "Your Apps", **Create New App**, **From a manifest**, pick your workspace.
2. Paste the contents of `docs/slack-app-manifest.json` (JSON tab). It asks for the bot scopes `chat:write` and `im:write`, turns **Socket Mode** and **Interactivity** on, and names no URL of ours.
3. Create, then **Install to Workspace** and allow it.

## 2. Copy the two tokens (do not paste them anywhere but the `.env` in step 3)
- **Bot token** (`xoxb-...`): *OAuth & Permissions*, "Bot User OAuth Token".
- **App-level token** (`xapp-...`): *Basic Information*, "App-Level Tokens", **Generate Token and Scopes**, give it the scope `connections:write`. (This one cannot come from a manifest.)

## 3. Put them in the lab's own `.env`
Create `.env` **beside `docker-compose.yml`** in this repo (it is git-ignored and Docker-ignored; mode 600 is best). Only these four names are read:

```
SLACK_BOT_TOKEN=<the xoxb- token>
SLACK_APP_TOKEN=<the xapp- token>
SLACK_CHANNEL_ID=<the channel id, step 4>
SLACK_APPROVERS=<slack user id>=<slot>[:level],...
```

- The tokens and ids are **write-only**: no page or API ever shows them and the lab never logs them. A missing or malformed value turns the Slack channel **off** (the chip says `error: slack_config_invalid`); it never silently falls back to the stub.
- `SLACK_APPROVERS` maps a Slack user to a lab roster slot, so it works in every vertical pack: `user`, `user2` (the people calls act for), `approver`, `approver2`, `security`. After the slot you may declare the sign-in level you vouch for (1 password, 2 push approval, 3 hardware key; the lab's own scale). A Slack click counts as level 1 unless you declare more, and the default hold asks for level 2, so for the demo map yourself as `approver:2` (you are saying "my Slack sign-in is SSO with MFA"). Example: `U0123ABCD=approver:2,U0456EFGH=user:2` (the second person can then be shown being refused: `self_approval`).

## 4. Find the channel id and add the bot
- Open the channel in Slack, **View channel details**, scroll to the bottom: the id starts with `C`. (A DM target also works: put a user id starting with `U` there; the app then posts in its own DM with that person.)
- In that channel run `/invite @aip-lab-approvals` (or **Add apps**). A message to a channel the bot is not in fails with `slack_channel_error`.
- Your own Slack user id: your profile, **Copy member ID**.

## 5. Run it
```
HOST_PORT=7500 docker compose up --build -d      # reads .env beside the compose file
```
or `./scripts/run.sh` on the host (it reads the same `.env`). Then open the lab, switch to **Real**, and read the chip on the Approvals tab.

## Run-once checklist (nothing below has been verified against real Slack by the lab's authors)
1. Real mode, Approvals tab: the Slack chip goes `connecting`, then `connected`. If `error: ...`, the code says why (`slack_auth_failed`: a token; `slack_bad_ws_host` / `slack_ws_closed`: the websocket).
2. Evaluate the quick start **Hold**. A message with Approve and Deny appears in your channel. Is the text readable, with no stray formatting?
3. Click **Deny** or **Approve** as the mapped approver. The message is edited to say who decided, the lab page shows the approval, and the retry proceeds (Approve).
4. Click as someone **not** in `SLACK_APPROVERS` (ask a second person, or temporarily remove yourself): the lab page lists `user_not_mapped` and nothing changes.
5. Click twice quickly: one signature. Move the lab clock past the hold (+1 hour, then +15 minutes) and click a button that is still on screen: `expired`, and the message is edited to say expired.
6. Stop your network (or the Slack side) and evaluate a hold: the post fails with a named code on the page, the hold stays open.
7. Switch back to **Mock**: the websocket closes and a click in Slack does nothing.
Write down anything that differs from the above: it is the first real-Slack evidence the lab has.

## Where to save the tokens (Bitwarden, never chat)
Save both in Bitwarden now, so the lab can be re-run later:
- Item `Slack - ai-policies-LAB bot token (<your login>)`: user = your Slack login, password = the `xoxb-` token, note = the workspace name, "lives in the lab's `.env` (`SLACK_BOT_TOKEN`)".
- Item `Slack - ai-policies-LAB app-level token (<your login>)`: password = the `xapp-` token, note = "scope connections:write; lives in the lab's `.env` (`SLACK_APP_TOKEN`)".
Revoking: *OAuth & Permissions* (reinstall) rotates the bot token; *Basic Information*, App-Level Tokens, **Revoke** removes the app token. Deleting the app ends it all.

## What this is not
It is not how the Privilege console delivers to Slack (on our tenant that delivery never fired; see `AGENT-APPROVALS-DEMO.md` in AI-DEMO2). It is the lab's own channel on Slack's public Web API and Socket Mode. Ping push, Jira and ServiceNow stay simulated.
