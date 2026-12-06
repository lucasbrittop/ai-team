# Claude Code (`claude`)

Vendor: Anthropic · Catalog source: `docs` (verified 2026-12-03) · Docs: https://docs.anthropic.com/en/docs/claude-code/cli-reference

## Install & login

Install Claude Code following https://docs.anthropic.com/en/docs/claude-code/cli-reference, then authenticate with `claude login` (or `/login` inside an interactive session). Verify with `claude --version`.

## Find it

- **Binaries:** `claude.exe`, `claude.cmd`, `claude` (Windows); `claude` (macOS/Linux).
- **Known paths:**
  - Windows: `%USERPROFILE%\.local\bin\claude.exe`, `%APPDATA%\npm\claude.cmd`
  - macOS / Linux: `~/.local/bin/claude`, `/usr/local/bin/claude`

## Run headless

- **Base flags:** `-p "<prompt>" --model <variant>`
- **Autonomous mode** (requires `autonomous_consent: true`): `--dangerously-skip-permissions`
- **Safe mode** (when `autonomous_consent: false`): `--permission-mode acceptEdits`
- When Claude Code is the PO and a Claude model must write code as a last resort, dispatch it via `dispatch.mjs` (`claude -p`) so it runs in a separate session and keeps the PO chat lean.

## Models

Claude Code does not expose a CLI list-models command (`list_models_args: null`). Setup probes the catalog families directly with `probe.mjs` to confirm access on your plan.

Active catalog families (weakest to strongest):
- `claude-haiku-5-5` (`junior`): fastest, lowest-quota Claude for quick tasks, summaries, and simple edits.
- `claude-sonnet-5-5` (`senior`): balanced speed and accuracy; also recommended for running the PO when quota is tight.
- `claude-opus-5-5` (`principal`): deep agentic coding model for hard problems when senior models fail; conserve its quota.
- `claude-fable-5-2` (`principal`): top model for deep research and critical architecture; heaviest quota draw.

## Quota & errors

- **Detected patterns (`tools.json`):**
  - Quota (`QUOTA`, exit `3`): `429`, `rate_limit_error`, `usage limit`, `limit reached`, `quota`, `overloaded_error`, `too many requests`.
  - Billing (`BILLING`, exit `9`): `credit balance is too low`, `insufficient credit`, `payment required`, `402`, `billing`.
  - No access (`NO_ACCESS`, exit `4`): `403`, `not_found_error`, `model not available`, `not available for your plan`, `does not have access`, `permission_error`.
  - Login (`ERROR`, exit `1`): `401`, `authentication_error`, `not logged in`, `please run /login`, `claude login`, `invalid api key`.
- **Headless billing vs. interactive subscription:** `claude -p` can bill a different account than your interactive Claude subscription — for example, if `ANTHROPIC_API_KEY` is set in the shell environment (which takes precedence over subscription login) or if the CLI is logged into an Anthropic Console API-billing account (`claude auth login --console`). `"Credit balance is too low"` is a **billing** error (`BILLING`, exit `9`), not plan quota (`QUOTA`).
  - **Check which account headless uses:** Run `claude auth status` (or `claude auth status --text`) in the same terminal environment to inspect `authMethod` (e.g., `claude.ai` vs. `api_key`), and check whether `ANTHROPIC_API_KEY` is set in your shell/profile (or run `/status` inside an interactive session).
  - **Switch back to your Claude subscription:** Unset `ANTHROPIC_API_KEY` from your current shell and shell profile (then open a fresh terminal), and re-authenticate against your subscription with `claude auth logout` followed by `claude auth login` (without `--console`). See the official CLI reference at https://docs.anthropic.com/en/docs/claude-code/cli-reference for full auth options.
- When Claude Code is your PO, mark `claude:*` entries in `team.json` with `po_quota: true` so `team.mjs next` spares your PO quota unless `--allow-po-quota` is passed.

## Stalls

Default `--stall-min 15` in `watch.mjs` fits most headless `claude -p` jobs. For builds or test suites longer than 15 minutes with quiet output, pass a higher `--stall-min` or `--busy-file <path>`.

## When this tool is the PO

**Tested as PO in v1.**

- **Plugin install (recommended):**
  - `/plugin marketplace add lucasbrittop/po-ai-team`
  - `/plugin install po-ai-team@po-ai-team`
  - Run `/po-ai-team:setup` to detect tools and build `team.json`.
- **Manual skill install:** Copy `skills/po-ai-team/` to `~/.claude/skills/po-ai-team/` (global) or `.claude/skills/po-ai-team/` (project).
- To stretch limited quota, run the PO session on Sonnet instead of Opus/Fable, and switch to low-quota mode when your allowance runs low.
