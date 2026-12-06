# Cursor CLI (`cursor`)

Vendor: Cursor · Catalog source: `docs` (verified 2026-12-03) · Docs: https://docs.cursor.com/cli/overview

## Install & login

Install Cursor CLI following https://docs.cursor.com/cli/overview, then authenticate with `agent login`. Verify with `agent --version`.

## Find it

- **Binaries:** `agent.cmd`, `agent.exe`, `agent` (Windows); `agent`, `cursor-agent` (macOS/Linux).
- **Known paths:**
  - Windows: `%LOCALAPPDATA%\cursor-agent\agent.cmd`, `%USERPROFILE%\.local\bin\agent.exe`
  - macOS / Linux: `~/.local/bin/agent`, `/usr/local/bin/agent`

## Run headless

- **Base flags:** `-p "<prompt>" --model <variant>`
- **Autonomous mode** (requires `autonomous_consent: true`): `--force --trust`
- **Safe mode:** `null` (not available). If `autonomous_consent` is `false` in `team.json`, `dispatch.mjs` exits `7` ("tool not usable without autonomous consent"). Only include `cursor` in active dev duty when the user explicitly consents during setup.
- **Resume / delete conversations:** `--output-format json` prints `sessionId` and `--resume <id>` resumes a previous job (`--resume-from`). Non-interactive CLI deletion is not supported (`delete_args: null`; `cleanup.mjs` reports `manual` — delete via interactive `agent ls` or check https://docs.cursor.com/cli/overview).

## Models

List candidate models with `agent --list-models` (first column holds the model ID). Always probe each candidate family with `probe.mjs` during setup — listing is not proof of plan access.

Active catalog families (weakest to strongest):
- `auto` (`junior`): Cursor's automatic router for routine tasks while conserving fast requests.
- `composer-1` (`mid`): Cursor's fast first-party coding model for multi-file edits and feature iterations.
- `claude-sonnet-5-5` (`senior`): strong third-party coding model on Cursor plans for tricky refactors and debugging.
- `claude-opus-5-5` (`principal`): top frontier model inside Cursor for critical architecture and hard escalations.

## Quota & errors

- **Detected patterns (`tools.json`):**
  - Quota (`QUOTA`, exit `3`): `429`, `quota exceeded`, `rate limit exceeded`, `usage limit reached`, `too many requests`, `fast requests`.
  - Billing (`BILLING`, exit `9`): `credit balance is too low`, `insufficient credit`, `payment required`, `402`.
  - No access (`NO_ACCESS`, exit `4`): `403`, `model not available`, `upgrade your plan`, `not enabled`, `permission denied`.
  - Login (`ERROR`, exit `1`): `401`, `not logged in`, `agent login`, `authentication required`, `unauthorized`.

## Stalls

Use `watch.mjs` with the default `--stall-min 15`. Increase `--stall-min` or pass `--busy-file <path>` when a job runs silent builds or long test suites.

## When this tool is the PO

*Not yet tested as PO in v1.*

- **Skills folder:** Copy `skills/po-ai-team/` to `~/.cursor/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/` (global), or `.cursor/skills/po-ai-team/` / `.agents/skills/po-ai-team/` (project). Confirm current discovery paths at https://docs.cursor.com/cli/overview.
- Trigger setup by asking to "configure my team", and mark `cursor:*` models with `po_quota: true` when they share your Cursor PO request quota.
