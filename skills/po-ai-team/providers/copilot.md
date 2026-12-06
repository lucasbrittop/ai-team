# GitHub Copilot CLI (`copilot`)

Vendor: GitHub · Catalog source: `docs` (verified 2026-12-03) · Docs: https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli

## Install & login

Install GitHub Copilot CLI following https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli, then sign in with your GitHub account (`gh auth login` or the Copilot CLI login flow). Verify with `copilot --version`.

## Find it

- **Binaries:** `copilot.cmd`, `copilot.exe`, `copilot` (Windows); `copilot` (macOS/Linux).
- **Known paths:**
  - Windows: `%APPDATA%\npm\copilot.cmd`, `%LOCALAPPDATA%\Programs\copilot\copilot.exe`
  - macOS: `/opt/homebrew/bin/copilot`, `/usr/local/bin/copilot`
  - Linux: `~/.local/bin/copilot`, `/usr/local/bin/copilot`

## Run headless

- **Base flags:** `-p "<prompt>" --model <variant>`
- **Autonomous mode** (requires `autonomous_consent: true`): `--allow-all-tools`
- **Safe mode** (when `autonomous_consent: false`): `--assisted-approval`
- **Resume / delete conversations:** `--output-format json` emits JSONL with the session ID and `--resume <id>` resumes a previous job (`--resume-from`). Non-interactive CLI deletion is not supported (`delete_args: null`; `cleanup.mjs` reports `manual` — check https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli).

## Models

GitHub Copilot CLI has no list-models command in `tools.json` (`list_models_args: null`). Setup probes each catalog family with `probe.mjs` because available models depend on your Copilot subscription and organization policy.

Active catalog families (weakest to strongest):
- `gpt-6-luna` (`junior`): lightweight model for quick edits, boilerplate, and low-cost bulk tasks.
- `gpt-6-sol` (`mid`): balanced workhorse for everyday feature implementation and refactors.
- `claude-sonnet-5-5` (`senior`): Anthropic Sonnet on Copilot quota for tougher debugging and structured changes.
- `gpt-6-astra` (`principal`): top Copilot tier for architecture and hard bugs; uses more premium request quota.

## Quota & errors

- **Detected patterns (`tools.json`):**
  - Quota (`QUOTA`, exit `3`): `429`, `quota exceeded`, `rate limit exceeded`, `usage limit reached`, `premium request limit`, `allowance exceeded`, `too many requests`.
  - Billing (`BILLING`, exit `9`): `credit balance is too low`, `insufficient credit`, `payment required`, `402`.
  - No access (`NO_ACCESS`, exit `4`): `403`, `model not available`, `not enabled`, `organization policy`, `copilot subscription`, `not supported`.
  - Login (`ERROR`, exit `1`): `401`, `not authenticated`, `login required`, `gh auth`, `unauthorized`, `sign in`.

## Stalls

Use `watch.mjs` with the default `--stall-min 15`. Increase `--stall-min` or pass `--busy-file <path>` if a job runs silent builds or long test suites.

## When this tool is the PO

*Not yet tested as PO in v1.*

- **Skills folder:** Copy `skills/po-ai-team/` to `~/.copilot/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/` (global), or `.github/skills/po-ai-team/` / `.agents/skills/po-ai-team/` (project). Confirm current discovery paths at https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli.
- Trigger setup by asking to "configure my team", and mark `copilot:*` models with `po_quota: true` when they share your Copilot PO premium request allowance.
