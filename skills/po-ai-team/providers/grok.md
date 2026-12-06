# Grok Build CLI (`grok`)

Vendor: xAI · Catalog source: `docs` (verified 2026-12-03) · Docs: https://docs.x.ai/docs/cli

## Install & login

Install Grok Build CLI following https://docs.x.ai/docs/cli, then sign in with `grok login` (or configure your xAI credentials). Verify with `grok --version`.

## Find it

- **Binaries:** `grok.exe`, `grok.cmd`, `grok` (Windows); `grok` (macOS/Linux).
- **Known paths:**
  - Windows: `%USERPROFILE%\.grok\bin\grok.exe`, `%LOCALAPPDATA%\grok\bin\grok.exe`
  - macOS / Linux: `~/.grok/bin/grok`, `~/.local/bin/grok`

## Run headless

- **Base flags:** `-p "<prompt>" -m <variant>`
- **Autonomous mode** (requires `autonomous_consent: true`): `--always-approve`
- **Safe mode:** `null` (not available). If `autonomous_consent` is `false` in `team.json`, `dispatch.mjs` exits `7` ("tool not usable without autonomous consent"). Only keep `grok` in the active dev team if the user explicitly consents during setup.
- **Resume / delete conversations:** `--output-format json` prints `sessionId`, `--resume <id>` resumes a previous job (`--resume-from`), and `cleanup.mjs` deletes recorded IDs with `grok sessions delete <id>` (docs: https://docs.x.ai/docs/cli).

## Models

List models with `grok models` (first column holds the model ID). Always verify access with `probe.mjs` during setup — listing does not guarantee plan access.

Active catalog families (weakest to strongest):
- `grok-build-0.1` (`mid`): dedicated agentic coding model tuned for multi-file terminal edits and debugging.
- `grok-4.6` (`senior`): strong long-horizon reasoning and instruction following for tough software tasks.
- `grok-4.7` (`principal`): xAI flagship coding and reasoning model for critical problems and self-correction.

## Quota & errors

- **Detected patterns (`tools.json`):**
  - Quota (`QUOTA`, exit `3`): `429`, `quota exceeded`, `rate limit exceeded`, `usage limit reached`, `too many requests`, `credit limit`.
  - Billing (`BILLING`, exit `9`): `credit balance is too low`, `insufficient credit`, `payment required`, `402`.
  - No access (`NO_ACCESS`, exit `4`): `403`, `model not found`, `not available`, `permission denied`, `upgrade your plan`.
  - Login (`ERROR`, exit `1`): `401`, `not logged in`, `grok login`, `unauthorized`, `invalid api key`, `authentication required`.

## Stalls

Use `watch.mjs` with the default `--stall-min 15`. Raise `--stall-min` or pass `--busy-file <path>` for jobs that run silent builds or long test suites.

## When this tool is the PO

*Not yet tested as PO in v1.*

- **Skills folder:** Copy `skills/po-ai-team/` to `~/.grok/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/` (global), or `.grok/skills/po-ai-team/` / `.agents/skills/po-ai-team/` (project). Confirm current discovery paths at https://docs.x.ai/docs/cli.
- Trigger setup by asking to "configure my team", and mark `grok:*` models with `po_quota: true` when they share the PO account quota.
