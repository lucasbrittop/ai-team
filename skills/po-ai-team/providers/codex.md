# OpenAI Codex CLI (`codex`)

Vendor: OpenAI · Catalog source: `docs` (verified 2026-12-03) · Docs: https://developers.openai.com/codex/cli/

## Install & login

Install Codex CLI following https://developers.openai.com/codex/cli/, then authenticate with `codex login` (or your configured OpenAI credentials). Verify with `codex --version`.

## Find it

- **Binaries:** `codex.cmd`, `codex.exe`, `codex` (Windows); `codex` (macOS/Linux).
- **Known paths:**
  - Windows: `%APPDATA%\npm\codex.cmd` (npm `.cmd` shim — `spawn.mjs` handles it via `cmd.exe`)
  - macOS: `/opt/homebrew/bin/codex`, `/usr/local/bin/codex`
  - Linux: `~/.npm-global/bin/codex`, `/usr/local/bin/codex`

## Run headless

- **Base flags:** `exec --model <variant> "<prompt>"`
- **Autonomous mode** (requires `autonomous_consent: true`): `--dangerously-bypass-approvals-and-sandbox`
- **Safe mode** (when `autonomous_consent: false`): `--sandbox workspace-write`
- **Resume / delete conversations:** `codex exec --json` emits `thread_id` and `codex exec resume --model <variant> <id> "<prompt>"` resumes a previous job (`--resume-from`). Non-interactive deletion is not supported (`delete_args: null`; `cleanup.mjs` reports `manual` — delete interactively with `/delete` or check https://developers.openai.com/codex/cli/).

## Models

Codex CLI has no list-models subcommand in `tools.json` (`list_models_args: null`). Setup probes each catalog family using `probe.mjs` to confirm your plan has access.

Active catalog families (weakest to strongest):
- `gpt-6-luna` (`junior`): fast, economical tier for triage, repetitive edits, and simple scripts.
- `gpt-6.1-terra` (`mid`): balanced speed and capability for everyday features and UI tasks.
- `gpt-6.2-sol` (`senior`): strong daily agentic coding model for multi-file features and refactors.
- `gpt-6.2-astra` (`principal`): flagship model for deep multi-step reasoning, architecture, and the hardest bugs.

## Quota & errors

- **Detected patterns (`tools.json`):**
  - Quota (`QUOTA`, exit `3`): `429`, `rate_limit_exceeded`, `insufficient_quota`, `quota exceeded`, `rate limit exceeded`, `usage limit reached`, `too many requests`.
  - Billing (`BILLING`, exit `9`): `credit balance is too low`, `insufficient credit`, `payment required`, `402`.
  - No access (`NO_ACCESS`, exit `4`): `403`, `model_not_found`, `does not exist or you do not have access`, `not available on your plan`, `not supported for your account`.
  - Login (`ERROR`, exit `1`): `401`, `invalid_api_key`, `not logged in`, `codex login`, `authentication required`, `unauthorized`.

## Stalls

Default `--stall-min 15` works for standard `codex exec` jobs. If a long build or test command runs silently for more than 15 minutes, raise `--stall-min` or pass `--busy-file <path>`.

## When this tool is the PO

*Not yet tested as PO in v1.*

- **Skills folder:** Copy `skills/po-ai-team/` to `~/.codex/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/` (global), or `.agents/skills/po-ai-team/` (project). Confirm current discovery paths at https://developers.openai.com/codex/cli/.
- Trigger setup by asking to "configure my team", and mark `codex:*` models with `po_quota: true` in `team.json` if they share your Codex PO account quota.
