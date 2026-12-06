# Qwen Code (`qwen`)

Vendor: Alibaba / Qwen · Catalog source: `docs` (verified 2026-12-03) · Docs: https://github.com/QwenLM/qwen-code

## Install & login

Install Qwen Code following https://github.com/QwenLM/qwen-code, then complete authentication (OAuth login or API credentials as documented in the repository). Verify with `qwen --version`.

## Find it

- **Binaries:** `qwen.cmd`, `qwen.exe`, `qwen` (Windows); `qwen` (macOS/Linux).
- **Known paths:**
  - Windows: `%APPDATA%\npm\qwen.cmd` (npm `.cmd` shim — handled automatically by `spawn.mjs`)
  - macOS: `/opt/homebrew/bin/qwen`, `/usr/local/bin/qwen`
  - Linux: `~/.npm-global/bin/qwen`, `/usr/local/bin/qwen`

## Run headless

- **Base flags:** `-p "<prompt>" --model <variant>`
- **Autonomous mode** (requires `autonomous_consent: true`): `--approval-mode yolo`
- **Safe mode** (when `autonomous_consent: false`): `--approval-mode auto-edit`
- **Resume / delete conversations:** `--output-format json` prints `session_id` and `--resume <id>` resumes a previous job (`--resume-from`). Non-interactive CLI deletion is not supported (`delete_args: null`; `cleanup.mjs` reports `manual` — delete interactively with `/delete` or check https://github.com/QwenLM/qwen-code).

## Models

Qwen Code has no list-models command in `tools.json` (`list_models_args: null`). Setup probes each catalog family with `probe.mjs` to confirm access.

Active catalog families (weakest to strongest):
- `qwen3.5-plus` (`junior`): fast general Qwen model for small edits, exploration, and routine scripting.
- `qwen3-coder-plus` (`mid`): code-specialized model for repository navigation and standard feature work.
- `qwen3-coder-next` (`senior`): next-generation coding model for multi-file refactors and harder bugs.
- `qwen3.7-plus` (`principal`): flagship reasoning model for multi-step agentic workflows and hard problems.

## Quota & errors

- **Detected patterns (`tools.json`):**
  - Quota (`QUOTA`, exit `3`): `429`, `quota exceeded`, `rate limit exceeded`, `usage limit reached`, `throttling`, `too many requests`.
  - Billing (`BILLING`, exit `9`): `credit balance is too low`, `insufficient credit`, `payment required`, `402`.
  - No access (`NO_ACCESS`, exit `4`): `403`, `model not found`, `access denied`, `not available`, `invalidmodel`.
  - Login (`ERROR`, exit `1`): `401`, `unauthorized`, `not logged in`, `authentication required`, `invalid api key`.

## Stalls

Use `watch.mjs` with the default `--stall-min 15`. Increase `--stall-min` or pass `--busy-file <path>` when running silent builds or long test suites.

## When this tool is the PO

*Not yet tested as PO in v1.*

- **Skills folder:** Project-local skills live in `.qwen/skills/po-ai-team/`. For global user skill locations and current discovery rules, check https://github.com/QwenLM/qwen-code.
- Trigger setup by asking to "configure my team", and mark `qwen:*` models with `po_quota: true` when they share the PO account quota.
