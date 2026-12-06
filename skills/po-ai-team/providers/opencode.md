# OpenCode (`opencode`)

Vendor: OpenCode · Catalog source: `docs` (verified 2026-12-03) · Docs: https://opencode.ai/docs/cli/

## Install & login

Install OpenCode following https://opencode.ai/docs/cli/, then configure at least one provider via `opencode auth login`. Verify with `opencode --version`.

## Find it

- **Binaries:** `opencode.cmd`, `opencode.exe`, `opencode` (Windows); `opencode` (macOS/Linux).
- **Known paths:**
  - Windows: `%USERPROFILE%\.opencode\bin\opencode.exe`, `%APPDATA%\npm\opencode.cmd`
  - macOS: `~/.opencode/bin/opencode`, `/opt/homebrew/bin/opencode`
  - Linux: `~/.opencode/bin/opencode`, `~/.local/bin/opencode`

## Run headless

- **Base flags:** `run --model <variant> "<prompt>"`
- **Autonomous mode** (requires `autonomous_consent: true`): `--auto`
- **Safe mode** (when `autonomous_consent: false`): no extra flags (`[]`, runs `opencode run` with default permissions).
- **Resume / delete conversations:** `--format json` emits `sessionID`, `--session <id>` resumes a previous job (`--resume-from`), and `cleanup.mjs` deletes recorded IDs with `opencode session delete <id>` (docs: https://opencode.ai/docs/cli/).

## Models

List configured models with `opencode models` (one `provider/model` ID per line). Always probe each candidate family with `probe.mjs` during setup — listing does not confirm active provider credentials or quota.

Active catalog families (weakest to strongest):
- `opencode/big-pickle` (`junior`): free-tier Zen coding model for lightweight edits, exploration, and low-stakes tasks.
- `openai/gpt-6.1-terra` (`mid`): balanced mid-tier provider model via OpenCode for regular feature delivery.
- `anthropic/claude-sonnet-5-5` (`senior`): reliable senior coding model routed through OpenCode for complex changes.
- `anthropic/claude-opus-5-5` (`principal`): frontier escalation model via OpenCode for high-stakes architecture and bugs.

## Quota & errors

- **Detected patterns (`tools.json`):**
  - Quota (`QUOTA`, exit `3`): `429`, `insufficient_quota`, `quota exceeded`, `rate limit exceeded`, `usage limit reached`, `too many requests`.
  - Billing (`BILLING`, exit `9`): `credit balance is too low`, `insufficient credit`, `payment required`, `402`.
  - No access (`NO_ACCESS`, exit `4`): `403`, `model not found`, `not available`, `permission denied`, `provider not configured`.
  - Login (`ERROR`, exit `1`): `401`, `unauthorized`, `opencode auth login`, `api key`, `not authenticated`.

## Stalls

Use `watch.mjs` with the default `--stall-min 15`. Raise `--stall-min` or pass `--busy-file <path>` when a job executes long silent builds or tests.

## When this tool is the PO

*Not yet tested as PO in v1.*

- **Skills folder:** Copy `skills/po-ai-team/` to `~/.config/opencode/skills/po-ai-team/` or `~/.agents/skills/po-ai-team/` (global), or `.opencode/skills/po-ai-team/` / `.agents/skills/po-ai-team/` (project). Confirm current discovery paths at https://opencode.ai/docs/cli/.
- Trigger setup by asking to "configure my team", and mark any OpenCode models that share the PO's provider account quota with `po_quota: true`.
